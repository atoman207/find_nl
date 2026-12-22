-- One message per website: companies that share a site (chain stores, franchises, a daycare group) share one contact
-- form, so once anyone has messaged that site no company on it is messaged again.
-- Applied by scripts/add-site-key.mjs, which also fills existing rows in batches.

-- The site a company is reached through: the host of its contact page (or website), without "www.".
-- Pages on shared platforms (social media, directories) belong to different businesses: there the whole address is the key.
create or replace function site_key_of(contact_url text, website_url text) returns text
language sql immutable parallel safe as $$
  select case
    when address is null then null
    when host ~ '(^|\.)(facebook\.com|fb\.com|instagram\.com|linkedin\.com|twitter\.com|x\.com|youtube\.com|tiktok\.com|linktr\.ee|wa\.me|whatsapp\.com|google\.[a-z.]+|goo\.gl|business\.site|indebuurt\.nl|booking\.com|tripadvisor\.[a-z.]+|thuisbezorgd\.nl|treatwell\.nl|salonized\.com|wixsite\.com|jimdo\.com|jimdofree\.com|blogspot\.com|wordpress\.com|telefoonboek\.nl|detelefoongids\.nl|openingstijden\.nl|yelp\.[a-z.]+|marktplaats\.nl)$'
      then regexp_replace(regexp_replace(regexp_replace(lower(address), '^[a-z]+://(www\.)?', ''), '[?#].*$', ''), '/+$', '')
    else host
  end
  from (
    select address, regexp_replace(lower(substring(address from '^[a-zA-Z]+://([^/:?#]+)')), '^www\.', '') as host
    from (select coalesce(nullif(trim(contact_url), ''), nullif(trim(website_url), '')) as address) a
  ) s
$$;

alter table companies add column if not exists site_key text;
alter table message_sends add column if not exists site_key text;

create or replace function companies_set_site_key() returns trigger
language plpgsql as $$
begin
  new.site_key := site_key_of(new.contact_url, new.website_url);
  return new;
end
$$;

drop trigger if exists companies_site_key on companies;
create trigger companies_site_key before insert or update of contact_url, website_url on companies
  for each row execute function companies_set_site_key();

-- A send carries the site it went to, so the check still holds if the company's addresses change later.
create or replace function message_sends_set_site_key() returns trigger
language plpgsql as $$
begin
  if new.site_key is null then
    select c.site_key into new.site_key from companies c where c.external_id = new.company_external_id;
  end if;
  return new;
end
$$;

drop trigger if exists message_sends_site_key on message_sends;
create trigger message_sends_site_key before insert on message_sends
  for each row execute function message_sends_set_site_key();

create index if not exists message_sends_site_delivered_idx on message_sends (site_key, created_at desc)
  where status in ('sent', 'unconfirmed', 'manual');
