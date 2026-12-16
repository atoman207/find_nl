-- Contact-page discovery, region and industry classification.
-- Safe to run more than once.

alter table public.companies
  add column if not exists contact_form text,
  add column if not exists site_description text,
  add column if not exists region_inferred boolean not null default false,
  add column if not exists industry_inferred boolean not null default false;

comment on column public.companies.contact_form is
  'Result of checking the contact page: form (can be filled in automatically), captcha, none (page without a form), no_page, unreachable.';
comment on column public.companies.site_description is 'Title and meta description of the company home page.';
comment on column public.companies.region_inferred is 'True when the province was derived from the city or postcode, not from the source.';
comment on column public.companies.industry_inferred is 'True when the industry was derived from the website text, not from the source.';

-- A finer category than the SBI section, read from the source label ("shop: bakery" -> "Bakery").
alter table public.companies add column if not exists category text generated always as (
  case
    when industry_label is null or industry_label in ('office', 'office: company') then null
    else upper(left(regexp_replace(industry_label, '^[a-z_]+: ', ''), 1))
      || substr(regexp_replace(industry_label, '^[a-z_]+: ', ''), 2)
  end
) stored;

create index if not exists companies_category_idx on public.companies (category);
create index if not exists companies_city_lower_idx on public.companies (lower(city));
create index if not exists companies_contact_form_idx on public.companies (contact_form);
create index if not exists companies_region_industry_idx on public.companies (region_key, industry_key);
create index if not exists companies_unchecked_idx on public.companies (id)
  where pages_checked_at is null and website_url is not null;

notify pgrst, 'reload schema';
