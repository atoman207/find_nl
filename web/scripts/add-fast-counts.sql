-- Indexes that let the directory count without reading the whole companies table.
-- The facet counts read region, industry, sector, category and city from one compact covering index (index-only scan);
-- the totals at the top of the page each count a small partial index. Run VACUUM afterwards so index-only scans apply.
-- Safe to run more than once. Apply with: node --env-file=.env.local scripts/apply-sql.mjs scripts/add-fast-counts.sql

create index if not exists companies_facets_idx
  on public.companies (region_key, industry_key, sector, category) include (city, external_id);

create index if not exists companies_has_website_idx on public.companies (id) where website_url is not null and website_url <> '';
create index if not exists companies_checked_idx on public.companies (id) where pages_checked_at is not null;
create index if not exists companies_has_contact_idx on public.companies (id) where contact_url is not null;
create index if not exists companies_has_careers_idx on public.companies (id) where recruitment_url is not null;
