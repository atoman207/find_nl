import { getPool } from "@/lib/db";
import type { SendRecordStatus, SendSummary } from "@/lib/messages";
import type { Company, CompanyQuery, Industry, Reach, Region } from "@/lib/types";

const COMPANY_COLUMNS = `id, external_id, name, logo_url, website_url, email, phone, street_address, postcode, city,
  region_key, region_name, region_inferred, industry_key, industry_title, industry_label, industry_inferred, category, sector,
  hero_image_url, social_linkedin, social_youtube, contact_url, recruitment_url, contact_form, site_description, source,
  source_url`;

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

const DELIVERED_SQL = `exists (
  select 1 from message_sends m
  where m.company_external_id = companies.external_id and m.status in ${DELIVERED_STATUSES}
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

type FilterInput = Pick<CompanyQuery, "q" | "region" | "industry" | "category" | "sector" | "city" | "reach" | "unsent">;
type Facet = "region" | "industry" | "sector" | "category" | "city";

/**
 * SQL conditions for the filters, one per facet, sharing one parameter list. "true" where a filter is not set.
 * `common` holds the filters that every count follows (keyword, reach). "Not contacted yet" is kept apart, in `unsent`.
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

  const keys = query.region === UNMATCHED ? null : regionKeys(query.region);
  const parts: Record<Facet, string> = {
    region: query.region === UNMATCHED ? "region_key is null" : keys ? `region_key = any(${param(keys, "text[]")})` : "true",
    industry:
      query.industry === UNMATCHED ? "industry_key is null" : query.industry ? `industry_key = ${param(query.industry)}` : "true",
    sector: query.sector ? `sector = ${param(query.sector)}` : "true",
    category: query.category ? `category = ${param(query.category)}` : "true",
    city: query.city ? `lower(city) = lower(${param(query.city)})` : "true",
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
  const unsentMatch = query.unsent ? "not delivered" : "true";
  const { rows } = await getPool().query<{ kind: string; a: string | null; b: string | null; n: number }>(
    `with delivered_ids as (
       select distinct company_external_id from message_sends where status in ${DELIVERED_STATUSES}
     ),
     -- Not materialized: each count below reads the compact covering index directly, which is faster than a temp copy.
     base as not materialized (
       select region_key, industry_key, sector, category, city,
              (${parts.region}) as m_region, (${parts.industry}) as m_industry, (${parts.sector}) as m_sector,
              (${parts.category}) as m_category, (${parts.city}) as m_city,
              external_id in (select company_external_id from delivered_ids) as delivered
       from companies
       where ${common}
     )
     select 'pair' as kind, region_key as a, industry_key as b, count(*)::int as n
       from base where m_sector and m_category and m_city and ${unsentMatch} group by region_key, industry_key
     union all
     select 'sector', sector, null, count(*)::int
       from base where m_region and m_industry and m_city and ${unsentMatch} group by sector
     union all
     (select 'category', category, null, count(*)::int
       from base where m_region and m_industry and m_sector and m_city and ${unsentMatch} and category is not null
       group by category order by 4 desc, 2 limit ${Math.max(1, Math.min(2000, limits.categories))})
     union all
     (select 'city', min(city), null, count(*)::int
       from base where m_region and m_industry and m_sector and m_category and ${unsentMatch} and city is not null
       group by lower(city) order by 4 desc limit ${Math.max(1, Math.min(2000, limits.cities))})
     union all
     select 'sent', delivered::text, null, count(*)::int
       from base where m_region and m_industry and m_sector and m_category and m_city group by delivered
     union all
     select 'coverage', key, null, value
       from (values
         -- Each total counts one small index (scripts/add-fast-counts.sql), never the whole table.
         ('total', (select count(*)::int from companies)),
         ('websites', (select count(*)::int from companies where website_url is not null and website_url <> '')),
         ('checked', (select count(*)::int from companies where pages_checked_at is not null)),
         ('contacts', (select count(*)::int from companies where contact_url is not null)),
         ('forms', (select count(*)::int from companies where contact_form = 'form')),
         ('captcha', (select count(*)::int from companies where contact_form = 'captcha')),
         ('careers', (select count(*)::int from companies where recruitment_url is not null))
       ) as v(key, value)`,
    values,
  );

  const pairs = rows.filter((row) => row.kind === "pair");
  const coverage = Object.fromEntries(
    rows.filter((row) => row.kind === "coverage").map((row) => [row.a, row.n]),
  ) as DirectoryFacets["coverage"];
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
    coverage,
    count,
    sectors: new Map(rows.filter((row) => row.kind === "sector" && row.a).map((row) => [row.a!, row.n])),
    categories: rows.filter((row) => row.kind === "category").map((row) => ({ category: row.a!, total: row.n })),
    cities: rows.filter((row) => row.kind === "city").map((row) => ({ city: row.a!, total: row.n })),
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

type SendRow = {
  sent_by: string | null;
  sent_at: Date | null;
  sent_status: SendRecordStatus | null;
  sent_count: number | null;
  last_by: string | null;
  last_at: Date | null;
  last_status: SendRecordStatus | null;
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
  const pageQuery = getPool().query<Company & SendRow>(
    `with page as (
       select ${COMPANY_COLUMNS}, row_number() over (order by ${order}) as ordinal
       from companies
       where ${filters.text}
       order by ${order}
       offset $${n + 1} limit $${n + 2}
     )
     select page.*, d.user_name as sent_by, d.created_at as sent_at, d.status as sent_status, d.total::int as sent_count,
            l.user_name as last_by, l.created_at as last_at, l.status as last_status
     from page
     left join lateral (
       select x.user_name, x.created_at, x.status, count(*) over () as total
       from message_sends x
       where x.company_external_id = page.external_id and x.status in ${DELIVERED_STATUSES}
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
  const companies: Company[] = rows.map((row) => {
    const { sent_by, sent_at, sent_status, sent_count, last_by, last_at, last_status, ...company } = row;
    delete (company as { ordinal?: unknown }).ordinal;
    if (last_at && last_status) {
      summaries.set(company.external_id, {
        delivered:
          sent_at && sent_status ? { userName: sent_by ?? "", at: sent_at, status: sent_status, count: sent_count ?? 1 } : null,
        last: { userName: last_by ?? "", at: last_at, status: last_status },
      });
    }
    return company;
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

export async function getCompany(id: string) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return null;
  const { rows } = await getPool().query<Company>(`select ${COMPANY_COLUMNS} from companies where id = $1`, [id]);
  return rows[0] ?? null;
}
