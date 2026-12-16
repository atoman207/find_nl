// Reads the contact pages of up to N companies (default 100) without submitting anything,
// and reports which fields their contact forms ask for.
// Usage: node --env-file=.env.local scripts/survey-forms.mjs [--limit 100] [--out ../docs/contact-form-survey.md]
import { writeFileSync } from "node:fs";
import pg from "pg";
import { inspectContactPage } from "../src/lib/contact-form.ts";

const arg = (name, fallback) => {
  const at = process.argv.indexOf(name);
  return at === -1 ? fallback : process.argv[at + 1];
};
const limit = Number(arg("--limit", 100));
const out = arg("--out", "scripts/contact-form-survey.md");

const client = new pg.Client({
  host: "db.kctelquqpkuzaduinqgy.supabase.co",
  port: 5432,
  user: "postgres",
  password: process.env.SUPABASE_DB_PASSWORD,
  database: "postgres",
  ssl: { rejectUnauthorized: false },
});
await client.connect();
const { rows } = await client.query(
  `select id, name, contact_url from companies where contact_url is not null order by md5(id::text) limit $1`,
  [limit],
);
await client.end();

const results = [];
let next = 0;
async function worker() {
  while (next < rows.length) {
    const company = rows[next++];
    try {
      const { form, error } = await inspectContactPage(company.contact_url);
      results.push({ company, form, error });
    } catch (error) {
      results.push({ company, form: null, error: error instanceof Error ? error.message : String(error) });
    }
    process.stdout.write(`\r${results.length}/${rows.length}`);
  }
}
await Promise.all(Array.from({ length: 8 }, worker));
console.log();

const kinds = new Map();
const requiredKinds = new Map();
const platforms = new Map();
let withForm = 0;
let captcha = 0;
for (const { form } of results) {
  if (!form) continue;
  withForm += 1;
  if (form.captcha) captcha += 1;
  platforms.set(form.platform, (platforms.get(form.platform) ?? 0) + 1);
  const seen = new Set();
  const seenRequired = new Set();
  for (const field of form.fields) {
    if (["hidden", "honeypot"].includes(field.kind)) continue;
    seen.add(field.kind);
    if (field.required) seenRequired.add(field.kind);
  }
  // A full-name field and a first/last pair both ask for the name.
  for (const kind of seen) kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
  for (const kind of seenRequired) requiredKinds.set(kind, (requiredKinds.get(kind) ?? 0) + 1);
}

const pct = (n, of) => `${Math.round((n / Math.max(1, of)) * 100)}%`;
const lines = [
  `# Contact form survey`,
  ``,
  `Checked ${results.length} company contact pages on ${new Date().toISOString().slice(0, 10)} (nothing was submitted).`,
  ``,
  `- Pages with a contact form in their HTML: ${withForm} (${pct(withForm, results.length)})`,
  `- Forms behind a CAPTCHA: ${captcha} (${pct(captcha, withForm)} of forms)`,
  `- No form found (no form, a JavaScript-only form, or the page failed): ${results.length - withForm}`,
  ``,
  `## Fields asked for, by share of forms`,
  ``,
  `| Field | Forms asking | Required in |`,
  `| --- | --- | --- |`,
  ...[...kinds]
    .sort((a, b) => b[1] - a[1])
    .map(([kind, count]) => `| ${kind} | ${count} (${pct(count, withForm)}) | ${requiredKinds.get(kind) ?? 0} |`),
  ``,
  `## Form platforms`,
  ``,
  ...[...platforms].sort((a, b) => b[1] - a[1]).map(([name, count]) => `- ${name}: ${count}`),
  ``,
  `## Per company`,
  ``,
  `| Company | Result | Fields |`,
  `| --- | --- | --- |`,
  ...results.map(({ company, form, error }) => {
    const fields = form
      ? form.fields
          .filter((f) => !["hidden", "honeypot"].includes(f.kind))
          .map((f) => `${f.kind}${f.required ? "*" : ""}`)
          .join(", ")
      : "";
    const result = form ? (form.captcha ? `form, CAPTCHA (${form.platform})` : `form (${form.platform})`) : (error ?? "no form");
    return `| ${company.name.replace(/\|/g, "/")} | ${result.replace(/\|/g, "/").slice(0, 90)} | ${fields} |`;
  }),
];
writeFileSync(out, lines.join("\n"));
console.log(lines.slice(0, 30).join("\n"));
console.log(`\nFull report: ${out}`);
