// Finds Dutch companies that are not in the directory yet, from lists of websites, and adds them.
//
// 1. Collect candidate websites (each source is saved in scripts/.discover-cache/<source>.txt, one per line):
//      node --env-file=.env.local scripts/discover-companies.mjs collect commoncrawl [--max 400000]
//         .nl domains from the Common Crawl web graph, most linked-to first.
//      node --env-file=.env.local scripts/discover-companies.mjs collect file <path> [--name websearch]
//         URLs from a text file (one per line), e.g. results of web searches.
// 2. Check them:
//      node --env-file=.env.local scripts/discover-companies.mjs check [--concurrency 60] [--limit 1000]
//    Skips every domain already in companies or companies_removed, loads the home page and adds the site
//    only when it shows Dutch company details: a KvK or BTW number, or a Dutch postcode with a phone number.
//    Government sites, parked domains and pages of hosting platforms are skipped. Name, address, postcode,
//    city, phone and email come from the page (JSON-LD first). Added rows get external_id "web:<domain>",
//    source "web" and no pages_checked_at, so afterwards run:
//      npm run pages:find && npm run classify && node --env-file=.env.local scripts/prune-companies.mjs --apply
//    which finds the contact page and form, fills in province and industry, and removes sites without a form.
//    Run with UV_THREADPOOL_SIZE=64: name lookups of many workers otherwise queue on 4 threads.
// Resumable: every checked domain is written to scripts/.discover-cache/checked.tsv and not checked again.
import { appendFileSync, createWriteStream, existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import { createGunzip } from "node:zlib";
import { Readable } from "node:stream";
import { createInterface } from "node:readline";
import pg from "pg";
import { CONSENT_COOKIES } from "../src/lib/contact-form.ts";

const CACHE_DIR = new URL("./.discover-cache/", import.meta.url);
mkdirSync(CACHE_DIR, { recursive: true });
const CHECKED_FILE = new URL("checked.tsv", CACHE_DIR);
const WEBGRAPH = "cc-main-2026-sep-oct-nov";
const USER_AGENT = "Mozilla/5.0 (compatible; NLCompanyDirectory/1.2; company details check)";

function arg(name, fallback) {
  const index = process.argv.indexOf(name);
  return index === -1 ? fallback : process.argv[index + 1];
}
const [command, sourceName, sourcePath] = process.argv.slice(2);
const timeoutMs = Number(arg("--timeout", 10000)) || 10000;

process.on("uncaughtException", (error) => {
  console.log(`ignored uncaught error: ${error?.code || ""} ${error?.message || error}`);
});

// ---------- domains ----------

// Second-level labels under which a registrable domain has three parts (example.co.uk).
const SECOND_LEVEL = /^(co|com|org|net|ac|gov|edu|ltd|plc|or|ne|go)$/;
export function domainOf(value) {
  let host = String(value || "").trim().toLowerCase();
  if (!host) return null;
  try {
    host = new URL(/^https?:\/\//.test(host) ? host : `https://${host}`).hostname;
  } catch {
    return null;
  }
  host = host.replace(/\.$/, "");
  const parts = host.split(".").filter(Boolean);
  if (parts.length < 2 || /^\d+$/.test(parts[parts.length - 1])) return null;
  const take = parts.length > 2 && parts[parts.length - 1].length === 2 && SECOND_LEVEL.test(parts[parts.length - 2]) ? 3 : 2;
  return parts.slice(-take).join(".");
}

// Platforms, marketplaces, directories and search engines: their pages are not one company's site.
const PLATFORM =
  /^(google|youtube|facebook|instagram|twitter|x|tiktok|linkedin|pinterest|wikipedia|wikimedia|wikidata|openstreetmap|apple|microsoft|amazon|bol|marktplaats|tripadvisor|booking|yelp|telefoonboek|detelefoongids|goudengids|opendi|cylex|bedrijvenpagina|oozo|drimble|kvk|openkvk|bedrijfsinformatie|companyinfo|creditsafe|werkspot|trustpilot|kiyoh|klantenvertellen|thuisbezorgd|funda|indeed|nationalevacaturebank|glassdoor|jouwweb|wix|wixsite|webnode|strikingly|squarespace|weebly|blogspot|wordpress|github|gitlab|bing|duckduckgo|yahoo|startpagina|vimeo|spotify|soundcloud|issuu|scribd|reddit|medium|substack|nu|telegraaf|ad|nos|rtl|volkskrant|nrc|trouw|parool|omroep|dumpert|geenstijl|tweakers|startpage|ecosia|archive|europa|wetten|rechtspraak)\./;
const GOVERNMENT = /(^|[.-])(gemeente|provincie|overheid|rijksoverheid|politie|waterschap|hhnk|belastingdienst|uwv|svb|duo|cbs|rivm|knmi|rvo|rdw|cjib|ind|defensie|ministerie|tweedekamer|eerstekamer|raadvanstate|gov)([.-]|$)/;

// ---------- known companies ----------

async function connect() {
  if (!process.env.SUPABASE_DB_PASSWORD) {
    console.error("SUPABASE_DB_PASSWORD is not set. Run with node --env-file=.env.local.");
    process.exit(1);
  }
  const pool = new pg.Pool({
    host: "db.kctelquqpkuzaduinqgy.supabase.co",
    port: 5432,
    user: "postgres",
    password: process.env.SUPABASE_DB_PASSWORD,
    database: "postgres",
    ssl: { rejectUnauthorized: false },
    max: 4,
  });
  pool.on("error", (error) => console.log(`database connection error: ${error.message}`));
  return pool;
}

const nameKey = (name) => String(name || "").toLowerCase().replace(/\s+/g, " ").trim();

async function knownCompanies(pool) {
  const { rows: present } = await pool.query(`select to_regclass('public.companies_removed') is not null as present`);
  const sql = `select website_url, contact_url, name from public.companies` +
    (present[0].present ? ` union all select website_url, contact_url, null from public.companies_removed` : "");
  const { rows } = await pool.query(sql);
  const domains = new Set();
  const names = new Set();
  for (const row of rows) {
    for (const value of [row.website_url, row.contact_url]) {
      const domain = value ? domainOf(value) : null;
      if (domain) domains.add(domain);
    }
    if (row.name) names.add(nameKey(row.name));
  }
  return { domains, names };
}

// ---------- collect ----------

async function collectCommonCrawl(max) {
  const url = `https://data.commoncrawl.org/projects/hyperlinkgraph/${WEBGRAPH}/domain/${WEBGRAPH}-domain-ranks.txt.gz`;
  const out = createWriteStream(new URL("commoncrawl.txt", CACHE_DIR));
  const controller = new AbortController();
  const response = await fetch(url, { headers: { "user-agent": USER_AGENT }, signal: controller.signal });
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  const lines = createInterface({ input: Readable.fromWeb(response.body).pipe(createGunzip()), crlfDelay: Infinity });
  let seen = 0;
  let kept = 0;
  try {
    for await (const line of lines) {
      seen += 1;
      // columns: harmonicc_pos, harmonicc_val, pr_pos, pr_val, host_rev (nl.example), n_hosts
      const hostRev = line.split("\t")[4];
      if (!hostRev?.startsWith("nl.")) continue;
      const domain = hostRev.split(".").reverse().join(".");
      if (!/^[a-z0-9-]+\.nl$/.test(domain)) continue;
      out.write(`${domain}\n`);
      kept += 1;
      if (kept % 50_000 === 0) console.log(`${kept} .nl domains from ${seen} lines`);
      if (kept >= max) break;
    }
  } finally {
    controller.abort();
    await new Promise((resolve) => out.end(resolve));
  }
  console.log(`saved ${kept} .nl domains (read ${seen} lines)`);
}

function collectFile(path, name) {
  const text = readFileSync(path, "utf8");
  const urls = [...new Set(text.split(/\r?\n/).map((line) => line.split("\t")[0].trim()).filter((line) => /^(https?:\/\/)?[\w.-]+\.[a-z]{2,}/i.test(line)))];
  const file = new URL(`${name}.txt`, CACHE_DIR);
  appendFileSync(file, urls.map((value) => `${value}\n`).join(""));
  console.log(`added ${urls.length} URLs to ${file.pathname}`);
}

// ---------- page reading ----------

function decodeText(value) {
  return String(value || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&nbsp;|&#160;/g, " ")
    .replace(/&#0?39;|&apos;|&#8217;|&rsquo;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCharCode(parseInt(code, 16)))
    .replace(/\s+/g, " ")
    .trim();
}

async function readBody(response) {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks = [];
  let received = 0;
  while (received < 900_000) {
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
    headers: { "user-agent": USER_AGENT, accept: "text/html,application/xhtml+xml", "accept-language": "nl,en;q=0.8", cookie: CONSENT_COOKIES },
    signal: AbortSignal.timeout(timeoutMs),
  });
  const type = response.headers.get("content-type") || "";
  if (!response.ok || !type.includes("html")) {
    await response.body?.cancel().catch(() => {});
    return { ok: false, status: response.status, url: response.url, html: "" };
  }
  return { ok: true, status: response.status, url: response.url, html: await readBody(response) };
}

async function loadHome(target) {
  const host = /^https?:\/\//.test(target) ? new URL(target).hostname : target;
  const bare = host.replace(/^www\./, "");
  const tries = /^https?:\/\//.test(target)
    ? [target, `https://${bare}/`, `https://www.${bare}/`]
    : [`https://${bare}/`, `https://www.${bare}/`, `http://${bare}/`];
  let last = null;
  for (const url of [...new Set(tries)]) {
    try {
      const page = await fetchHtml(url);
      if (page.ok && page.html.length > 200) return page;
      last = page;
      // The site answered but refuses visitors like this one: other spellings of the address will too.
      if ([401, 403, 451].includes(page.status)) break;
    } catch (error) {
      last = { ok: false, status: 0, error: error?.cause?.code || error?.name || "error" };
    }
  }
  return last;
}

const meta = (html, name) =>
  decodeText(
    html.match(new RegExp(`<meta[^>]+(?:name|property)=["']${name}["'][^>]*content=["']([^"']{0,500})`, "i"))?.[1] ||
      html.match(new RegExp(`<meta[^>]+content=["']([^"']{0,500})["'][^>]*(?:name|property)=["']${name}["']`, "i"))?.[1] ||
      "",
  );
const titleOf = (html) => decodeText(html.match(/<title[^>]*>([\s\S]{0,400}?)<\/title>/i)?.[1] || "");

// Page text with one line per block element, so an address line can be told apart from the text around it.
function visibleText(html) {
  return html
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
    .replace(/<(br|p|\/p|div|\/div|li|\/li|h\d|\/h\d|td|\/td|tr|\/tr|address|\/address|span|\/span)\b[^>]*>/gi, "\n")
    .split("\n")
    .map((line) => decodeText(line))
    .filter(Boolean)
    .join("\n");
}

const CITY_STOP = /^(tel|telefoon|t|e|f|m|fax|email|e-mail|kvk|btw|nederland|netherlands|the|nl|route|openingstijden|bel|mail|info|tel\.|t\.)$/i;
function cleanCity(value) {
  const words = [];
  for (const word of String(value || "").split(/\s+/)) {
    if (!word || CITY_STOP.test(word.replace(/[:.]$/, ""))) break;
    if (/^[A-ZÀ-Þ'’]/.test(word) || /^(aan|a\/d|op|bij|in|de|den|ter|en|'s|'t)$/.test(word)) words.push(word.replace(/[,.;:]+$/, ""));
    else break;
    if (words.length >= 4) break;
  }
  while (words.length && /^(aan|a\/d|op|bij|in|de|den|ter|en)$/.test(words[words.length - 1])) words.pop();
  const city = words.join(" ").replace(/["'”’.,;:]+$/, "");
  return city.length >= 2 ? city : null;
}

// Organization / LocalBusiness data from <script type="application/ld+json">.
function jsonLd(html) {
  const found = {};
  const visit = (node, depth = 0) => {
    if (!node || typeof node !== "object" || depth > 6) return;
    if (Array.isArray(node)) return node.forEach((item) => visit(item, depth + 1));
    const types = [].concat(node["@type"] || []).join(" ");
    if (/Organization|Business|Store|Restaurant|Service|Corporation|Company|Agent|Office|Shop|Hotel|Dentist|Clinic|Physician|Attorney|Notary|Accounting|Contractor|Plumber|Electrician|Salon|Bakery|Cafe/i.test(types)) {
      if (!found.name && typeof node.name === "string") found.name = node.name;
      if (!found.phone && typeof node.telephone === "string") found.phone = node.telephone;
      if (!found.email && typeof node.email === "string") found.email = node.email.replace(/^mailto:/i, "");
      if (!found.vat && node.vatID) found.vat = String(node.vatID);
      if (!found.kvk && node.taxID) found.kvk = String(node.taxID).replace(/\D/g, "").slice(0, 8) || undefined;
      const address = [].concat(node.address || [])[0];
      if (address && typeof address === "object" && !found.postcode) {
        found.street = address.streetAddress;
        found.postcode = address.postalCode;
        found.city = address.addressLocality;
        found.country = address.addressCountry?.name || address.addressCountry;
      }
    }
    for (const value of Object.values(node)) if (value && typeof value === "object") visit(value, depth + 1);
  };
  for (const match of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      visit(JSON.parse(match[1].trim()));
    } catch {
      // ignore broken JSON-LD
    }
  }
  return found;
}

const KVK_RE = /\b(?:kvk|k\.v\.k\.?|kamer\s+van\s+koophandel|handelsregister|coc|chamber\s+of\s+commerce)(?:[\s-]*(?:nummer|nr\.?|no\.?|number|#))?\s*[:.]?\s*((?:\d[\s.]?){8})\b/i;
const BTW_RE = /\bNL\s?\d{9}\s?B\s?\d{2}\b/i;
const POSTCODE_RE = /\b([1-9]\d{3})\s?(?!SA|SD|SS)([A-Z]{2})\b[ ,]*([^\n,|•·–—()]{2,50})?/;
const STREET_BEFORE_RE = /(?:^|[,:|•·–—]\s*)([A-ZÀ-Þ'’][A-Za-zÀ-ÿ'’.\- ]{2,40}?\s\d{1,5}(?:\s?[-a-zA-Z]{1,4}\d{0,3})?)\s*,?\s*$/;
const PHONE_RE = /(?:\+31|0031|\(0\)|\b0)\s?(?:\(0\)\s?)?[1-9](?:[\s.-]?\d){8}\b/;
const EMAIL_RE = /\b[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}\b/i;
const PARKED =
  /\bis te koop\b|nameshift|domein(naam)? (is )?(te koop|geregistreerd|gereserveerd)|domain (is )?(for sale|parked|registered)|geparkeerd|parked domain|coming soon|binnenkort online|under construction|in aanbouw|website (is )?(niet|tijdelijk)|default (web )?page|welcome to nginx|it works!|index of \/|placeholder|account suspended|this site can.t be reached|hosting (by|van)|plesk|cpanel|directadmin/i;

const COUNTRY_NL = /^(nl|nld|netherlands|nederland|the netherlands)$/i;

// A Dutch phone number: 0 + 9 digits, +31/0031 + 9 digits; groups of one digit (other than the
// leading 0) mean it was read from something else, like a version number or coordinates.
export function cleanPhone(value) {
  if (!value) return null;
  const phone = String(value).replace(/^[^+\d(]+/, "").replace(/\s+/g, " ").trim();
  const digits = phone.replace(/\D/g, "");
  const valid = /^0[1-9]\d{8}$/.test(digits) || /^310?[1-9]\d{8}$/.test(digits) || /^00310?[1-9]\d{8}$/.test(digits);
  if (!valid || !/^(\+|00|0|\(0)/.test(phone)) return null;
  const groups = phone.replace(/^(\+31|0031)\s?(\(0\)\s?)?/, "").split(/[\s.\-/()]+/).filter(Boolean);
  if (groups.slice(1).some((group) => group.length === 1)) return null;
  return phone.slice(0, 60);
}

// Picks the company name: JSON-LD, og:site_name, then the part of the title that best matches the domain.
function companyName(html, domain, ld) {
  const label = domain.split(".")[0].replace(/-/g, "");
  const letters = (value) => value.toLowerCase().replace(/[^a-z0-9]/g, "");
  const score = (value) => {
    const text = letters(value);
    if (!text) return 0;
    if (text.includes(label) || label.includes(text)) return 3;
    let common = 0;
    for (let size = Math.min(label.length, 6); size >= 4 && !common; size -= 1) {
      for (let index = 0; index + size <= label.length; index += 1) if (text.includes(label.slice(index, index + size))) common = 2;
    }
    return common;
  };
  const generic = /^(home|homepage|welkom|welcome|start|startpagina|hoofdpagina|index|website|officiële website|official website)$/i;
  const candidates = [];
  const strip = (value) => value.replace(/^(welkom|welcome)( (bij|op|in|to|at))?\s+/i, "").trim();
  if (ld.name) candidates.push(strip(decodeText(ld.name)));
  const site = meta(html, "og:site_name") || meta(html, "application-name");
  if (site) candidates.push(strip(site));
  const parts = titleOf(html)
    .split(/\s+[|–—:·•»\-]\s+|\s*[|–—·•»]\s*/)
    .map((part) => strip(part.trim()))
    .filter((part) => part.length >= 2 && !generic.test(part));
  candidates.push(...parts);
  const usable = candidates.filter((value) => value.length >= 2 && value.length <= 90 && !generic.test(value) && !/^https?:/.test(value));
  usable.sort((a, b) => score(b) - score(a));
  if (usable.length && score(usable[0]) > 0) return usable[0];
  if (ld.name && decodeText(ld.name).length <= 90) return decodeText(ld.name);
  if (site && site.length <= 90) return site;
  const label2 = domain.split(".")[0];
  return label2.charAt(0).toUpperCase() + label2.slice(1);
}

function details(html) {
  const text = visibleText(html);
  const ld = jsonLd(html);
  const kvk = ld.kvk && /^\d{8}$/.test(ld.kvk) ? ld.kvk : text.match(KVK_RE)?.[1]?.replace(/\D/g, "") || null;
  const btw = (ld.vat && BTW_RE.test(ld.vat) ? ld.vat : text.match(BTW_RE)?.[0])?.replace(/\s/g, "").toUpperCase() || null;
  let postcode = null;
  let city = null;
  let street = null;
  if (ld.postcode && /^[1-9]\d{3}\s?[A-Z]{2}$/i.test(String(ld.postcode).trim()) && (!ld.country || COUNTRY_NL.test(String(ld.country)))) {
    postcode = String(ld.postcode).trim().toUpperCase().replace(/^(\d{4})\s?/, "$1 ");
    city = typeof ld.city === "string" ? decodeText(ld.city) : null;
    street = typeof ld.street === "string" ? decodeText(ld.street) : null;
  } else {
    const match = POSTCODE_RE.exec(text);
    if (match) {
      postcode = `${match[1]} ${match[2]}`;
      city = cleanCity(match[3]);
      // The street is on the same line before the postcode, or on the line above.
      const before = text.slice(0, match.index).split("\n");
      const sameLine = before.pop() || "";
      street = (sameLine.trim().length > 4 ? sameLine : before.pop() || "").match(STREET_BEFORE_RE)?.[1]?.trim() || null;
    }
  }
  const telLink = html.match(/href=["']tel:([^"']{6,30})["']/i)?.[1];
  const phone = cleanPhone(ld.phone) || cleanPhone(telLink && decodeURIComponent(telLink)) || cleanPhone(text.match(PHONE_RE)?.[0]);
  const mailLink = html.match(/href=["']mailto:([^"'?]{5,120})/i)?.[1];
  let email = ld.email || (mailLink && decodeURIComponent(mailLink)) || text.match(EMAIL_RE)?.[0] || null;
  if (email && (!EMAIL_RE.test(email) || /\.(png|jpe?g|gif|webp|svg)$/i.test(email) || /example|sentry|wixpress|domain\.com/i.test(email))) email = null;
  return { ld, kvk, btw, postcode, city, street, phone, email: email?.trim().slice(0, 200) ?? null, text };
}

function contactLink(html, baseUrl) {
  for (const match of html.matchAll(/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]{0,200}?)<\/a>/gi)) {
    const href = match[1];
    const label = decodeText(match[2]);
    if (!/contact|over-ons|about|impressum|colofon|disclaimer|algemene-voorwaarden/i.test(href + " " + label)) continue;
    try {
      const url = new URL(href, baseUrl);
      if (url.hostname.replace(/^www\./, "") !== new URL(baseUrl).hostname.replace(/^www\./, "")) continue;
      if (/\.(pdf|jpe?g|png|zip)$/i.test(url.pathname)) continue;
      return url.toString();
    } catch {
      // ignore
    }
  }
  return null;
}

// Loads a candidate and decides whether it is a Dutch company site.
async function evaluate(target) {
  const home = await loadHome(target);
  if (!home?.ok) return { result: "unreachable", reason: String(home?.status || home?.error || "") };
  const finalDomain = domainOf(home.url);
  const title = titleOf(home.html);
  if (finalDomain && (PLATFORM.test(`${finalDomain}.`) || /^(facebook|instagram|twitter|x|linkedin)\.com$/.test(finalDomain))) return { result: "skip", reason: "platform", finalDomain };
  if (PARKED.test(title) || (home.html.length < 2500 && PARKED.test(visibleText(home.html)))) return { result: "skip", reason: "parked", finalDomain };
  const lang = home.html.match(/<html[^>]+lang=["']?([a-z]{2})/i)?.[1]?.toLowerCase() || "";
  let info = details(home.html);
  let page = home;
  const enough = (value) => value.kvk || value.btw || (value.postcode && value.phone);
  if (!enough(info)) {
    const link = contactLink(home.html, home.url);
    if (link) {
      try {
        const contact = await fetchHtml(link);
        if (contact.ok) {
          const more = details(contact.html);
          info = {
            ...more,
            ld: { ...more.ld, ...info.ld, name: info.ld.name || more.ld.name },
            kvk: info.kvk || more.kvk,
            btw: info.btw || more.btw,
            postcode: info.postcode || more.postcode,
            city: info.postcode ? info.city : more.city,
            street: info.postcode ? info.street : more.street,
            phone: info.phone || more.phone,
            email: info.email || more.email,
          };
          page = contact;
        }
      } catch {
        // contact page did not load: decide on the home page alone
      }
    }
  }
  if (!enough(info)) return { result: "skip", reason: "no company details", finalDomain };
  // A non-Dutch site that only mentions a Dutch postcode somewhere is not enough: require .nl, Dutch language or a KvK/BTW.
  if (!finalDomain?.endsWith(".nl") && lang !== "nl" && !info.kvk && !info.btw) return { result: "skip", reason: "not Dutch", finalDomain };
  const name = companyName(home.html, finalDomain || domainOf(target), info.ld).slice(0, 300);
  if (GOVERNMENT.test(finalDomain || "") || /^(gemeente|provincie|waterschap|ministerie|politie)\b/i.test(name)) {
    return { result: "skip", reason: "government", finalDomain };
  }
  const description = [title, meta(home.html, "description") || meta(home.html, "og:description")].filter(Boolean).join(" — ").slice(0, 600) || null;
  return {
    result: "company",
    finalDomain,
    company: {
      name,
      website_url: new URL("/", home.url).toString(),
      email: info.email,
      phone: info.phone,
      street_address: info.street?.slice(0, 200) || null,
      postcode: info.postcode,
      city: info.city?.slice(0, 120) || null,
      site_description: description,
      kvk: info.kvk,
      btw: info.btw,
    },
    page: page.url,
  };
}

// ---------- check ----------

function readChecked() {
  const checked = new Map();
  if (!existsSync(CHECKED_FILE)) return checked;
  for (const line of readFileSync(CHECKED_FILE, "utf8").split("\n")) {
    const [domain, result, kvk] = line.split("\t");
    // "company" rows are in the database (and so in the known domains) once saved; one that was not saved
    // because the run stopped before the batch was written is checked again.
    if (domain && result !== "company") checked.set(domain, { result, kvk });
    else if (domain && kvk) checked.set(`kvk:${kvk}`, { result, kvk });
  }
  return checked;
}

function readCandidates() {
  const lists = readdirSync(CACHE_DIR).filter((file) => file.endsWith(".txt"));
  // Web search results first: they are few and were chosen as companies.
  lists.sort((a, b) => (a === "commoncrawl.txt") - (b === "commoncrawl.txt") || a.localeCompare(b));
  const seen = new Set();
  const candidates = [];
  for (const file of lists) {
    for (const line of readFileSync(new URL(file, CACHE_DIR), "utf8").split(/\r?\n/)) {
      const value = line.trim();
      const domain = value && domainOf(value);
      if (!domain || seen.has(domain)) continue;
      seen.add(domain);
      candidates.push({ domain, target: /^https?:\/\//.test(value) ? value : domain, list: file.replace(/\.txt$/, "") });
    }
  }
  return candidates;
}

async function check() {
  const concurrency = Number(arg("--concurrency", 60)) || 60;
  const limit = Number(arg("--limit", 0)) || 0;
  const pool = await connect();
  const known = await knownCompanies(pool);
  const checked = readChecked();
  const kvks = new Set([...checked.values()].map((value) => value.kvk).filter(Boolean));
  const all = readCandidates();
  const todo = all.filter((candidate) => !known.domains.has(candidate.domain) && !checked.has(candidate.domain) && !PLATFORM.test(`${candidate.domain}.`) && !GOVERNMENT.test(candidate.domain));
  const queue = limit ? todo.slice(0, limit) : todo;
  console.log(`${new Date().toISOString()} ${all.length} candidates, ${known.domains.size} known domains, ${checked.size} checked before; checking ${queue.length}`);

  const stats = { done: 0, added: 0, unreachable: 0, skipped: 0, known: 0, duplicate: 0 };
  const reasons = {};
  const started = Date.now();
  let index = 0;
  let pending = [];
  let saving = 0;

  const flush = async () => {
    if (!pending.length) return;
    const batch = pending;
    pending = [];
    saving += batch.length;
    const columns = ["external_id", "name", "website_url", "email", "phone", "street_address", "postcode", "city", "site_description", "source"];
    try {
      const result = await pool.query(
        `insert into public.companies (${columns.join(", ")})
         select * from unnest(${columns.map((_, i) => `$${i + 1}::text[]`).join(", ")})
         on conflict (external_id) do nothing`,
        columns.map((column) => batch.map((row) => row[column] ?? null)),
      );
      stats.added += result.rowCount;
    } catch (error) {
      console.log(`insert failed (${batch.length} rows): ${error.message}`);
    } finally {
      saving -= batch.length;
    }
  };

  const worker = async () => {
    for (;;) {
      const candidate = queue[index++];
      if (!candidate) return;
      let outcome;
      try {
        outcome = await Promise.race([
          evaluate(candidate.target),
          new Promise((resolve) => setTimeout(() => resolve({ result: "unreachable", reason: "deadline" }), timeoutMs * 5)),
        ]);
      } catch (error) {
        outcome = { result: "unreachable", reason: error?.message?.slice(0, 60) };
      }
      let kvk = "";
      if (outcome.result === "company") {
        const company = outcome.company;
        kvk = company.kvk || "";
        if (outcome.finalDomain && outcome.finalDomain !== candidate.domain && known.domains.has(outcome.finalDomain)) {
          outcome = { result: "known", reason: `redirects to ${outcome.finalDomain}` };
        } else if (known.names.has(nameKey(company.name))) {
          outcome = { result: "known", reason: "same name" };
        } else if (kvk && kvks.has(kvk)) {
          outcome = { result: "duplicate", reason: `KvK ${kvk}` };
        } else {
          if (kvk) kvks.add(kvk);
          known.names.add(nameKey(company.name));
          if (outcome.finalDomain) known.domains.add(outcome.finalDomain);
          pending.push({ ...company, external_id: `web:${outcome.finalDomain || candidate.domain}`, source: "web" });
          if (pending.length >= 200) await flush();
        }
      }
      if (outcome.result === "unreachable") stats.unreachable += 1;
      else if (outcome.result === "skip") stats.skipped += 1;
      else if (outcome.result === "known") stats.known += 1;
      else if (outcome.result === "duplicate") stats.duplicate += 1;
      if (outcome.result !== "company") reasons[outcome.reason || outcome.result] = (reasons[outcome.reason || outcome.result] || 0) + 1;
      appendFileSync(CHECKED_FILE, `${candidate.domain}\t${outcome.result}\t${kvk}\t${candidate.list}\t${String(outcome.reason || "").replace(/\s+/g, " ").slice(0, 60)}\n`);
      stats.done += 1;
      if (stats.done % 500 === 0 || stats.done === queue.length) {
        const rate = stats.done / ((Date.now() - started) / 1000);
        console.log(
          `${stats.done}/${queue.length} found=${stats.added + saving + pending.length} known=${stats.known} dup=${stats.duplicate} skipped=${stats.skipped}` +
            ` unreachable=${stats.unreachable} ${rate.toFixed(1)}/s ~${Math.round((queue.length - stats.done) / Math.max(rate, 0.01) / 60)} min left`,
        );
      }
    }
  };
  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  await flush();
  const top = Object.entries(reasons).filter(([reason]) => !reason.startsWith("redirects")).sort((a, b) => b[1] - a[1]).slice(0, 12);
  console.log(`${new Date().toISOString()} done`, stats, Object.fromEntries(top));
  await pool.end();
}

// ---------- main ----------

const isMain = /discover-companies\.mjs$/.test(process.argv[1] || "");
if (!isMain) {
  // imported as a module
} else if (command === "collect" && sourceName === "commoncrawl") {
  await collectCommonCrawl(Number(arg("--max", 400000)) || 400000);
} else if (command === "collect" && sourceName === "file" && sourcePath) {
  collectFile(sourcePath, arg("--name", "websearch").replace(/[^\w-]/g, ""));
} else if (command === "check") {
  await check();
} else if (command === "test") {
  for (const target of process.argv.slice(3)) {
    const outcome = await evaluate(target).catch((error) => ({ result: "error", reason: error.message }));
    console.log(target, JSON.stringify({ ...outcome, company: outcome.company && { ...outcome.company, site_description: undefined } }));
  }
} else {
  console.log("usage: collect commoncrawl [--max N] | collect file <path> [--name websearch] | check [--concurrency 60] [--limit N] | test <url>...");
  process.exit(1);
}
