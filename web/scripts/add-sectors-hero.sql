-- Sectors (a themed grouping above the category), the hero image of each company website, and a fast
-- "already contacted" lookup. Safe to run more than once.
-- Apply with: node --env-file=.env.local scripts/apply-sql.mjs scripts/add-sectors-hero.sql
-- Then fill the sectors with: node --env-file=.env.local scripts/sectors.mjs

alter table public.companies
  add column if not exists sector text,
  add column if not exists hero_image_url text,
  add column if not exists hero_checked_at timestamptz;

comment on column public.companies.sector is 'Themed sector (IT & software, Healthcare, Sports & fitness, ...), set by scripts/sectors.mjs.';
comment on column public.companies.hero_image_url is 'Main image of the company website (og:image or hero banner), read when the company is opened.';

create index if not exists companies_sector_idx on public.companies (sector, category);

-- Companies that have received a message (sent, submitted or sent by hand).
create index if not exists message_sends_delivered_idx on public.message_sends (company_external_id, created_at desc)
  where status in ('sent', 'unconfirmed', 'manual');

notify pgrst, 'reload schema';
