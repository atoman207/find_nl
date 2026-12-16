-- X, Facebook and Instagram are no longer collected or shown. This deletes the links stored by earlier imports.
alter table public.companies
  drop column if exists social_x,
  drop column if exists social_facebook,
  drop column if exists social_instagram;

notify pgrst, 'reload schema';
