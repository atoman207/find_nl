-- Keeps the directory fast while the website crawl updates companies.
--
-- 1. Keyword search matches name or site_description. Name already has a trigram index; without one on
--    site_description every search read the whole companies table.
-- 2. The directory counts use index-only scans, which only skip the table for pages VACUUM marked all-visible.
--    The crawl updates thousands of rows an hour and the default autovacuum threshold (20% of the table) let half of
--    the table go unmarked, so every count read the table too. Vacuum after about 1% changes instead.
--
-- Safe to run more than once. Apply with: node --env-file=.env.local scripts/apply-sql.mjs scripts/add-search-index.sql
-- then run VACUUM (ANALYZE) companies; on its own (it cannot run inside the multi-statement script).

create index if not exists companies_site_description_trgm_idx
  on public.companies using gin (site_description gin_trgm_ops);

alter table public.companies set (
  autovacuum_vacuum_scale_factor = 0.01,
  autovacuum_vacuum_insert_scale_factor = 0.01,
  autovacuum_analyze_scale_factor = 0.02
);
