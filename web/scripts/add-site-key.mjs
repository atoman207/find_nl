// Adds the per-website key that stops a site from being messaged twice (scripts/add-site-key.sql), fills it for
// every company and every past message in batches, and adds it to the index the directory counts read.
//   node --env-file=.env.local scripts/add-site-key.mjs
import { readFileSync } from "node:fs";
import pg from "pg";

const client = new pg.Client({
  host: "db.kctelquqpkuzaduinqgy.supabase.co",
  port: 5432,
  user: "postgres",
  password: process.env.SUPABASE_DB_PASSWORD,
  database: "postgres",
  ssl: { rejectUnauthorized: false },
});
await client.connect();
await client.query("set statement_timeout = 0");
await client.query(readFileSync(new URL("./add-site-key.sql", import.meta.url), "utf8"));
console.log("Function, columns and triggers in place.");

// Small batches keep each update short, so the website checker writing to the same table is not held up.
const BATCH = 10_000;
let last = "00000000-0000-0000-0000-000000000000";
let changed = 0;
for (;;) {
  const { rows } = await client.query(
    `with batch as (select id from companies where id > $1 order by id limit ${BATCH}),
          updated as (
            update companies c set site_key = site_key_of(c.contact_url, c.website_url)
            from batch where c.id = batch.id and c.site_key is distinct from site_key_of(c.contact_url, c.website_url)
            returning 1
          )
     select (select id::text from batch order by id desc limit 1) as last, (select count(*)::int from updated) as changed`,
    [last],
  );
  if (!rows[0].last) break;
  last = rows[0].last;
  changed += rows[0].changed;
  process.stdout.write(`\r${changed} companies updated`);
}
console.log();

const sends = await client.query(
  `update message_sends m set site_key = c.site_key
   from companies c where c.external_id = m.company_external_id and m.site_key is distinct from c.site_key and m.site_key is null`,
);
console.log(`${sends.rowCount} past messages given their site.`);

// The directory's counts read only this index; it now also needs the site to tell which companies were messaged.
const { rows: indexes } = await client.query(
  `select indexdef from pg_indexes where indexname = 'companies_facets_idx'`,
);
if (!indexes[0]?.indexdef.includes("site_key")) {
  await client.query("drop index if exists companies_facets_new_idx");
  await client.query(
    `create index concurrently companies_facets_new_idx on companies (region_key, industry_key, sector, category)
     include (city, external_id, site_key)`,
  );
  await client.query("drop index concurrently if exists companies_facets_idx");
  await client.query("alter index companies_facets_new_idx rename to companies_facets_idx");
  console.log("Rebuilt companies_facets_idx with site_key.");
}
await client.query("vacuum (analyze) companies");
await client.query("vacuum (analyze) message_sends");

const check = await client.query(
  `select count(*)::int as missing from companies
   where site_key is distinct from site_key_of(contact_url, website_url)`,
);
await client.end();
if (check.rows[0].missing) throw new Error(`${check.rows[0].missing} companies still have a stale site_key.`);
console.log("Every company has its site key.");
