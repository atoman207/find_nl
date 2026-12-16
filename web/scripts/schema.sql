drop view if exists public.company_region_counts;
drop view if exists public.company_industry_counts;
drop view if exists public.company_region_industry_counts;
drop table if exists public.companies;
drop table if exists public.region_industries;
drop table if exists public.regions;
drop table if exists public.industries;

create table public.industries (
  cbs_key text primary key,
  title text not null,
  description text,
  sbi_code text,
  section_letter text,
  level text not null,
  company_count integer,
  size_1 integer,
  size_2 integer,
  size_3_5 integer,
  size_5_10 integer,
  size_10_20 integer,
  size_20_50 integer,
  size_50_100 integer,
  size_100_plus integer,
  natural_persons integer,
  legal_persons integer,
  period text,
  period_label text,
  period_status text,
  sort_key text not null,
  updated_at timestamptz not null default now()
);

create table public.regions (
  cbs_key text primary key,
  name text not null,
  level text not null,
  establishment_count integer,
  period text,
  period_label text,
  period_status text,
  sort_key text not null,
  updated_at timestamptz not null default now()
);

create table public.region_industries (
  region_key text not null references public.regions (cbs_key) on delete cascade,
  industry_key text not null references public.industries (cbs_key) on delete cascade,
  establishment_count integer,
  period text,
  primary key (region_key, industry_key)
);

create table public.companies (
  id uuid primary key default gen_random_uuid(),
  external_id text not null unique,
  name text not null check (char_length(name) > 0),
  logo_url text,
  website_url text,
  email text,
  phone text,
  street_address text,
  postcode text,
  city text,
  region_key text references public.regions (cbs_key),
  region_name text,
  industry_key text references public.industries (cbs_key),
  industry_title text,
  industry_label text,
  social_linkedin text,
  social_x text,
  social_facebook text,
  social_instagram text,
  social_youtube text,
  contact_url text,
  recruitment_url text,
  pages_checked_at timestamptz,
  source text not null,
  source_url text,
  updated_at timestamptz not null default now()
);

create extension if not exists pg_trgm with schema extensions;
create index companies_name_idx on public.companies (name);
create index companies_name_trgm_idx on public.companies using gin (name extensions.gin_trgm_ops);
create index companies_source_idx on public.companies (source);
create index companies_region_idx on public.companies (region_key);
create index companies_industry_idx on public.companies (industry_key);
create index companies_region_name_idx on public.companies (region_name);
create index companies_industry_title_idx on public.companies (industry_title);
create index industries_level_idx on public.industries (level);
create index industries_sort_idx on public.industries (sort_key);
create index regions_sort_idx on public.regions (sort_key);
create index region_industries_industry_idx on public.region_industries (industry_key);

create view public.company_region_counts
with (security_invoker = true) as
select region_key, count(*)::integer as profile_count
from public.companies
group by region_key;

create view public.company_industry_counts
with (security_invoker = true) as
select industry_key, count(*)::integer as profile_count
from public.companies
group by industry_key;

create view public.company_region_industry_counts
with (security_invoker = true) as
select region_key, industry_key, count(*)::integer as profile_count
from public.companies
where region_key is not null and industry_key is not null
group by region_key, industry_key;

create table public.activities (
  id bigint generated always as identity primary key,
  user_name text not null,
  action text not null,
  detail text,
  created_at timestamptz not null default now()
);

create index activities_user_created_idx on public.activities (user_name, created_at desc);

alter table public.activities enable row level security;

alter table public.industries enable row level security;
alter table public.regions enable row level security;
alter table public.region_industries enable row level security;
alter table public.companies enable row level security;

create policy "public read industries" on public.industries
  for select to public using (true);
create policy "public read regions" on public.regions
  for select to public using (true);
create policy "public read region industries" on public.region_industries
  for select to public using (true);
create policy "public read companies" on public.companies
  for select to public using (true);

grant usage on schema public to anon, authenticated, service_role;
grant select on public.industries, public.regions, public.region_industries, public.companies,
  public.company_region_counts, public.company_industry_counts, public.company_region_industry_counts
  to anon, authenticated, public;
grant all on public.industries, public.regions, public.region_industries, public.companies to service_role;

notify pgrst, 'reload schema';
