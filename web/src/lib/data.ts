import { createSupabase } from "@/lib/supabase";
import type { Company, CompanyQuery, Industry, Region, RegionIndustry } from "@/lib/types";

type CountRow = { profile_count: number; region_key?: string | null; industry_key?: string | null };

async function fetchPages<T>(
  load: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
) {
  const rows: T[] = [];
  for (let page = 0; page < 40; page += 1) {
    const from = page * 1000;
    const { data, error } = await load(from, from + 999);
    if (error) throw new Error(error.message);
    const batch = data ?? [];
    rows.push(...batch);
    if (batch.length < 1000) break;
  }
  return rows;
}

export async function listIndustries() {
  const supabase = createSupabase();
  return fetchPages<Industry>((from, to) =>
    supabase.from("industries").select("*").order("sort_key").range(from, to),
  );
}

export async function listRegions() {
  const supabase = createSupabase();
  return fetchPages<Region>((from, to) =>
    supabase.from("regions").select("*").order("sort_key").range(from, to),
  );
}

export async function listRegionIndustries() {
  const supabase = createSupabase();
  return fetchPages<RegionIndustry>((from, to) =>
    supabase.from("region_industries").select("*").range(from, to),
  );
}

export async function profilePairs() {
  const supabase = createSupabase();
  const rows = await fetchPages<{ region_key: string | null; industry_key: string | null }>((from, to) =>
    supabase.from("companies").select("region_key, industry_key").range(from, to),
  );
  const counts = new Map<string, number>();
  for (const row of rows) {
    if (!row.region_key || !row.industry_key) continue;
    const key = `${row.region_key}|${row.industry_key}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

export async function profileCounts() {
  const supabase = createSupabase();
  const [regions, industries, total] = await Promise.all([
    fetchPages<CountRow>((from, to) =>
      supabase.from("company_region_counts").select("region_key, profile_count").range(from, to),
    ),
    fetchPages<CountRow>((from, to) =>
      supabase.from("company_industry_counts").select("industry_key, profile_count").range(from, to),
    ),
    supabase.from("companies").select("id", { count: "exact", head: true }),
  ]);
  if (total.error) throw new Error(total.error.message);
  return {
    total: total.count ?? 0,
    regions: new Map(regions.filter((row) => row.region_key).map((row) => [row.region_key as string, row.profile_count])),
    industries: new Map(
      industries.filter((row) => row.industry_key).map((row) => [row.industry_key as string, row.profile_count]),
    ),
  };
}

function escapeLike(value: string) {
  return value.replace(/[%_\\]/g, "\\$&");
}

export async function listCompanies(query: CompanyQuery) {
  const supabase = createSupabase();
  let request = supabase.from("companies").select("*", { count: "exact" });
  if (query.q) request = request.ilike("name", `%${escapeLike(query.q)}%`);
  if (query.region) request = request.eq("region_key", query.region);
  if (query.industry) request = request.eq("industry_key", query.industry);
  if (query.sort === "industry") {
    request = request.order("industry_title", { ascending: true, nullsFirst: false }).order("name");
  } else if (query.sort === "region") {
    request = request.order("region_name", { ascending: true, nullsFirst: false }).order("name");
  } else {
    request = request.order("name", { ascending: true });
  }
  const from = (query.page - 1) * query.pageSize;
  const { data, error, count } = await request.range(from, from + query.pageSize - 1);
  if (error) throw new Error(error.message);
  return {
    companies: (data ?? []) as Company[],
    total: count ?? 0,
    page: query.page,
    pageSize: query.pageSize,
  };
}

export async function listAllCompanies(query: CompanyQuery) {
  const companies: Company[] = [];
  let total = 0;
  for (let page = 1; page <= 40; page += 1) {
    const batch = await listCompanies({ ...query, page, pageSize: 1000, all: false });
    total = batch.total;
    companies.push(...batch.companies);
    if (companies.length >= total || batch.companies.length === 0) break;
  }
  return { companies, total };
}

export async function getCompany(id: string) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return null;
  const supabase = createSupabase();
  const { data, error } = await supabase.from("companies").select("*").eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  return (data as Company | null) ?? null;
}
