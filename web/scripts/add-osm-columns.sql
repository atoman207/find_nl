alter table public.companies add column if not exists phone text;
alter table public.companies add column if not exists street_address text;
alter table public.companies add column if not exists postcode text;
create extension if not exists pg_trgm with schema extensions;
create index if not exists companies_name_trgm_idx on public.companies using gin (name extensions.gin_trgm_ops);
create index if not exists companies_source_idx on public.companies (source);
notify pgrst, 'reload schema';
