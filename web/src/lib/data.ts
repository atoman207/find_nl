import { getPool } from "@/lib/db";
import type { Company, CompanyQuery, Industry, ProfileCounts, Region, RegionIndustry } from "@/lib/types";

const COMPANY_COLUMNS = `id, external_id, name, logo_url, website_url, email, phone, street_address, postcode, city,
  region_key, region_name, industry_key, industry_title, industry_label, social_linkedin, social_x, social_facebook,
  social_instagram, social_youtube, contact_url, recruitment_url, source, source_url`;

/** Filter value for companies whose region or industry could not be matched. */
export const UNMATCHED = "none";

/** CBS landsdelen, by the provinces they contain. */
const LANDSDEEL_PROVINCES: Record<string, string[]> = {
  LD01: ["PV20", "PV21", "PV22"],
  LD02: ["PV23", "PV24", "PV25"],
  LD03: ["PV26", "PV27", "PV28", "PV29"],
  LD04: ["PV30", "PV31"],
};

type Catalog = {
  sections: Industry[];
  totalBusinesses: Industry | null;
  regions: Region[];
  regionIndustries: RegionIndustry[];
  branchCount: number;
};

// Only the CBS statistics are cached: they change once per import. Company counts are always read live,
// so every number on screen matches the rows in the companies table.
let catalogCache: { at: number; data: Catalog } | null = null;
const CATALOG_TTL_MS = 10 * 60 * 1000;

function likePattern(value: string) {
  return `%${value.replace(/[\\%_]/g, "\\$&")}%`;
}

export async function getDirectoryCatalog() {
  if (catalogCache && Date.now() - catalogCache.at < CATALOG_TTL_MS) return catalogCache.data;
  const pool = getPool();
  const [sections, totalBusinesses, regions, regionIndustries, branchCount] = await Promise.all([
    pool.query<Industry>("select * from industries where level = 'section' order by sort_key"),
    pool.query<Industry>("select * from industries where cbs_key = 'T001081'"),
    pool.query<Region>("select * from regions order by sort_key"),
    pool.query<RegionIndustry>("select * from region_industries"),
    pool.query<{ total: number }>("select count(*)::int as total from industries where level <> 'aggregate'"),
  ]);

  const data: Catalog = {
    sections: sections.rows,
    totalBusinesses: totalBusinesses.rows[0] ?? null,
    regions: regions.rows,
    regionIndustries: regionIndustries.rows,
    branchCount: branchCount.rows[0]?.total ?? 0,
  };
  catalogCache = { at: Date.now(), data };
  return data;
}

export async function listBranches(page: number, pageSize = 40) {
  const from = (page - 1) * pageSize;
  const { rows } = await getPool().query<
    Pick<Industry, "cbs_key" | "title" | "sbi_code" | "company_count" | "natural_persons" | "legal_persons"> & {
      total_count: number;
    }
  >(
    `select cbs_key, title, sbi_code, company_count, natural_persons, legal_persons,
            count(*) over()::int as total_count
     from industries
     where level <> 'aggregate'
     order by sort_key
     offset $1 limit $2`,
    [from, pageSize],
  );
  return {
    rows,
    total: rows[0]?.total_count ?? 0,
    page,
    pageSize,
  };
}

/** Province keys a region filter stands for: null means no region filter. */
function regionKeys(region: string) {
  if (!region || region === "NL01") return null;
  return LANDSDEEL_PROVINCES[region] ?? [region];
}

function companyFilters(query: Pick<CompanyQuery, "q" | "region" | "industry" | "searched">) {
  const keys = query.region === UNMATCHED ? null : regionKeys(query.region);
  return {
    text: `($1::text = '' or name ilike $2 escape '\\')
      and ($3::boolean is not true or region_key is null)
      and ($4::text[] is null or region_key = any($4::text[]))
      and ($5::text = '' or ($5 = '${UNMATCHED}' and industry_key is null) or industry_key = $5)
      and ($6::boolean is not true or pages_checked_at is not null)`,
    values: [
      query.q,
      query.q ? likePattern(query.q) : "",
      query.region === UNMATCHED,
      keys,
      query.industry,
      query.searched === true,
    ],
  };
}

export async function getSearchCoverage() {
  const { rows } = await getPool().query<{
    total: number;
    searched: number;
    contacts: number;
    recruitment: number;
  }>(
    `select count(*)::int as total,
            count(*) filter (where pages_checked_at is not null)::int as searched,
            count(*) filter (where contact_url is not null)::int as contacts,
            count(*) filter (where recruitment_url is not null)::int as recruitment
     from companies`,
  );
  return rows[0];
}

/**
 * Live company counts for the category chips, under the same text and "searched" filters as the listing,
 * so that the count on a chip equals the total shown after selecting it.
 */
export async function getProfileCounts(query: Pick<CompanyQuery, "q" | "searched"> = { q: "", searched: false }) {
  const filters = companyFilters({ q: query.q, searched: query.searched, region: "", industry: "" });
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

export async function listCompanies(query: CompanyQuery) {
  const filters = companyFilters(query);
  const from = (query.page - 1) * query.pageSize;
  const { rows } = await getPool().query<Company & { total_count: number }>(
    `select ${COMPANY_COLUMNS}, count(*) over()::int as total_count
     from companies
     where ${filters.text}
     order by
       case when $7 = 'industry' then industry_title end asc nulls last,
       case when $7 = 'region' then region_name end asc nulls last,
       name asc, id asc
     offset $8 limit $9`,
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
  const companies = rows.map((row) => {
    const { total_count: _total, ...company } = row;
    return company;
  });
  return { companies, total, page: query.page, pageSize: query.pageSize };
}

export async function listAllCompanies(query: CompanyQuery) {
  const filters = companyFilters(query);
  const { rows } = await getPool().query<Company>(
    `select ${COMPANY_COLUMNS}
     from companies
     where ${filters.text}
     order by name asc, id asc`,
    filters.values,
  );
  return { companies: rows, total: rows.length };
}

export async function getCompany(id: string) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return null;
  const { rows } = await getPool().query<Company>(`select ${COMPANY_COLUMNS} from companies where id = $1`, [id]);
  return rows[0] ?? null;
}

export async function listIndustries() {
  const { rows } = await getPool().query<Industry>("select * from industries order by sort_key");
  return rows;
}

export async function listRegions() {
  const { rows } = await getPool().query<Region>("select * from regions order by sort_key");
  return rows;
}

export async function listRegionIndustries() {
  const { rows } = await getPool().query<RegionIndustry>("select * from region_industries");
  return rows;
}

export async function profileCounts() {
  const { total } = await getProfileCounts();
  return { total };
}
