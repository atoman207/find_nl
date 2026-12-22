import { cache } from "react";
import { getPool } from "@/lib/db";
import type { SendRecordStatus, SendSummary } from "@/lib/messages";
import type { Company, CompanyQuery, Industry, Reach, Region } from "@/lib/types";

const COMPANY_COLUMNS = `id, external_id, name, logo_url, website_url, email, phone, street_address, postcode, city,
  region_key, region_name, region_inferred, industry_key, industry_title, industry_label, industry_inferred, category, sector,
  hero_image_url, site_key, social_linkedin, social_youtube, contact_url, recruitment_url, contact_form, site_description, source,
  source_url`;

// The directory listing reads only what a card, a row and the detail window show. The database is a long round
// trip away and, after a pause, sends only about 14 KB before it waits for an acknowledgement: a page of 24 full rows
// went just over that and took two round trips. The source link is rebuilt from external_id instead of being read.
const LIST_FIELDS = [
  "id", "external_id", "name", "logo_url", "website_url", "email", "phone", "street_address", "postcode", "city",
  "region_key", "region_name", "industry_key", "industry_title", "category", "sector", "hero_image_url", "site_key",
  "social_linkedin", "social_youtube", "contact_url", "recruitment_url", "contact_form", "site_description",
];

const OSM_TYPES: Record<string, string> = { n: "node", w: "way", r: "relation" };

/** The data source of a listed company and its page there, from its external id ("osm:n123" or "Q123"). */
function sourceOf(externalId: string): Pick<Company, "source" | "source_url"> {
  const osm = /^osm:([nwr])(\d+)$/.exec(externalId);
  if (osm) return { source: "openstreetmap", source_url: `https://www.openstreetmap.org/${OSM_TYPES[osm[1]]}/${osm[2]}` };
  if (/^Q\d+$/.test(externalId)) return { source: "wikidata", source_url: `https://www.wikidata.org/wiki/${externalId}` };
  // web:<domain> rows were found by scripts/discover-companies.mjs on the company's own website.
  if (externalId.startsWith("web:")) return { source: "web", source_url: null };
  return { source: externalId.startsWith("osm:") ? "openstreetmap" : "wikidata", source_url: null };
}

/** Filter value for companies whose region or industry could not be matched. */
export const UNMATCHED = "none";

/** "Select all results" stops here: larger selections should be narrowed with the filters first. */
export const MAX_SELECT_ALL = 5000;

/** Statuses that count as "this company has received a message". Mirrors DELIVERED in messages.ts. */
const DELIVERED_STATUSES = "('sent', 'unconfirmed', 'manual')";

/** CBS landsdelen, by the provinces they contain. */
const LANDSDEEL_PROVINCES: Record<string, string[]> = {
  LD01: ["PV20", "PV21", "PV22"],
  LD02: ["PV23", "PV24", "PV25"],
  LD03: ["PV26", "PV27", "PV28", "PV29"],
  LD04: ["PV30", "PV31"],
};

/**
 * The company, or another company on the same website, has received a message. Companies that share a site (chain
 * stores, franchises) share its contact form, so a site is messaged once.
 */
const DELIVERED_SQL = `(
  companies.external_id in (select company_external_id from message_sends where status in ${DELIVERED_STATUSES})
  or coalesce(companies.site_key in (
    select site_key from message_sends where status in ${DELIVERED_STATUSES} and site_key is not null
  ), false)
)`;

/** SQL for each reach filter. Fixed strings only: the value is matched against this list, never interpolated. */
const REACH_SQL: Record<Exclude<Reach, "">, string> = {
  checked: "pages_checked_at is not null",
  contact: "contact_url is not null",
  form: "contact_form = 'form'",
  careers: "recruitment_url is not null",
  new: `contact_url is not null and not ${DELIVERED_SQL}`,
};

type Catalog = { sections: Industry[]; regions: Region[] };

// Region and industry names change only on import.
let catalogCache: { at: number; data: Catalog } | null = null;
const CATALOG_TTL_MS = 10 * 60 * 1000;

/**
 * A small in-memory cache that answers at once with a value up to `staleMs` old and refreshes it in the background
 * once it is older than `freshMs`. A value that is too old, or missing, is loaded while the caller waits.
 * Loads of one key are shared, so a burst of page views runs the query once.
 */
function staleWhileRevalidate<T>(freshMs: number, staleMs: number, maxEntries = 200) {
  const entries = new Map<string, { at: number; value?: T; loading?: Promise<T> }>();
  let generation = 0;

  function load(key: string, loader: () => Promise<T>) {
    const entry = entries.get(key) ?? { at: 0 };
    if (entry.loading) return entry.loading;
    const startedIn = generation;
    entry.loading = loader()
      .then((value) => {
        // A send recorded while this ran may have changed the counts: keep the result for this caller only.
        if (startedIn === generation) {
          entries.delete(key);
          entries.set(key, { at: Date.now(), value });
          while (entries.size > maxEntries) entries.delete(entries.keys().next().value!);
        }
        return value;
      })
      .finally(() => {
        const current = entries.get(key);
        if (current?.loading) delete current.loading;
      });
    entries.set(key, entry);
    return entry.loading;
  }

  return {
    get(key: string, loader: () => Promise<T>): Promise<T> {
      const entry = entries.get(key);
      const age = entry ? Date.now() - entry.at : Infinity;
      if (entry && "value" in entry && age < staleMs) {
        if (age >= freshMs) load(key, loader).catch(() => {});
        return Promise.resolve(entry.value as T);
      }
      return load(key, loader);
    },
    clear() {
      generation += 1;
      entries.clear();
    },
  };
}

type Coverage = DirectoryFacets["coverage"];
type FacetCounts = Omit<DirectoryFacets, "coverage">;

// The totals at the top change only as the website crawl progresses.
const coverageCache = staleWhileRevalidate<Coverage>(5 * 60 * 1000, 60 * 60 * 1000, 1);
// Counting every facet reads the whole companies table: answer repeat views from memory, refreshed in the background.
const facetCache = staleWhileRevalidate<FacetCounts>(60 * 1000, 15 * 60 * 1000);

/** Call when a message was recorded: the "contacted" counts and the "Not contacted yet" filter depend on it. */
export function invalidateDirectoryCounts() {
  facetCache.clear();
}

function likePattern(value: string) {
  return `%${value.replace(/[\\%_]/g, "\\$&")}%`;
}

export async function getDirectoryCatalog() {
  if (catalogCache && Date.now() - catalogCache.at < CATALOG_TTL_MS) return catalogCache.data;
  const pool = getPool();
  const [sections, regions] = await Promise.all([
    pool.query<Industry>("select * from industries where level = 'section' and section_letter not in ('T') order by sort_key"),
    pool.query<Region>("select * from regions where level in ('landsdeel', 'province') order by sort_key"),
  ]);
  const data: Catalog = { sections: sections.rows, regions: regions.rows };
  catalogCache = { at: Date.now(), data };
  return data;
}

/** Province keys a region filter stands for: null means no region filter. */
function regionKeys(region: string) {
  if (!region || region === "NL01") return null;
  return LANDSDEEL_PROVINCES[region] ?? [region];
}

type FilterInput = Pick<
  CompanyQuery,
  "q" | "region" | "industry" | "category" | "sector" | "city" | "reach" | "unsent" | "canSend" | "hasContact" | "hasCareers" | "forms"
>;
type Facet = "region" | "industry" | "sector" | "category" | "city" | "form";

/** True when only companies with a contact page are shown: the contact form groups then apply. */
function contactShown(query: Pick<FilterInput, "hasContact" | "reach">) {
  return query.hasContact || query.reach === "contact" || query.reach === "new";
}

/** SQL for the chosen contact form groups ("unchecked" is a company whose contact page has not been checked yet). */
function formGroupSql(query: FilterInput, param: (value: unknown, cast?: string) => string) {
  if (!contactShown(query) || !query.forms?.length) return "true";
  const statuses = query.forms.filter((group) => group !== "unchecked");
  const conditions = statuses.length ? [`contact_form = any(${param(statuses, "text[]")})`] : [];
  if (query.forms.includes("unchecked")) conditions.push("contact_form is null");
  return `(${conditions.join(" or ")})`;
}

/**
 * SQL conditions for the filters, one per facet, sharing one parameter list. "true" where a filter is not set.
 * `common` holds the filters that every count follows (keyword, reach, contact/careers). "Not contacted yet" is kept apart, in `unsent`.
 */
function filterParts(query: FilterInput) {
  const values: unknown[] = [];
  const param = (value: unknown, cast = "text") => {
    values.push(value);
    return `$${values.length}::${cast}`;
  };
  const common: string[] = [];
  if (query.q) {
    const pattern = param(likePattern(query.q));
    common.push(`(name ilike ${pattern} escape '\\' or site_description ilike ${pattern} escape '\\')`);
  }
  if (query.reach) common.push(REACH_SQL[query.reach]);
  // Checkbox filters can combine with each other and with the reach dropdown.
  if (query.hasContact && query.reach !== "contact" && query.reach !== "new") common.push("contact_url is not null");
  if (query.canSend && query.reach !== "form") common.push("contact_form = 'form'");
  if (query.hasCareers && query.reach !== "careers") common.push("recruitment_url is not null");

  const keys = query.region === UNMATCHED ? null : regionKeys(query.region);
  const parts: Record<Facet, string> = {
    region: query.region === UNMATCHED ? "region_key is null" : keys ? `region_key = any(${param(keys, "text[]")})` : "true",
    industry:
      query.industry === UNMATCHED ? "industry_key is null" : query.industry ? `industry_key = ${param(query.industry)}` : "true",
    sector: query.sector ? `sector = ${param(query.sector)}` : "true",
    category: query.category ? `category = ${param(query.category)}` : "true",
    city: query.city ? `lower(city) = lower(${param(query.city)})` : "true",
    form: formGroupSql(query, param),
  };
  return { values, common: common.length ? common.join(" and ") : "true", parts, unsent: query.unsent };
}

/** The WHERE clause for the filters, leaving out the given facets. */
function companyFilters(query: FilterInput, exclude: Facet[] = []) {
  const { values, common, parts, unsent } = filterParts(query);
  const conditions = [common, ...Object.entries(parts).filter(([facet]) => !exclude.includes(facet as Facet)).map(([, sql]) => sql)];
  if (unsent) conditions.push(`not ${DELIVERED_SQL}`);
  return { text: conditions.filter((sql) => sql !== "true").join(" and ") || "true", values };
}

export type DirectoryFacets = {
  coverage: { total: number; websites: number; checked: number; contacts: number; forms: number; captcha: number; careers: number };
  /** Companies in a region (province, landsdeel, NL01 or "none") and industry ("" for all, or "none"), under the other filters. */
  count: (region: string, industry: string) => number;
  /** Companies per sector, under every filter except sector and category. */
  sectors: Map<string, number>;
  /** Most common categories under every filter except category. */
  categories: { category: string; total: number }[];
  /** Cities with the most companies under every filter except city. */
  cities: { city: string; total: number }[];
  /** With a contact page shown: companies per contact form group, under every filter except the groups. */
  formGroups: Map<string, number>;
  /** Companies matching every filter (except "not contacted yet") that did / did not receive a message. */
  contacted: number;
  notContacted: number;
};

/**
 * Every count the directory shows, in one statement (one round trip): the totals, and for each facet the number of
 * companies under all the other filters. Selecting a chip therefore shows exactly the number printed on it.
 */
export async function getDirectoryFacets(query: FilterInput, limits = { categories: 150, cities: 400 }): Promise<DirectoryFacets> {
  const { values, common, parts } = filterParts(query);
  // The generated SQL and its values identify the filters exactly, including any filter added later.
  const key = JSON.stringify([common, parts, values, query.unsent, limits]);
  const [coverage, counts] = await Promise.all([
    coverageCache.get("all", loadCoverage),
    facetCache.get(key, () => loadFacetCounts(query, limits)),
  ]);
  return { coverage, ...counts };
}

/** The totals at the top of the directory. Each counts one small index (scripts/add-fast-counts.sql). */
async function loadCoverage(): Promise<Coverage> {
  const { rows } = await getPool().query<Coverage>(
    `select (select count(*)::int from companies) as total,
            (select count(*)::int from companies where website_url is not null and website_url <> '') as websites,
            (select count(*)::int from companies where pages_checked_at is not null) as checked,
            (select count(*)::int from companies where contact_url is not null) as contacts,
            (select count(*)::int from companies where contact_form = 'form') as forms,
            (select count(*)::int from companies where contact_form = 'captcha') as captcha,
            (select count(*)::int from companies where recruitment_url is not null) as careers`,
  );
  return rows[0];
}

async function loadFacetCounts(query: FilterInput, limits: { categories: number; cities: number }): Promise<FacetCounts> {
  const { values, common, parts } = filterParts(query);
  const unsentMatch = query.unsent ? "not delivered" : "true";
  const { rows } = await getPool().query<{ kind: string; a: string | null; b: string | null; n: number }>(
    `with delivered_ids as (
       select distinct company_external_id from message_sends where status in ${DELIVERED_STATUSES}
     ),
     delivered_sites as (
       select distinct site_key from message_sends where status in ${DELIVERED_STATUSES} and site_key is not null
     ),
     -- With only facet filters, each count below reads the compact covering index directly, faster than a temp copy.
     -- A keyword, reach or contact/careers filter needs the table itself: find those companies once and count from that copy.
     base as ${common !== "true" ? "materialized" : "not materialized"} (
       select region_key, industry_key, sector, category, city,
              (${parts.region}) as m_region, (${parts.industry}) as m_industry, (${parts.sector}) as m_sector,
              (${parts.category}) as m_category, (${parts.city}) as m_city, (${parts.form}) as m_form, contact_form,
              (external_id in (select company_external_id from delivered_ids)
                or coalesce(site_key in (select site_key from delivered_sites), false)) as delivered
       from companies
       where ${common}
     )
     select 'pair' as kind, region_key as a, industry_key as b, count(*)::int as n
       from base where m_sector and m_category and m_city and m_form and ${unsentMatch} group by region_key, industry_key
     union all
     select 'sector', sector, null, count(*)::int
       from base where m_region and m_industry and m_city and m_form and ${unsentMatch} group by sector
     union all
     (select 'category', category, null, count(*)::int
       from base where m_region and m_industry and m_sector and m_city and m_form and ${unsentMatch} and category is not null
       group by category order by 4 desc, 2 limit ${Math.max(1, Math.min(2000, limits.categories))})
     union all
     (select 'city', min(city), null, count(*)::int
       from base where m_region and m_industry and m_sector and m_category and m_form and ${unsentMatch} and city is not null
       group by lower(city) order by 4 desc limit ${Math.max(1, Math.min(2000, limits.cities))})
     union all
     select 'sent', delivered::text, null, count(*)::int
       from base where m_region and m_industry and m_sector and m_category and m_city and m_form group by delivered${
       contactShown(query)
         ? `
     union all
     select 'form', coalesce(contact_form, 'unchecked'), null, count(*)::int
       from base where m_region and m_industry and m_sector and m_category and m_city and ${unsentMatch}
       group by contact_form`
         : ""
     }`,
    values,
  );

  const pairs = rows.filter((row) => row.kind === "pair");
  const count = (region: string, industry: string): number => {
    const provinces: (string | null)[] | null = region === UNMATCHED ? [null] : regionKeys(region);
    let sum = 0;
    for (const row of pairs) {
      if (provinces && !provinces.includes(row.a)) continue;
      if (industry === UNMATCHED ? row.b !== null : industry && row.b !== industry) continue;
      sum += row.n;
    }
    return sum;
  };
  const sent = new Map(rows.filter((row) => row.kind === "sent").map((row) => [row.a, row.n]));
  return {
    count,
    sectors: new Map(rows.filter((row) => row.kind === "sector" && row.a).map((row) => [row.a!, row.n])),
    categories: rows.filter((row) => row.kind === "category").map((row) => ({ category: row.a!, total: row.n })),
    cities: rows.filter((row) => row.kind === "city").map((row) => ({ city: row.a!, total: row.n })),
    formGroups: new Map(rows.filter((row) => row.kind === "form" && row.a).map((row) => [row.a!, row.n])),
    contacted: sent.get("true") ?? 0,
    notContacted: sent.get("false") ?? 0,
  };
}

/** The most common categories within the current filters (for the categories API). */
export async function listCategories(query: FilterInput, limit = 120) {
  const filters = companyFilters(query, ["category"]);
  const { rows } = await getPool().query<{ category: string; total: number }>(
    `select category, count(*)::int as total
     from companies
     where ${filters.text} and category is not null
     group by category
     order by total desc, category
     limit ${Math.max(1, Math.min(500, limit))}`,
    filters.values,
  );
  return rows;
}

const SORT_SQL: Record<CompanyQuery["sort"], string> = {
  name: "name asc, id asc",
  industry: "industry_title asc nulls last, name asc, id asc",
  region: "region_name asc nulls last, name asc, id asc",
  city: "lower(city) asc nulls last, name asc, id asc",
};

/** Latest attempt and latest delivery of a listed company, packed in one value (null when never contacted). */
type SendRow = {
  sends:
    | [string, string, SendRecordStatus, string | null, string | null, SendRecordStatus | null, number | null, string | null]
    | null;
};

/**
 * One page of companies, each with who last sent it a message, in one round trip.
 * The total is counted only when asked: the directory takes it from getDirectoryFacets instead.
 */
export async function listCompanies(query: CompanyQuery, options: { withTotal?: boolean } = {}) {
  const withTotal = options.withTotal ?? true;
  const filters = companyFilters(query);
  const n = filters.values.length;
  const order = SORT_SQL[query.sort] ?? SORT_SQL.name;
  const pageQuery = getPool().query<Omit<Company, "source" | "source_url" | "industry_label" | "region_inferred" | "industry_inferred"> & SendRow>(
    `with page as (
       select ${LIST_FIELDS.join(", ")}, row_number() over (order by ${order}) as ordinal
       from companies
       where ${filters.text}
       order by ${order}
       offset $${n + 1} limit $${n + 2}
     )
     select ${LIST_FIELDS.map((field) => `page.${field}`).join(", ")},
            case when l.created_at is null and d.created_at is null then null
                 else json_build_array(coalesce(l.user_name, d.user_name), coalesce(l.created_at, d.created_at),
                   coalesce(l.status, d.status), d.user_name, d.created_at, d.status, d.total,
                   case when d.company_external_id <> page.external_id then d.company_name end) end as sends
     from page
     -- The latest message to this company or to another company on the same website.
     left join lateral (
       select x.user_name, x.created_at, x.status, x.company_external_id, x.company_name, count(*) over () as total
       from message_sends x
       where (x.company_external_id = page.external_id or x.site_key = page.site_key) and x.status in ${DELIVERED_STATUSES}
       order by x.created_at desc
       limit 1
     ) d on true
     left join lateral (
       select x.user_name, x.created_at, x.status
       from message_sends x
       where x.company_external_id = page.external_id
       order by x.created_at desc
       limit 1
     ) l on true
     order by page.ordinal`,
    [...filters.values, (query.page - 1) * query.pageSize, query.pageSize],
  );
  const totalQuery = withTotal
    ? getPool().query<{ total: number }>(`select count(*)::int as total from companies where ${filters.text}`, filters.values)
    : null;
  const [{ rows }, totalResult] = await Promise.all([pageQuery, totalQuery]);

  const summaries = new Map<string, SendSummary>();
  const companies: Company[] = rows.map(({ sends, ...row }) => {
    if (sends) {
      const [lastBy, lastAt, lastStatus, sentBy, sentAt, sentStatus, sentCount, via] = sends;
      summaries.set(row.external_id, {
        delivered:
          sentAt && sentStatus
            ? { userName: sentBy ?? "", at: new Date(sentAt), status: sentStatus, count: Number(sentCount ?? 1), via: via ?? null }
            : null,
        last: { userName: lastBy ?? "", at: new Date(lastAt), status: lastStatus },
      });
    }
    // Not read for the listing: rebuilt or left empty (the company page reads them in full).
    return { ...row, ...sourceOf(row.external_id), industry_label: null, region_inferred: false, industry_inferred: false };
  });
  return {
    companies,
    summaries,
    total: totalResult?.rows[0]?.total ?? null,
    page: query.page,
    pageSize: query.pageSize,
  };
}

export type SelectableCompany = Pick<Company, "id" | "name" | "contact_url" | "website_url" | "email" | "contact_form">;

/** Every company matching the filters, up to MAX_SELECT_ALL, with only what the outbox needs. */
export async function listAllCompanies(query: CompanyQuery) {
  const filters = companyFilters(query);
  const [{ rows }, count] = await Promise.all([
    getPool().query<SelectableCompany>(
      `select id, name, contact_url, website_url, email, contact_form
       from companies
       where ${filters.text}
       order by name asc, id asc
       limit ${MAX_SELECT_ALL}`,
      filters.values,
    ),
    getPool().query<{ total: number }>(`select count(*)::int as total from companies where ${filters.text}`, filters.values),
  ]);
  return { companies: rows, total: count.rows[0]?.total ?? rows.length, limit: MAX_SELECT_ALL };
}

/** Stores a contact page found while sending, so the next send opens it directly. */
export async function rememberContactPage(id: string, contactUrl: string, contactForm: "form" | "captcha") {
  if (!/^https?:\/\//i.test(contactUrl)) return;
  await getPool().query(
    `update companies
     set contact_url = $2, contact_form = $3
     where id = $1 and (contact_url is distinct from $2 or contact_form is distinct from $3)`,
    [id, contactUrl, contactForm],
  );
}

/** Stores the result of looking up a company website's hero image (null: none found). */
export async function saveHeroImage(id: string, url: string | null) {
  await getPool().query(`update companies set hero_image_url = $2, hero_checked_at = now() where id = $1`, [id, url]);
}

export async function getHeroState(id: string) {
  const { rows } = await getPool().query<{ website_url: string | null; hero_image_url: string | null; hero_checked_at: Date | null }>(
    `select website_url, hero_image_url, hero_checked_at from companies where id = $1`,
    [id],
  );
  return rows[0] ?? null;
}

/** One company by id. Shared within a request, so the page and its title read it once. */
export const getCompany = cache(async (id: string) => {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return null;
  const { rows } = await getPool().query<Company>(`select ${COMPANY_COLUMNS} from companies where id = $1`, [id]);
  return rows[0] ?? null;
});
