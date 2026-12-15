import { getPool } from "@/lib/db";
import type { Company, CompanyQuery, Industry, Region, RegionIndustry } from "@/lib/types";

const COMPANY_COLUMNS = `id, external_id, name, logo_url, website_url, email, city, region_key, region_name,
  industry_key, industry_title, industry_label, social_linkedin, social_x, social_facebook,
  social_instagram, social_youtube, contact_url, recruitment_url, source, source_url`;

type CountRow = { profile_count: number; region_key?: string | null; industry_key?: string | null };

type Catalog = {
  sections: Industry[];
  totalBusinesses: Industry | null;
  regions: Region[];
  regionIndustries: RegionIndustry[];
  regionProfiles: Map<string, number>;
  industryProfiles: Map<string, number>;
  pairs: Map<string, number>;
  profileTotal: number;
  branchCount: number;
};

let catalogCache: { at: number; data: Catalog } | null = null;
const CATALOG_TTL_MS = 10 * 60 * 1000;

function likePattern(value: string) {
  return `%${value.replace(/[\\%_]/g, "\\$&")}%`;
}

export async function getDirectoryCatalog() {
  if (catalogCache && Date.now() - catalogCache.at < CATALOG_TTL_MS) return catalogCache.data;
  const pool = getPool();
  const [sections, totalBusinesses, regions, regionIndustries, regionProfiles, industryProfiles, pairs, profileTotal, branchCount] =
    await Promise.all([
      pool.query<Industry>(
        "select * from industries where level = 'section' order by sort_key",
      ),
      pool.query<Industry>("select * from industries where cbs_key = 'T001081'"),
      pool.query<Region>("select * from regions order by sort_key"),
      pool.query<RegionIndustry>("select * from region_industries"),
      pool.query<CountRow>("select region_key, profile_count from company_region_counts"),
      pool.query<CountRow>("select industry_key, profile_count from company_industry_counts"),
      pool.query<CountRow>(
        "select region_key, industry_key, profile_count from company_region_industry_counts",
      ),
      pool.query<{ total: number }>("select count(*)::int as total from companies"),
      pool.query<{ total: number }>(
        "select count(*)::int as total from industries where level <> 'aggregate'",
      ),
    ]);

  const data: Catalog = {
    sections: sections.rows,
    totalBusinesses: totalBusinesses.rows[0] ?? null,
    regions: regions.rows,
    regionIndustries: regionIndustries.rows,
    regionProfiles: new Map(
      regionProfiles.rows.filter((row) => row.region_key).map((row) => [row.region_key as string, row.profile_count]),
    ),
    industryProfiles: new Map(
      industryProfiles.rows
        .filter((row) => row.industry_key)
        .map((row) => [row.industry_key as string, row.profile_count]),
    ),
    pairs: new Map(
      pairs.rows
        .filter((row) => row.region_key && row.industry_key)
        .map((row) => [`${row.region_key}|${row.industry_key}`, row.profile_count]),
    ),
    profileTotal: profileTotal.rows[0]?.total ?? 0,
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

function companyFilters(query: CompanyQuery) {
  return {
    text: `($1::text = '' or name ilike $2 escape '\\')
      and ($3::text = '' or region_key = $3)
      and ($4::text = '' or industry_key = $4)
      and ($5::boolean is not true or pages_checked_at is not null)`,
    values: [query.q, query.q ? likePattern(query.q) : "", query.region, query.industry, query.searched === true],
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

export async function listCompanies(query: CompanyQuery) {
  const filters = companyFilters(query);
  const from = (query.page - 1) * query.pageSize;
  const { rows } = await getPool().query<Company & { total_count: number }>(
    `select ${COMPANY_COLUMNS}, count(*) over()::int as total_count
     from companies
     where ${filters.text}
     order by
       case when $6 = 'industry' then industry_title end asc nulls last,
       case when $6 = 'region' then region_name end asc nulls last,
       name asc
     offset $7 limit $8`,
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
     order by name asc`,
    filters.values,
  );
  return { companies: rows, total: rows.length };
}

export async function getCompany(id: string) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return null;
  const { rows } = await getPool().query<Company>(
    `select ${COMPANY_COLUMNS} from companies where id = $1`,
    [id],
  );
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
  const catalog = await getDirectoryCatalog();
  return {
    total: catalog.profileTotal,
    regions: catalog.regionProfiles,
    industries: catalog.industryProfiles,
  };
}
