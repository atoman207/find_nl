import { getPool } from "@/lib/db";
import type { Company, CompanyQuery, Industry, ProfileCounts, Reach, Region } from "@/lib/types";

const COMPANY_COLUMNS = `id, external_id, name, logo_url, website_url, email, phone, street_address, postcode, city,
  region_key, region_name, region_inferred, industry_key, industry_title, industry_label, industry_inferred, category,
  social_linkedin, social_youtube, contact_url, recruitment_url, contact_form, site_description, source, source_url`;

/** Filter value for companies whose region or industry could not be matched. */
export const UNMATCHED = "none";

/** "Select all results" stops here: larger selections should be narrowed with the filters first. */
export const MAX_SELECT_ALL = 5000;

/** CBS landsdelen, by the provinces they contain. */
const LANDSDEEL_PROVINCES: Record<string, string[]> = {
  LD01: ["PV20", "PV21", "PV22"],
  LD02: ["PV23", "PV24", "PV25"],
  LD03: ["PV26", "PV27", "PV28", "PV29"],
  LD04: ["PV30", "PV31"],
};

const DELIVERED_SQL = `exists (
  select 1 from message_sends m
  where m.company_external_id = companies.external_id and m.status in ('sent', 'unconfirmed', 'manual')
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

type FilterInput = Pick<CompanyQuery, "q" | "region" | "industry" | "category" | "city" | "reach">;

function companyFilters(query: FilterInput) {
  const keys = query.region === UNMATCHED ? null : regionKeys(query.region);
  const reach = query.reach ? REACH_SQL[query.reach] : null;
  return {
    text: `($1::text = '' or name ilike $2 escape '\\' or site_description ilike $2 escape '\\')
      and ($3::boolean is not true or region_key is null)
      and ($4::text[] is null or region_key = any($4::text[]))
      and ($5::text = '' or ($5 = '${UNMATCHED}' and industry_key is null) or industry_key = $5)
      and ($6::text = '' or category = $6)
      and ($7::text = '' or lower(city) = lower($7))
      ${reach ? `and ${reach}` : ""}`,
    values: [
      query.q,
      query.q ? likePattern(query.q) : "",
      query.region === UNMATCHED,
      keys,
      query.industry,
      query.category,
      query.city,
    ] as unknown[],
  };
}

export async function getSearchCoverage() {
  const { rows } = await getPool().query<{
    total: number;
    websites: number;
    checked: number;
    contacts: number;
    forms: number;
    captcha: number;
    careers: number;
  }>(
    `select count(*)::int as total,
            count(*) filter (where website_url is not null and website_url <> '')::int as websites,
            count(*) filter (where pages_checked_at is not null)::int as checked,
            count(*) filter (where contact_url is not null)::int as contacts,
            count(*) filter (where contact_form = 'form')::int as forms,
            count(*) filter (where contact_form = 'captcha')::int as captcha,
            count(*) filter (where recruitment_url is not null)::int as careers
     from companies`,
  );
  return rows[0];
}

/**
 * Live company counts for the region and industry chips, under the same name, category, city and reach filters
 * as the listing, so that the count on a chip equals the total shown after selecting it.
 */
export async function getProfileCounts(query: Omit<FilterInput, "region" | "industry">) {
  const filters = companyFilters({ ...query, region: "", industry: "" });
  const { rows } = await getPool().query<{ region_key: string | null; industry_key: string | null; total: number }>(
    `select region_key, industry_key, count(*)::int as total
     from companies
     where ${filters.text}
     group by region_key, industry_key`,
    filters.values,
  );
  const total = rows.reduce((sum, row) => sum + row.total, 0);
  const count = (region: string, industry: string): number => {
    const provinces: (string | null)[] | null = region === UNMATCHED ? [null] : regionKeys(region);
    let sum = 0;
    for (const row of rows) {
      if (provinces && !provinces.includes(row.region_key)) continue;
      if (industry === UNMATCHED ? row.industry_key !== null : industry && row.industry_key !== industry) continue;
      sum += row.total;
    }
    return sum;
  };
  return { total, count } satisfies ProfileCounts;
}

/** The most common categories within the current region, industry, city and reach filters. */
export async function listCategories(query: FilterInput, limit = 120) {
  const filters = companyFilters({ ...query, category: "" });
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

/** The cities with the most companies within the current region, industry, category and reach filters. */
export async function listCities(query: FilterInput, limit = 400) {
  const filters = companyFilters({ ...query, city: "" });
  const { rows } = await getPool().query<{ city: string; total: number }>(
    `select min(city) as city, count(*)::int as total
     from companies
     where ${filters.text} and city is not null
     group by lower(city)
     order by total desc
     limit ${Math.max(1, Math.min(2000, limit))}`,
    filters.values,
  );
  return rows;
}

export async function listCompanies(query: CompanyQuery) {
  const filters = companyFilters(query);
  const from = (query.page - 1) * query.pageSize;
  const n = filters.values.length;
  const { rows } = await getPool().query<Company & { total_count: number }>(
    `select ${COMPANY_COLUMNS}, count(*) over()::int as total_count
     from companies
     where ${filters.text}
     order by
       case when $${n + 1} = 'industry' then industry_title end asc nulls last,
       case when $${n + 1} = 'region' then region_name end asc nulls last,
       case when $${n + 1} = 'city' then lower(city) end asc nulls last,
       name asc, id asc
     offset $${n + 2} limit $${n + 3}`,
    [...filters.values, query.sort, from, query.pageSize],
  );
  if (rows.length === 0) {
    const count = await getPool().query<{ total: number }>(
      `select count(*)::int as total from companies where ${filters.text}`,
      filters.values,
    );
    return { companies: [] as Company[], total: count.rows[0]?.total ?? 0, page: query.page, pageSize: query.pageSize };
  }
  const total = rows[0].total_count;
  const companies: Company[] = rows.map(({ total_count, ...company }) => {
    void total_count;
    return company;
  });
  return { companies, total, page: query.page, pageSize: query.pageSize };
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

export async function getCompany(id: string) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return null;
  const { rows } = await getPool().query<Company>(`select ${COMPANY_COLUMNS} from companies where id = $1`, [id]);
  return rows[0] ?? null;
}
