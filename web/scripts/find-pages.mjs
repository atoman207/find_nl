// Visits every company website once and stores:
//   contact_url, recruitment_url (careers page), contact_form (form / captcha / none / no_page / unreachable),
//   site_description (home page title + meta description) and, when missing, an email address from the contact page.
// Resumable: only rows without pages_checked_at are visited unless --recheck is passed.
//
//   node --env-file=.env.local scripts/find-pages.mjs [--limit 100] [--concurrency 40] [--recheck] [--status form,unreachable] [--timeout 15000]
// --status re-checks only companies whose last result was one of these (e.g. after improving the form rules).
import pg from "pg";
import { findContactForm } from "../src/lib/contact-form.ts";

function arg(name, fallback) {
  const index = process.argv.indexOf(name);
  return index === -1 ? fallback : process.argv[index + 1];
}
const limit = Number(arg("--limit", 0)) || 0;
const concurrency = Number(arg("--concurrency", 40)) || 40;
const recheck = process.argv.includes("--recheck");
const statuses = String(arg("--status", "")).split(",").map((value) => value.trim()).filter((value) => /^[a-z_]+$/.test(value));
const timeoutMs = Number(arg("--timeout", 9000)) || 9000;

const CONTACT_RE = /(^|[^a-z])(contact|kontakt|contacteer|neem-contact|contactformulier)([^a-z]|$)/i;
const JOB_RE = /(^|[^a-z])(careers?|jobs?|vacatures?|vacature|werken-bij|werkenbij|werken bij|vacancies|recruitment|join-us|sollicit\w*)([^a-z]|$)/i;
const SKIP_EXT = /\.(css|js|mjs|png|jpe?g|gif|svg|webp|pdf|zip|woff2?|ico|mp4|webmanifest|xml|docx?)(\?|$)/i;
const SOFT_404 = /404|not found|niet gevonden|pagina niet|does not exist|page unavailable|pagina bestaat niet/i;
const PRIVATE_HOST = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|0\.|\[)/i;
const USER_AGENT = "Mozilla/5.0 (compatible; NLCompanyDirectory/1.1; contact and careers page check)";

if (!process.env.SUPABASE_DB_PASSWORD) {
  console.error("SUPABASE_DB_PASSWORD is not set. Run this through `npm run pages:find` so .env.local is loaded.");
  process.exit(1);
}

// Node's built-in fetch (undici) can throw an internal assertion when a server closes a TLS connection
// mid-response. It belongs to one site's request, so log it and keep the other workers running.
process.on("uncaughtException", (error) => {
  console.log(`ignored uncaught error: ${error?.code || ""} ${error?.message || error}`);
});

const pool = new pg.Pool({
  host: "db.kctelquqpkuzaduinqgy.supabase.co",
  port: 5432,
  user: "postgres",
  password: process.env.SUPABASE_DB_PASSWORD,
  database: "postgres",
  ssl: { rejectUnauthorized: false },
  max: 6,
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
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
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
  const parsed = new URL(url);
  if (!/^https?:$/.test(parsed.protocol) || PRIVATE_HOST.test(parsed.hostname)) return null;
  const response = await fetch(url, {
    redirect: "follow",
    headers: { "user-agent": USER_AGENT, accept: "text/html,application/xhtml+xml", "accept-language": "nl,en;q=0.8" },
    signal: AbortSignal.timeout(timeoutMs),
  });
  const type = response.headers.get("content-type") || "";
  if (!response.ok || !type.includes("html")) {
    await response.body?.cancel().catch(() => {});
    return null;
  }
  return { url: response.url, html: await readHtml(response) };
}

function titleOf(html) {
  return decodeText(html.match(/<title[^>]*>([\s\S]{0,300}?)<\/title>/i)?.[1] || "");
}

function isSoft404(html) {
  return SOFT_404.test(titleOf(html));
}

function describe(html) {
  const meta = (name) =>
    html.match(new RegExp(`<meta[^>]+(?:name|property)=["']${name}["'][^>]*content=["']([^"']{0,500})`, "i"))?.[1] ||
    html.match(new RegExp(`<meta[^>]+content=["']([^"']{0,500})["'][^>]*(?:name|property)=["']${name}["']`, "i"))?.[1] ||
    "";
  const parts = [titleOf(html), decodeText(meta("description") || meta("og:description"))].filter(Boolean);
  const text = [...new Set(parts)].join(" — ");
  return text ? text.slice(0, 600) : null;
}

function candidates(html, pageUrl, kind) {
  const wanted = kind === "contact" ? CONTACT_RE : JOB_RE;
  const other = kind === "contact" ? JOB_RE : CONTACT_RE;
  const found = [];
  const base = new URL(pageUrl);
  for (const match of html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"'#][^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    let url;
    try {
      url = new URL(match[1], pageUrl);
    } catch {
      continue;
    }
    if (!/^https?:$/.test(url.protocol) || SKIP_EXT.test(url.pathname)) continue;
    if (!sameSite(base, url)) continue;
    let path = url.pathname;
    try {
      path = decodeURIComponent(path);
    } catch {
      // keep the encoded path
    }
    const text = decodeText(match[2] || "");
    if (other.test(path) && !wanted.test(path)) continue;
    if (!wanted.test(path) && !wanted.test(text)) continue;
    const depth = path.split("/").filter(Boolean).length;
    const points = (wanted.test(path) ? 5 : 0) + (wanted.test(text) ? 3 : 0) + Math.max(0, 4 - depth);
    url.hash = "";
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
    return page;
  } catch {
    return null;
  }
}

const CONTACT_PATHS = ["/contact", "/nl/contact", "/contact-us", "/en/contact", "/over-ons/contact"];
const JOB_PATHS = ["/vacatures", "/werken-bij", "/careers", "/jobs", "/nl/vacatures", "/nl/werken-bij", "/en/careers"];

async function probe(origin, paths, kind, homeUrl) {
  const wanted = kind === "contact" ? CONTACT_RE : JOB_RE;
  for (const path of paths) {
    try {
      const page = await fetchHtml(new URL(path, origin).toString());
      if (!page || isSoft404(page.html)) continue;
      if (pathOf(page.url) === pathOf(homeUrl)) continue;
      if (!wanted.test(pathOf(page.url)) && !wanted.test(titleOf(page.html))) continue;
      return page;
    } catch {
      // Try the next common path.
    }
  }
  return null;
}

function formStatus(page) {
  try {
    const form = findContactForm(page.html, page.url);
    if (!form) return "none";
    return form.captcha ? "captcha" : "form";
  } catch {
    return "none";
  }
}

function emailOn(html, pageUrl) {
  const host = new URL(pageUrl).hostname.replace(/^www\./, "");
  const emails = [...html.matchAll(/mailto:([A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})/gi)].map((m) => m[1].toLowerCase());
  const valid = emails.filter((email) => !/\.(png|jpe?g|gif|webp|svg)$/.test(email) && !/example\.|sentry|wixpress/.test(email));
  return valid.find((email) => email.endsWith(`@${host}`) || host.endsWith(email.split("@")[1])) ?? valid[0] ?? null;
}

async function discover(website) {
  let home = null;
  try {
    home = await fetchHtml(website);
  } catch {
    home = null;
  }
  if (!home) {
    return { contact_url: null, recruitment_url: null, contact_form: "unreachable", site_description: null, email: null };
  }
  const origin = new URL(home.url).origin;

  let contact = null;
  for (const item of candidates(home.html, home.url, "contact")) {
    contact = await confirm(item.url, home.url);
    if (contact) break;
  }
  if (!contact) contact = await probe(origin, CONTACT_PATHS, "contact", home.url);

  let recruitment = null;
  for (const item of candidates(home.html, home.url, "jobs")) {
    recruitment = await confirm(item.url, home.url);
    if (recruitment) break;
  }
  if (!recruitment) recruitment = await probe(origin, JOB_PATHS, "jobs", home.url);

  let contactUrl = contact?.url ?? null;
  let status = contact ? formStatus(contact) : "no_page";
  // One-page sites often have the contact form on the home page itself.
  if (status === "no_page" || status === "none") {
    const homeStatus = formStatus(home);
    if (homeStatus !== "none") {
      status = homeStatus;
      if (!contactUrl) contactUrl = home.url;
    }
  }
  return {
    contact_url: contactUrl,
    recruitment_url: recruitment?.url ?? null,
    contact_form: status,
    site_description: describe(home.html),
    email: (contact && emailOn(contact.html, contact.url)) || emailOn(home.html, home.url),
  };
}

function withDeadline(promise, ms) {
  let timer;
  return Promise.race([
    promise,
    new Promise((resolve) => {
      timer = setTimeout(() => resolve(null), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

const where = statuses.length
  ? `website_url ~* '^https?://' and contact_form in (${statuses.map((value) => `'${value}'`).join(", ")})`
  : recheck
    ? "website_url ~* '^https?://'"
    : "website_url ~* '^https?://' and pages_checked_at is null";
const { rows: countRows } = await pool.query(`select count(*)::int as total from companies where ${where}`);
const todo = limit > 0 ? Math.min(limit, countRows[0].total) : countRows[0].total;
console.log(`${new Date().toISOString()} checking ${todo} websites with ${concurrency} workers`);

const stats = { done: 0, contact: 0, form: 0, captcha: 0, careers: 0, unreachable: 0 };
const started = Date.now();
let lastId = "00000000-0000-0000-0000-000000000000";
let queue = [];
let exhausted = false;
let fetching = null;

async function refill() {
  if (exhausted) return;
  const { rows } = await pool.query(
    `select id, name, website_url from companies where ${where} and id > $1 order by id limit 1000`,
    [lastId],
  );
  if (rows.length === 0) exhausted = true;
  else lastId = rows[rows.length - 1].id;
  queue.push(...rows);
}

async function next() {
  while (queue.length === 0 && !exhausted) {
    fetching ??= refill().finally(() => {
      fetching = null;
    });
    await fetching;
  }
  return queue.shift() ?? null;
}

let claimed = 0;
async function worker() {
  for (;;) {
    if (limit > 0 && claimed >= limit) return;
    const row = await next();
    if (!row) return;
    claimed += 1;
    const found =
      (await withDeadline(
        discover(row.website_url).catch(() => null),
        Math.max(60_000, timeoutMs * 6),
      )) ?? { contact_url: null, recruitment_url: null, contact_form: "unreachable", site_description: null, email: null };
    try {
      await pool.query(
        `update companies
         -- A site that is down right now keeps the pages found on an earlier visit.
         set contact_url = case when $4 = 'unreachable' then coalesce(contact_url, $2) else $2 end,
             recruitment_url = case when $4 = 'unreachable' then coalesce(recruitment_url, $3) else $3 end,
             contact_form = $4,
             site_description = coalesce($5, site_description),
             email = coalesce(email, $6), pages_checked_at = now()
         where id = $1`,
        [row.id, found.contact_url, found.recruitment_url, found.contact_form, found.site_description, found.email],
      );
    } catch (error) {
      console.log(`save failed for ${row.name}: ${error.message}`);
    }
    stats.done += 1;
    if (found.contact_url) stats.contact += 1;
    if (found.contact_form === "form") stats.form += 1;
    if (found.contact_form === "captcha") stats.captcha += 1;
    if (found.recruitment_url) stats.careers += 1;
    if (found.contact_form === "unreachable") stats.unreachable += 1;
    if (stats.done % 250 === 0 || stats.done === todo || limit > 0) {
      const rate = stats.done / ((Date.now() - started) / 1000);
      const left = Math.max(0, todo - stats.done) / Math.max(rate, 0.01);
      console.log(
        `${stats.done}/${todo} contact=${stats.contact} form=${stats.form} captcha=${stats.captcha} careers=${stats.careers}` +
          ` unreachable=${stats.unreachable} ${rate.toFixed(1)}/s ~${Math.round(left / 60)} min left`,
      );
      if (limit > 0) console.log(`  ${row.name}: ${found.contact_form} ${found.contact_url || "–"} | ${found.recruitment_url || "–"}`);
    }
  }
}

await Promise.all(Array.from({ length: concurrency }, () => worker()));
console.log(`${new Date().toISOString()} done`, stats);
await pool.end();
