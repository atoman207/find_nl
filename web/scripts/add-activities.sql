create table if not exists public.activities (
  id bigint generated always as identity primary key,
  user_name text not null,
  action text not null,
  detail text,
  created_at timestamptz not null default now()
);

create index if not exists activities_user_created_idx on public.activities (user_name, created_at desc);

alter table public.activities enable row level security;
