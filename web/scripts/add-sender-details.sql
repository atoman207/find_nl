alter table public.sender_profiles
  add column if not exists job_title text not null default '',
  add column if not exists address text not null default '',
  add column if not exists postcode text not null default '',
  add column if not exists city text not null default '',
  add column if not exists country text not null default '',
  add column if not exists additional text not null default '';
