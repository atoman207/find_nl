// Removes companies that cannot receive a message, and duplicate companies (one company is kept per name).
//
// Unavailable: no website, a website that could not be loaded, no contact page, or a contact page without a form
// (contact_form 'unreachable', 'no_page' or 'none'). Companies whose website has not been checked yet are kept.
// Duplicates: companies with the same name (case and spacing ignored). The kept one is the most useful: already
// contacted, then an automatic form, then the most details.
//
// Every removed row is first copied to public.companies_removed, with the reason. That table is also the list the
// imports skip, so a re-import does not bring removed companies back. To restore one, copy it back and delete it there.
//
// Dry run (counts only):  node --env-file=.env.local scripts/prune-companies.mjs
// Delete:                 node --env-file=.env.local scripts/prune-companies.mjs --apply
// While a re-check runs:  add --defer no_page,unreachable to keep those until it has finished.
import pg from "pg";

const apply = process.argv.includes("--apply");
// --defer no_page,unreachable keeps those results for now, e.g. while find-pages is re-checking them.
const deferIndex = process.argv.indexOf("--defer");
const deferred = deferIndex > 0 ? String(process.argv[deferIndex + 1] ?? "").split(",").filter((value) => /^[a-z_]+$/.test(value)) : [];
const removedStatuses = ["unreachable", "no_page", "none"].filter((status) => !deferred.includes(status));
const client = new pg.Client({
  host: "db.kctelquqpkuzaduinqgy.supabase.co",
  port: 5432,
  user: "postgres",
  password: process.env.SUPABASE_DB_PASSWORD,
  database: "postgres",
  ssl: { rejectUnauthorized: false },
});

const UNAVAILABLE = `(c.website_url is null or c.website_url = '' or c.contact_form in (${removedStatuses.map((status) => `'${status}'`).join(", ")}))`;
const NAME_KEY = `lower(regexp_replace(trim(c.name), '\\s+', ' ', 'g'))`;
const CONTACTED = `exists (select 1 from public.message_sends s where s.company_external_id = c.external_id and s.status in ('sent', 'unconfirmed', 'manual'))`;
// Rows to keep first: contacted, automatic form, then the one with the most details.
const RANK = `${CONTACTED} desc, (c.contact_form = 'form') desc, (c.contact_form = 'captcha') desc,
  (c.recruitment_url is not null) desc, (c.phone is not null) desc, (c.street_address is not null) desc,
  (c.site_description is not null) desc, (c.source = 'wikidata') desc, c.external_id`;
const DUPLICATES = `select c.id, first_value(c.id) over w as kept_id, row_number() over w as rank
  from public.companies c window w as (partition by ${NAME_KEY} order by ${RANK})`;

await client.connect();
const q = async (sql, params) => (await client.query(sql, params)).rows;

try {
  const [before] = await q(`select count(*)::int as total from public.companies`);
  if (!apply) {
    const [unavailable] = await q(
      `select count(*)::int as n,
        count(*) filter (where c.website_url is null or c.website_url = '')::int as no_website,
        count(*) filter (where c.contact_form = 'unreachable')::int as unreachable,
        count(*) filter (where c.contact_form = 'no_page')::int as no_page,
        count(*) filter (where c.contact_form = 'none')::int as no_form
       from public.companies c where ${UNAVAILABLE}`,
    );
    const [duplicates] = await q(
      `with d as (select c.id, row_number() over (partition by ${NAME_KEY} order by ${RANK}) as rank
                  from public.companies c where not ${UNAVAILABLE})
       select count(*) filter (where rank > 1)::int as n from d`,
    );
    console.log(`companies now: ${before.total}`);
    console.log(`unavailable: ${unavailable.n}`, unavailable);
    console.log(`duplicates among the rest: ${duplicates.n}`);
    console.log(`would remain: ${before.total - unavailable.n - duplicates.n}. Run with --apply to delete.`);
  } else {
    await q("begin");
    await q(`create table if not exists public.companies_removed as
      select c.*, now() as removed_at, ''::text as removed_reason, null::uuid as kept_id from public.companies c where false`);
    await q(`create index if not exists companies_removed_external_id_idx on public.companies_removed (external_id)`);
    // Only the server reads it: keep it out of the public API like the other tables.
    await q(`alter table public.companies_removed enable row level security`);

    const unavailable = await q(
      `with gone as (delete from public.companies c where ${UNAVAILABLE} returning c.*)
       insert into public.companies_removed
       select g.*, now(), case when g.website_url is null or g.website_url = '' then 'no website'
         when g.contact_form = 'unreachable' then 'website could not be loaded'
         when g.contact_form = 'no_page' then 'no contact page'
         else 'no contact form' end, null
       from gone g returning external_id`,
    );
    const duplicates = await q(
      `with d as (${DUPLICATES}),
       gone as (delete from public.companies c using d where d.id = c.id and d.rank > 1 returning c.*)
       insert into public.companies_removed
       select g.*, now(), 'same name as a kept company', d.kept_id from gone g join d on d.id = g.id returning external_id`,
    );
    await q("commit");
    const [after] = await q(`select count(*)::int as total from public.companies`);
    console.log(`removed ${unavailable.length} unavailable and ${duplicates.length} duplicate companies`);
    console.log(`companies: ${before.total} -> ${after.total}; backup rows in companies_removed: ${(await q("select count(*)::int as n from public.companies_removed"))[0].n}`);
    console.log("vacuum analyze…");
    await q("vacuum (analyze) public.companies");
    console.log("done");
  }
} catch (error) {
  await q("rollback").catch(() => {});
  throw error;
} finally {
  await client.end();
}
