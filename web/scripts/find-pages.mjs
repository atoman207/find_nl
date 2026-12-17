// Visits every company website once and stores:
//   contact_url, recruitment_url (careers page), contact_form (form / captcha / none / no_page / unreachable),
//   site_description (home page title + meta description) and, when missing, an email address from the contact page.
// Resumable: only rows without pages_checked_at are visited unless --recheck or --status is passed.
//
//   node --env-file=.env.local scripts/find-pages.mjs [--limit 100] [--concurrency 40] [--recheck] [--status no_page,unreachable] [--timeout 15000]
//   node scripts/find-pages.mjs --url https://example.nl/   (check one site, print the result, save nothing)
// --status re-checks only companies whose last result was one of these (e.g. after improving the search).
//
// How a contact page is found, in order:
//   1. the website address itself, when it already is a contact page;
//   2. links on the home page (contact, contactgegevens, klantenservice, bereikbaarheid, ...), also links that
//      only appear inside scripts (Wix, React and similar sites);
//   3. common paths (/contact, /contactgegevens, /klantenservice, ...);
//   4. the site's sitemap;
//   5. a "#contact" section on a one-page site;
//   6. a Klantenservice / Over ons / Locatie / Route page that lists contact details;
//   7. the home page itself when it lists contact details (one-page sites and store location pages).
import pg from "pg";
import { CONSENT_COOKIES, findContactForm } from "../src/lib/contact-form.ts";

function arg(name, fallback) {
  const index = process.argv.indexOf(name);
  return index === -1 ? fallback : process.argv[index + 1];
}
const limit = Number(arg("--limit", 0)) || 0;
const concurrency = Number(arg("--concurrency", 40)) || 40;
const recheck = process.argv.includes("--recheck");
const statuses = String(arg("--status", "")).split(",").map((value) => value.trim()).filter((value) => /^[a-z_]+$/.test(value));
const timeoutMs = Number(arg("--timeout", 9000)) || 9000;
const singleUrl = arg("--url", "");

const CONTACT_RE =
  /(^|[^a-z])(contact(?!lens)[a-z]*|kontakt[a-z]*|neem-contact[a-z-]*|klantenservice|customer-?service|get-in-touch|bereikbaarheid)([^a-z]|$)/i;
const JOB_RE = /(^|[^a-z])(careers?|jobs?|vacatures?|vacature|werken-bij|werkenbij|werken bij|vacancies|recruitment|join-us|sollicit\w*)([^a-z]|$)/i;
// Pages that often carry the address, phone number and email when a site has no page called "contact".
const DETAILS_RE = /(^|[^a-z])(over[- ]?ons|about(-us)?|wie[- ]zijn[- ]wij|locaties?|vestigingen?|route(beschrijving)?|openingstijden|praktische[- ]info|informatie|info)([^a-z]|$)/i;
const SKIP_EXT = /\.(css|js|mjs|json|png|jpe?g|gif|svg|webp|pdf|zip|woff2?|ico|mp4|webmanifest|xml|docx?)(\?|$)/i;
const SKIP_PATH = /\/(wp-content|wp-json|wp-includes|plugins?|assets?|static|cdn-cgi|api|_next|feed)\//i;
const SOFT_404 = /404|not found|niet gevonden|pagina niet|does not exist|page unavailable|pagina bestaat niet/i;
const PRIVATE_HOST = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|0\.|\[)/i;
// The user asked not to search these networks; a website stored as one of them is not visited.
const SOCIAL_HOST = /(^|\.)(facebook\.com|fb\.com|instagram\.com|twitter\.com|x\.com|tiktok\.com|linkedin\.com|youtube\.com)$/i;
const USER_AGENT = "Mozilla/5.0 (compatible; NLCompanyDirectory/1.2; contact and careers page check)";
const RETRY_STATUS = new Set([429, 502, 503, 504]);

if (!singleUrl && !process.env.SUPABASE_DB_PASSWORD) {
  console.error("SUPABASE_DB_PASSWORD is not set. Run this through `npm run pages:find` so .env.local is loaded.");
  process.exit(1);
}

// Node's built-in fetch (undici) can throw an internal assertion when a server closes a TLS connection
// mid-response. It belongs to one site's request, so log it and keep the other workers running.
process.on("uncaughtException", (error) => {
  console.log(`ignored uncaught error: ${error?.code || ""} ${error?.message || error}`);
});

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function pathOf(value) {
  try {
    return new URL(value).pathname.replace(/\/+$/, "") || "/";
  } catch {
    return "/";
  }
}

function decodedPath(url) {
  try {
    return decodeURIComponent(url.pathname);
  } catch {
    return url.pathname;
  }
}

function lastSegment(path) {
  return path.split("/").filter(Boolean).pop() || "";
}

function bareHost(url) {
  return url.hostname.replace(/^www\./, "").toLowerCase();
}

function sameSite(pageUrl, linkUrl) {
  const left = bareHost(pageUrl);
  const right = bareHost(linkUrl);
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

async function readBody(response) {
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

// Fetches a page. Returns { ok, status, url, html } for any HTTP answer; throws on network errors.
async function fetchPage(url, accept = "text/html,application/xhtml+xml") {
  const parsed = new URL(url);
  if (!/^https?:$/.test(parsed.protocol) || PRIVATE_HOST.test(parsed.hostname)) return { ok: false, status: 0, url, html: "" };
  parsed.hash = "";
  const response = await fetch(parsed, {
    redirect: "follow",
    // The consent cookies make it look as if "Save" had been clicked in the cookie banner, so consent-gated forms show.
    headers: { "user-agent": USER_AGENT, accept, "accept-language": "nl,en;q=0.8", cookie: CONSENT_COOKIES },
    signal: AbortSignal.timeout(timeoutMs),
  });
  const type = response.headers.get("content-type") || "";
  const wantsHtml = accept.startsWith("text/html");
  if (!response.ok || (wantsHtml && !type.includes("html"))) {
    await response.body?.cancel().catch(() => {});
    return { ok: false, status: response.status, url: response.url, html: "" };
  }
  return { ok: true, status: response.status, url: response.url, html: await readBody(response) };
}

async function fetchHtml(url) {
  const page = await fetchPage(url);
  return page.ok ? { url: page.url, html: page.html } : null;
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

function visibleText(html) {
  return decodeText(html.replace(/<(script|style|noscript|svg)\b[\s\S]*?<\/\1>/gi, " "));
}

// True when a page lists at least two ways to reach the company (email, phone, postal address, a form).
function hasContactDetails(html, pageUrl) {
  const text = visibleText(html);
  let signals = 0;
  if (/href\s*=\s*["']?mailto:/i.test(html) || /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.(nl|com|eu|be|net|org|info)\b/i.test(text)) signals += 1;
  if (/href\s*=\s*["']?tel:/i.test(html) || /(\+31|0031|\b0)\s?\(?0?\)?[1-9](?:[\s-]?\d){7,8}\b/.test(text)) signals += 1;
  if (/\b[1-9]\d{3}\s?(?!SA|SD|SS)[A-Z]{2}\b/.test(text)) signals += 1;
  if (signals < 2) {
    try {
      if (findContactForm(html, pageUrl)) signals += 1;
    } catch {
      // A page we cannot parse counts as no form.
    }
  }
  return signals >= 2;
}

function linkCandidates(html, pageUrl, wanted, other) {
  const found = [];
  const base = new URL(pageUrl);
  for (const match of html.matchAll(/<a\b[^>]*href\s*=\s*["']?([^"'\s>]+)["']?[^>]*>([\s\S]*?)<\/a>/gi)) {
    if (match[1].startsWith("#")) continue;
    let url;
    try {
      url = new URL(match[1].replace(/&amp;/g, "&"), pageUrl);
    } catch {
      continue;
    }
    if (!/^https?:$/.test(url.protocol) || SKIP_EXT.test(url.pathname) || !sameSite(base, url)) continue;
    const path = decodedPath(url);
    const text = decodeText(match[2] || "").slice(0, 80);
    if (other && other.test(path) && !wanted.test(path)) continue;
    if (!wanted.test(path) && !wanted.test(text)) continue;
    const depth = path.split("/").filter(Boolean).length;
    // The page's own name counts most: /klantenservice beats /klantenservice/retourneren.
    const points =
      (wanted.test(lastSegment(path)) ? 5 : wanted.test(path) ? 1 : 0) + (wanted.test(text) ? 3 : 0) + (/contact|kontakt/i.test(path + text) ? 1 : 0) + Math.max(0, 4 - depth);
    url.hash = "";
    found.push({ url: url.toString(), points });
  }
  return found;
}

// Links that only exist inside scripts or JSON (Wix, React, Vue sites): "\/contact", "https:\/\/site.nl\/contact".
function scriptCandidates(html, pageUrl) {
  const base = new URL(pageUrl);
  const found = [];
  const pattern = /(?:https?:\\?\/\\?\/[a-z0-9.-]+)?(?:\\?\/[a-z0-9_.-]+)*\\?\/(?:[a-z0-9_-]*)(?:contact(?!lens)|kontakt|klantenservice)[a-z0-9_-]*\/?/gi;
  for (const match of html.matchAll(pattern)) {
    let url;
    try {
      url = new URL(match[0].replace(/\\\//g, "/"), pageUrl);
    } catch {
      continue;
    }
    if (!/^https?:$/.test(url.protocol) || SKIP_EXT.test(url.pathname) || SKIP_PATH.test(`${url.pathname}/`)) continue;
    if (!sameSite(base, url) || !CONTACT_RE.test(lastSegment(decodedPath(url)))) continue;
    url.hash = "";
    const depth = url.pathname.split("/").filter(Boolean).length;
    found.push({ url: url.toString(), points: 1 + Math.max(0, 3 - depth) });
  }
  return found;
}

function best(list, max = 3) {
  list.sort((a, b) => b.points - a.points);
  const unique = [];
  for (const item of list) {
    if (!unique.some((entry) => entry.url === item.url)) unique.push(item);
    if (unique.length === max) break;
  }
  return unique;
}

async function confirm(url, homeUrl, allowHome = false) {
  try {
    const page = await fetchHtml(url);
    if (!page || isSoft404(page.html)) return null;
    if (!allowHome && pathOf(page.url) === pathOf(homeUrl) && pathOf(url) !== pathOf(homeUrl)) return null;
    return page;
  } catch {
    return null;
  }
}

const CONTACT_PATHS = [
  "/contact",
  "/nl/contact",
  "/contact-us",
  "/en/contact",
  "/contactgegevens",
  "/contact-opnemen",
  "/neem-contact-op",
  "/contacteer-ons",
  "/klantenservice",
  "/over-ons/contact",
  "/index.php/contact",
];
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
    } catch (error) {
      // A site that stops answering will not answer the next path either.
      if (error?.name === "TimeoutError" || error?.cause?.code === "UND_ERR_CONNECT_TIMEOUT") return null;
    }
  }
  return null;
}

async function fetchText(url) {
  try {
    const page = await fetchPage(url, "application/xml,text/xml,*/*");
    return page.ok ? page.html : null;
  } catch {
    return null;
  }
}

async function sitemapCandidates(origin) {
  const base = new URL(origin);
  const robots = (await fetchText(`${origin}/robots.txt`)) || "";
  const declared = [...robots.matchAll(/^\s*sitemap:\s*(\S+)/gim)].map((m) => m[1]).slice(0, 2);
  const roots = [...new Set([...declared, `${origin}/sitemap.xml`, `${origin}/sitemap_index.xml`, `${origin}/wp-sitemap.xml`])];
  for (const root of roots) {
    const xml = await fetchText(root);
    if (!xml || !/<(urlset|sitemapindex)\b/i.test(xml)) continue;
    const locs = (text) => [...text.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\s\]]+)/gi)].map((m) => m[1].replace(/&amp;/g, "&"));
    let urls = locs(xml);
    if (/<sitemapindex\b/i.test(xml)) {
      const children = urls.filter((url) => /page|pagina/i.test(url));
      urls = [];
      for (const child of (children.length ? children : locs(xml)).slice(0, 3)) {
        const childXml = await fetchText(child);
        if (childXml) urls.push(...locs(childXml));
      }
    }
    const found = [];
    for (const value of urls) {
      let url;
      try {
        url = new URL(value);
      } catch {
        continue;
      }
      if (!sameSite(base, url) || !CONTACT_RE.test(lastSegment(decodedPath(url)))) continue;
      const depth = url.pathname.split("/").filter(Boolean).length;
      found.push({ url: url.toString(), points: Math.max(0, 5 - depth) + (/contact|kontakt/i.test(url.pathname) ? 1 : 0) });
    }
    return best(found, 2);
  }
  return [];
}

// "#contact" sections on one-page sites.
function hashContact(html, homeUrl) {
  const home = new URL(homeUrl);
  for (const match of html.matchAll(/href\s*=\s*["']([^"']*#(contact[a-z-]*|kontakt[a-z-]*))["']/gi)) {
    let url;
    try {
      url = new URL(match[1], homeUrl);
    } catch {
      continue;
    }
    if (!sameSite(home, url) || pathOf(url.toString()) !== pathOf(homeUrl)) continue;
    return `${homeUrl.split("#")[0]}#${match[2]}`;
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

function errorCode(error) {
  return error?.cause?.code || error?.code || error?.name || "error";
}

// Loads the home page, falling back to the site's front page when a deep link is gone, to the other
// www / non-www host when a name does not resolve or its certificate is wrong, and to http for TLS failures.
async function loadHome(website) {
  const start = new URL(website);
  const tried = new Set();
  const queue = [start.toString()];
  while (queue.length) {
    const url = queue.shift();
    if (tried.has(url) || tried.size >= 5) continue;
    tried.add(url);
    let page = null;
    let code = "";
    try {
      page = await fetchPage(url);
      if (RETRY_STATUS.has(page.status)) {
        await sleep(4000);
        page = await fetchPage(url);
      }
    } catch (error) {
      code = errorCode(error);
    }
    if (page?.ok && page.html) return page;
    const parsed = new URL(url);
    const front = `${parsed.origin}/`;
    const otherHost = parsed.hostname.startsWith("www.") ? parsed.hostname.slice(4) : `www.${parsed.hostname}`;
    if (page && page.status >= 400 && page.status !== 403 && page.status !== 429 && pathOf(url) !== "/") queue.push(front);
    if (/ENOTFOUND|EAI_AGAIN|CERT|ALTNAME|SELF_SIGNED|ECONNREFUSED/i.test(code)) queue.push(`${parsed.protocol}//${otherHost}/`);
    if (parsed.protocol === "https:" && /CERT|ALTNAME|SELF_SIGNED|SSL|TLS|ECONNREFUSED|ECONNRESET/i.test(code)) {
      queue.push(`http://${parsed.host}${parsed.pathname}`);
    }
  }
  return null;
}

async function firstConfirmed(list, homeUrl, check) {
  for (const item of list) {
    const page = await confirm(item.url, homeUrl);
    if (page && (!check || check(page))) return page;
  }
  return null;
}

async function discover(website) {
  const empty = { contact_url: null, recruitment_url: null, contact_form: "unreachable", site_description: null, email: null };
  let startUrl;
  try {
    startUrl = new URL(website);
  } catch {
    return { ...empty, contact_form: "no_page" };
  }
  if (SOCIAL_HOST.test(startUrl.hostname)) return { ...empty, contact_form: "no_page" };

  const home = await loadHome(website);
  if (!home) return empty;
  const origin = new URL(home.url).origin;

  let contact = null;
  let contactUrl = null;
  // 1. The stored website address is already a contact page.
  if (CONTACT_RE.test(decodedPath(new URL(home.url))) && pathOf(home.url) !== "/") contact = home;
  // 2. Links on the home page, then links that only appear inside scripts.
  if (!contact) contact = await firstConfirmed(best(linkCandidates(home.html, home.url, CONTACT_RE, JOB_RE)), home.url);
  if (!contact) contact = await firstConfirmed(best(scriptCandidates(home.html, home.url), 2), home.url);
  // 3. Common paths. Add .html / .php variants on sites whose links use them.
  if (!contact) {
    const paths = [...CONTACT_PATHS];
    if (/href=["'][^"']+\.html?["']/i.test(home.html)) paths.splice(1, 0, "/contact.html", "/contact.htm");
    if (/href=["'][^"']+\.php["']/i.test(home.html)) paths.splice(1, 0, "/contact.php");
    contact = await probe(origin, paths, "contact", home.url);
  }
  // 4. The sitemap.
  if (!contact) contact = await firstConfirmed(await sitemapCandidates(origin), home.url);
  if (contact) contactUrl = contact.url;
  // 5. A "#contact" section on the home page.
  if (!contact) {
    contactUrl = hashContact(home.html, home.url);
    if (contactUrl) contact = home;
  }
  // 6. A page such as Klantenservice, Over ons, Locatie or Route that lists contact details.
  if (!contact) {
    contact = await firstConfirmed(
      best(linkCandidates(home.html, home.url, DETAILS_RE, JOB_RE), 3),
      home.url,
      (page) => hasContactDetails(page.html, page.url),
    );
    if (contact) contactUrl = contact.url;
  }
  // 7. The home page itself lists the contact details (one-page sites, store location pages).
  if (!contact && hasContactDetails(home.html, home.url)) {
    contact = home;
    contactUrl = home.url;
  }

  let recruitment = await firstConfirmed(best(linkCandidates(home.html, home.url, JOB_RE, CONTACT_RE)), home.url);
  if (!recruitment) recruitment = await probe(origin, JOB_PATHS, "jobs", home.url);

  let status = contact ? formStatus(contact) : "no_page";
  // One-page sites often have the contact form on the home page itself.
  if ((status === "no_page" || status === "none") && contact !== home) {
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

if (singleUrl) {
  for (const url of [singleUrl, ...process.argv.slice(process.argv.indexOf("--url") + 2).filter((value) => /^https?:/.test(value))]) {
    console.log(url, await withDeadline(discover(url).catch((error) => ({ error: error.message })), Math.max(90_000, timeoutMs * 10)));
  }
  process.exit(0);
}

const pool = new pg.Pool({
  host: "db.kctelquqpkuzaduinqgy.supabase.co",
  port: 5432,
  user: "postgres",
  password: process.env.SUPABASE_DB_PASSWORD,
  database: "postgres",
  ssl: { rejectUnauthorized: false },
  max: 6,
});

// At most two companies on the same host are checked at once, so chains with hundreds of
// store pages (HEMA, Gamma, ...) are not flooded and do not answer "429 Too Many Requests".
const hostSlots = new Map();
async function withHost(website, task) {
  let host = "";
  try {
    host = bareHost(new URL(website));
  } catch {
    return task();
  }
  for (;;) {
    const active = hostSlots.get(host) || 0;
    if (active < 2) break;
    await sleep(500);
  }
  hostSlots.set(host, (hostSlots.get(host) || 0) + 1);
  try {
    return await task();
  } finally {
    const left = (hostSlots.get(host) || 1) - 1;
    if (left <= 0) hostSlots.delete(host);
    else hostSlots.set(host, left);
  }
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
      (await withHost(row.website_url, () =>
        withDeadline(discover(row.website_url).catch(() => null), Math.max(90_000, timeoutMs * 10)),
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
