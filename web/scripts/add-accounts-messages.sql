-- Accounts, message templates and sent contact-form messages.
-- Safe to run more than once. Apply with: node --env-file=.env.local scripts/apply-sql.mjs scripts/add-accounts-messages.sql
-- Then create the accounts with: node --env-file=.env.local scripts/seed-users.mjs

create table if not exists public.users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email = lower(email)),
  username text not null check (char_length(username) between 1 and 60),
  password_hash text not null,
  role text not null default 'user' check (role in ('admin', 'user')),
  avatar bytea,
  avatar_type text,
  avatar_updated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- The message each user sends to companies. Placeholders such as {company} are filled in per company.
create table if not exists public.sender_profiles (
  user_id uuid primary key references public.users (id) on delete cascade,
  first_name text not null default '',
  last_name text not null default '',
  company text not null default '',
  email text not null default '',
  phone text not null default '',
  website text not null default '',
  job_title text not null default '',
  address text not null default '',
  postcode text not null default '',
  city text not null default '',
  country text not null default '',
  subject text not null default '',
  message text not null default '',
  additional text not null default '',
  updated_at timestamptz not null default now()
);

-- One row per attempt to send a message to a company's contact form.
-- Companies are referenced by external_id because a full import re-creates the companies table with new ids.
create table if not exists public.message_sends (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null,
  company_external_id text not null,
  company_name text not null,
  user_id uuid references public.users (id) on delete set null,
  user_email text not null,
  user_name text not null,
  status text not null check (status in ('sent', 'unconfirmed', 'failed', 'manual')),
  detail text,
  sender jsonb not null,
  filled jsonb not null default '[]'::jsonb,
  form_url text,
  platform text,
  http_status integer,
  created_at timestamptz not null default now()
);

create index if not exists message_sends_company_idx on public.message_sends (company_external_id, created_at desc);
create index if not exists message_sends_user_idx on public.message_sends (user_id, created_at desc);
create index if not exists message_sends_batch_idx on public.message_sends (batch_id);

alter table public.activities add column if not exists user_id uuid references public.users (id) on delete cascade;
create index if not exists activities_user_id_created_idx on public.activities (user_id, created_at desc);

-- Only the server (which connects as postgres) may read these tables: no public policies.
alter table public.users enable row level security;
alter table public.sender_profiles enable row level security;
alter table public.message_sends enable row level security;
