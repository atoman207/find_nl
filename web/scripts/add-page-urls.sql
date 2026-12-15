alter table public.companies
  add column if not exists contact_url text,
  add column if not exists recruitment_url text,
  add column if not exists pages_checked_at timestamptz;

create or replace view public.company_region_industry_counts
with (security_invoker = true) as
select region_key, industry_key, count(*)::integer as profile_count
from public.companies
where region_key is not null and industry_key is not null
group by region_key, industry_key;

grant select on public.company_region_industry_counts to anon, authenticated, public;

notify pgrst, 'reload schema';
