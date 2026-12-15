import pg from "pg";

const limitArg = process.argv.indexOf("--limit");
const limit = limitArg === -1 ? 0 : Number(process.argv[limitArg + 1]) || 0;
const concurrency = 10;

const CONTACT_RE = /(^|[^a-z])(contact|kontakt|contacteer|neem-contact)([^a-z]|$)/i;
const JOB_RE = /(^|[^a-z])(careers?|jobs?|vacatures?|werken-bij|werkenbij|vacancies|recruitment|join-us|sollicit\w*)([^a-z]|$)/i;
const SKIP_EXT = /\.(css|js|mjs|png|jpe?g|gif|svg|webp|pdf|zip|woff2?|ico|mp4|webmanifest)(\?|$)/i;
const SOFT_404 = /404|not found|niet gevonden|pagina niet|does not exist|page unavailable|pagina bestaat niet/i;

const client = new pg.Client({
  host: "db.kctelquqpkuzaduinqgy.supabase.co",
  port: 5432,
  user: "postgres",
  password: process.env.SUPABASE_DB_PASSWORD,
  database: "postgres",
  ssl: { rejectUnauthorized: false },
});

function pathOf(value) {
  try {
    return new URL(value).pathname.replace(/\/+$/, "") || "/";
  } catch {
    return "/";
  }
}

function sameSite(pageUrl, linkUrl) {
  const left = pageUrl.hostname.replace(/^www\./, "");
  const right = linkUrl.hostname.replace(/^www\./, "");
  return left === right || left.endsWith(`.${right}`) || right.endsWith(`.${left}`);
}

function decodeText(value) {
  return value
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

async function readHtml(response) {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks = [];
  let received = 0;
  while (received < 800_000) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.byteLength;
  }
  await reader.cancel().catch(() => {});
  return new TextDecoder().decode(Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))));
}

async function fetchHtml(url) {
  const response = await fetch(url, {
    redirect: "follow",
    headers: {
      "user-agent": "NLCompanyDirectory/1.0 (public company directory; contact and careers pages)",
      accept: "text/html,application/xhtml+xml",
    },
    signal: AbortSignal.timeout(8000),
  });
  const type = response.headers.get("content-type") || "";
  if (!response.ok || !type.includes("html")) return null;
  const html = await readHtml(response);
  return { url: response.url, html };
}

function isSoft404(html) {
  const title = html.match(/<title[^>]*>([^<]{0,240})/i)?.[1] || "";
  return SOFT_404.test(title);
}

function candidates(html, pageUrl, kind) {
  const wanted = kind === "contact" ? CONTACT_RE : JOB_RE;
  const other = kind === "contact" ? JOB_RE : CONTACT_RE;
  const found = [];
  for (const match of html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    let url;
    try {
      url = new URL(match[1], pageUrl);
    } catch {
      continue;
    }
    if (!/^https?:$/.test(url.protocol) || SKIP_EXT.test(url.pathname)) continue;
    if (!sameSite(new URL(pageUrl), url)) continue;
    const path = decodeURIComponent(url.pathname);
    const text = decodeText(match[2] || "");
    if (other.test(path) && !wanted.test(path)) continue;
    if (!wanted.test(path) && !wanted.test(text)) continue;
    const depth = path.split("/").filter(Boolean).length;
    const points = (wanted.test(path) ? 5 : 0) + (wanted.test(text) ? 3 : 0) + Math.max(0, 4 - depth);
    found.push({ url: url.toString(), points });
  }
  found.sort((a, b) => b.points - a.points);
  const unique = [];
  for (const item of found) {
    if (!unique.some((entry) => entry.url === item.url)) unique.push(item);
    if (unique.length === 3) break;
  }
  return unique;
}

async function confirm(url, homeUrl) {
  try {
    const page = await fetchHtml(url);
    if (!page || isSoft404(page.html)) return null;
    if (pathOf(page.url) === pathOf(homeUrl) && pathOf(url) !== pathOf(homeUrl)) return null;
    return page.url;
  } catch {
    return null;
  }
}

const CONTACT_PATHS = ["/contact", "/nl/contact", "/en/contact", "/over-ons/contact", "/contact-us"];
const JOB_PATHS = ["/vacatures", "/werken-bij", "/careers", "/jobs", "/nl/vacatures", "/nl/werken-bij", "/en/careers"];

async function probe(origin, paths, kind, homeUrl) {
  const wanted = kind === "contact" ? CONTACT_RE : JOB_RE;
  for (const path of paths) {
    const target = new URL(path, origin).toString();
    try {
      const page = await fetchHtml(target);
      if (!page || isSoft404(page.html)) continue;
      if (pathOf(page.url) === pathOf(homeUrl)) continue;
      const finalPath = pathOf(page.url);
      const title = page.html.match(/<title[^>]*>([^<]{0,240})/i)?.[1] || "";
      if (!wanted.test(finalPath) && !wanted.test(title)) continue;
      return page.url;
    } catch {
      // Try the next public path.
    }
  }
  return null;
}

async function discover(website) {
  let home;
  try {
    home = await fetchHtml(website);
  } catch {
    home = null;
  }
  if (!home) return { contact_url: null, recruitment_url: null };
  const origin = new URL(home.url).origin;
  let contact = null;
  for (const item of candidates(home.html, home.url, "contact")) {
    contact = await confirm(item.url, home.url);
    if (contact) break;
  }
  let recruitment = null;
  for (const item of candidates(home.html, home.url, "jobs")) {
    recruitment = await confirm(item.url, home.url);
    if (recruitment) break;
  }
  if (!contact) contact = await probe(origin, CONTACT_PATHS, "contact", home.url);
  if (!recruitment) recruitment = await probe(origin, JOB_PATHS, "jobs", home.url);
  return { contact_url: contact, recruitment_url: recruitment };
}

await client.connect();
const { rows } = await client.query(
  `select id, name, website_url
   from companies
   where website_url ~* '^https?://' and pages_checked_at is null
   order by name
   limit $1`,
  [limit > 0 ? limit : 100000],
);
console.log(`Checking ${rows.length} companies`);

let cursor = 0;
let contacts = 0;
let jobs = 0;
let failures = 0;
let updates = Promise.resolve();

async function save(row, found) {
  const run = updates.then(() =>
    client.query(
      `update companies
       set contact_url = $2, recruitment_url = $3, pages_checked_at = now()
       where id = $1`,
      [row.id, found.contact_url, found.recruitment_url],
    ),
  );
  updates = run.catch(() => {});
  await run;
}

async function worker() {
  while (cursor < rows.length) {
    const index = cursor;
    cursor += 1;
    const row = rows[index];
    let found = { contact_url: null, recruitment_url: null };
    try {
      found = await discover(row.website_url);
    } catch {
      failures += 1;
    }
    if (found.contact_url) contacts += 1;
    if (found.recruitment_url) jobs += 1;
    await save(row, found);
    if ((index + 1) % 25 === 0 || index + 1 === rows.length || limit > 0) {
      console.log(
        `${index + 1}/${rows.length} contact=${contacts} recruitment=${jobs} failed=${failures} ${row.name}`,
      );
      if (limit > 0) console.log(`  ${found.contact_url || "–"} | ${found.recruitment_url || "–"}`);
    }
  }
}

await Promise.all(Array.from({ length: Math.min(concurrency, rows.length) }, () => worker()));
await updates;
console.log(`Done. contact=${contacts} recruitment=${jobs} failed=${failures} checked=${rows.length}`);
await client.end();
