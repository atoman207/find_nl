// Re-checks companies removed by prune-companies.mjs as "no contact form" or "no contact page" with the message
// sender's own form finder (which also follows links to a separate contact form page and clicks "Save" on cookie
// walls), and restores those that do have a form. Only reads pages: nothing is submitted.
//
// One company per name is checked (the others would be removed again as duplicates), and names that are already in
// the directory are skipped. Resumable: every checked row gets rechecked_at in companies_removed.
//
// Usage: node --env-file=.env.local scripts/recheck-removed.mjs [--concurrency 16] [--limit 1000]
import pg from "pg";
import { inspectContactPage } from "../src/lib/contact-form.ts";

const arg = (name, fallback) => {
  const index = process.argv.indexOf(name);
  return index > 0 ? process.argv[index + 1] : fallback;
};
const concurrency = Number(arg("--concurrency", 16));
const limit = Number(arg("--limit", 1_000_000));
const REASONS = ["no contact form", "no contact page"];
// --site hslnet.nl checks only companies with that website (for testing).
const site = arg("--site", "");

const pool = new pg.Pool({
  host: "db.kctelquqpkuzaduinqgy.supabase.co",
  port: 5432,
  user: "postgres",
  password: process.env.SUPABASE_DB_PASSWORD,
  database: "postgres",
  ssl: { rejectUnauthorized: false },
  max: 4,
});

await pool.query(`alter table public.companies_removed add column if not exists rechecked_at timestamptz`);
const NAME_KEY = (alias) => `lower(regexp_replace(trim(${alias}.name), '\\s+', ' ', 'g'))`;
const { rows } = await pool.query(
  `select distinct on (${NAME_KEY("r")}) r.external_id, r.name, coalesce(r.contact_url, r.website_url) as url
   from public.companies_removed r
   where r.removed_reason = any($1) and r.rechecked_at is null and r.website_url ~* '^https?://'
     and ($3 = '' or r.website_url ilike '%' || $3 || '%')
     and not exists (select 1 from public.companies c where ${NAME_KEY("c")} = ${NAME_KEY("r")})
   order by ${NAME_KEY("r")}, (r.contact_url is not null) desc, r.external_id
   limit $2`,
  [REASONS, limit, site],
);
console.log(`checking ${rows.length} removed companies (one per name) with concurrency ${concurrency}`);

let next = 0;
let done = 0;
let restored = 0;
const started = Date.now();

async function check(row) {
  let found = null;
  try {
    const { form } = await Promise.race([
      inspectContactPage(row.url),
      new Promise((_, reject) => setTimeout(() => reject(new Error("deadline")), 60_000)),
    ]);
    if (form) found = { url: form.pageUrl, status: form.captcha ? "captcha" : "form" };
  } catch {
    // Unreachable now: stays removed.
  }
  if (found) {
    const client = await pool.connect();
    try {
      await client.query("begin");
      // The backup has every column of companies; generated ones (category) are computed again on insert.
      const { rows: columns } = await client.query(
        `select string_agg(quote_ident(column_name), ', ' order by ordinal_position) as list
         from information_schema.columns
         where table_schema = 'public' and table_name = 'companies' and is_generated = 'NEVER' and generation_expression is null`,
      );
      const inserted = await client.query(
        `insert into public.companies (${columns[0].list})
         select ${columns[0].list} from public.companies_removed where external_id = $1
         on conflict (external_id) do nothing`,
        [row.external_id],
      );
      if (inserted.rowCount) {
        await client.query(
          `update public.companies set contact_url = $2, contact_form = $3, pages_checked_at = now() where external_id = $1`,
          [row.external_id, found.url, found.status],
        );
        await client.query(`delete from public.companies_removed where external_id = $1`, [row.external_id]);
        restored += 1;
      }
      await client.query("commit");
    } catch (error) {
      await client.query("rollback").catch(() => {});
      console.log(`restore failed for ${row.name}: ${error.message}`);
    } finally {
      client.release();
    }
  } else {
    await pool.query(`update public.companies_removed set rechecked_at = now() where external_id = $1`, [row.external_id]);
  }
  done += 1;
  if (done % 200 === 0 || done === rows.length) {
    const rate = done / ((Date.now() - started) / 1000);
    console.log(`${done}/${rows.length} checked, ${restored} restored (${rate.toFixed(1)}/s)`);
  }
}

await Promise.all(
  Array.from({ length: concurrency }, async () => {
    while (next < rows.length) await check(rows[next++]);
  }),
);
console.log(`done: ${restored} of ${rows.length} restored. Run prune-companies.mjs again to drop new duplicates.`);
await pool.end();
