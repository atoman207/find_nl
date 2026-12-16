import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

const USER_AGENT = "Mozilla/5.0 (compatible; NLCompanyDirectory/1.0; hero image lookup)";
const MAX_BYTES = 700_000;

/** True for loopback, private, link-local and other addresses a public website never has. */
function isPrivateAddress(address: string): boolean {
  if (isIP(address) === 6) {
    const value = address.toLowerCase();
    if (value === "::1" || value === "::") return true;
    if (value.startsWith("fc") || value.startsWith("fd") || value.startsWith("fe80")) return true;
    const mapped = value.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    return mapped ? isPrivateAddress(mapped[1]) : false;
  }
  const [a, b] = address.split(".").map(Number);
  return (
    a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224
  );
}

async function isPublicUrl(url: URL) {
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  if (url.port && !["80", "443"].includes(url.port)) return false;
  try {
    const addresses = await lookup(url.hostname, { all: true });
    return addresses.length > 0 && addresses.every((entry) => !isPrivateAddress(entry.address));
  } catch {
    return false;
  }
}

/** Fetches a public web page (following up to 4 redirects, each checked), returning its final URL and start of the HTML. */
async function fetchPage(start: string) {
  let url = new URL(start);
  for (let hop = 0; hop < 5; hop += 1) {
    if (!(await isPublicUrl(url))) return null;
    const response = await fetch(url, {
      redirect: "manual",
      headers: { "user-agent": USER_AGENT, accept: "text/html,application/xhtml+xml", "accept-language": "nl,en;q=0.8" },
      signal: AbortSignal.timeout(6000),
    });
    if (response.status >= 300 && response.status < 400 && response.headers.get("location")) {
      url = new URL(response.headers.get("location")!, url);
      continue;
    }
    if (!response.ok || !(response.headers.get("content-type") ?? "").includes("html") || !response.body) return null;
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let received = 0;
    while (received < MAX_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      received += value.byteLength;
    }
    await reader.cancel().catch(() => {});
    return { url, html: new TextDecoder().decode(Buffer.concat(chunks)) };
  }
  return null;
}

function attribute(tag: string, name: string) {
  const match = tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
  return (match?.[1] ?? match?.[2] ?? match?.[3] ?? "").trim();
}

function decode(value: string) {
  return value.replace(/&amp;/g, "&").replace(/&#x2F;/gi, "/").replace(/&#47;/g, "/").replace(/&quot;/g, '"');
}

const PLACEHOLDER = /transparent|blank|placeholder|spacer|loader|loading|dummy|pixel|1x1|grey\.gif|empty/i;
const NOT_A_PHOTO = /logo|icon|sprite|avatar|favicon|badge|flag|payment|tracking|emoji|\.svg(\?|$)|\.gif(\?|$)/i;

/** The real image of an <img>, also when it is lazy-loaded (data-src, data-lazyload, srcset, ...). */
function imageSource(tag: string) {
  for (const name of ["data-lazyload", "data-src", "data-lazy-src", "data-original", "data-bg", "data-background", "data-image", "src"]) {
    const value = attribute(tag, name);
    if (value && !value.startsWith("data:") && !PLACEHOLDER.test(value)) return value;
  }
  const srcset = attribute(tag, "data-srcset") || attribute(tag, "srcset");
  if (srcset) {
    // The widest candidate of the srcset.
    const options = srcset.split(",").map((part) => part.trim().split(/\s+/));
    options.sort((a, b) => (Number.parseInt(b[1] ?? "0", 10) || 0) - (Number.parseInt(a[1] ?? "0", 10) || 0));
    if (options[0]?.[0]) return options[0][0];
  }
  return "";
}

/** Candidate image URLs in order of preference: social preview image, then a hero or banner image on the page. */
function candidates(html: string) {
  const found: string[] = [];
  const head = html.slice(0, 200_000);
  for (const tag of head.match(/<meta\b[^>]*>/gi) ?? []) {
    const key = (attribute(tag, "property") || attribute(tag, "name")).toLowerCase();
    if (["og:image", "og:image:secure_url", "og:image:url", "twitter:image", "twitter:image:src"].includes(key)) {
      found.push(attribute(tag, "content"));
    }
  }
  for (const tag of head.match(/<link\b[^>]*>/gi) ?? []) {
    if (attribute(tag, "rel").toLowerCase() === "image_src") found.push(attribute(tag, "href"));
  }
  // A background image on a hero, banner or header section.
  for (const match of html.matchAll(/class\s*=\s*["'][^"']*(?:hero|banner|header|slider|cover|jumbotron)[^"']*["'][^>]*?url\(\s*['"]?([^'")]+)/gi)) {
    found.push(match[1]);
  }
  // An <img> (or slider slide) that is marked as hero/banner, or is declared large.
  const images = (html.match(/<(?:img|source|div|section|li)\b[^>]*>/gi) ?? []).filter((tag) => /^<(img|source)/i.test(tag) || /data-(bg|background|lazyload|image)=/i.test(tag));
  const photos: string[] = [];
  for (const tag of images) {
    const src = imageSource(tag);
    if (!src || NOT_A_PHOTO.test(src)) continue;
    const marked = /hero|banner|header|slider|slide|cover|jumbotron|carousel|rev-/i.test(`${attribute(tag, "class")} ${attribute(tag, "id")} ${src}`);
    const width = Number.parseInt(attribute(tag, "width"), 10);
    if (marked || width >= 800) found.push(src);
    else if (/\.(jpe?g|webp|avif|png)(\?|$)/i.test(src) && !(width > 0 && width < 300)) photos.push(src);
  }
  // Any background image in an inline style.
  for (const match of html.matchAll(/background(?:-image)?\s*:\s*url\(\s*['"]?([^'")]+\.(?:jpe?g|webp|avif|png)[^'")]*)/gi)) {
    if (!NOT_A_PHOTO.test(match[1])) found.push(match[1]);
  }
  // Last resort: the first photo on the page.
  found.push(...photos.slice(0, 1));
  return found.map(decode).filter((value) => value && !value.startsWith("data:") && !PLACEHOLDER.test(value));
}

/** The main image of a company website, as an absolute https/http URL, or null when there is none. */
export async function findHeroImage(website: string): Promise<string | null> {
  const page = await fetchPage(website).catch(() => null);
  if (!page) return null;
  for (const candidate of candidates(page.html)) {
    try {
      const url = new URL(candidate, page.url);
      if (url.protocol !== "http:" && url.protocol !== "https:") continue;
      // WordPress names resized copies "photo-300x169.jpg": use the original instead of a small thumbnail.
      if (url.pathname.includes("/wp-content/")) url.pathname = url.pathname.replace(/-\d{2,4}x\d{2,4}(\.\w+)$/, "$1");
      return url.toString().slice(0, 1000);
    } catch {
      // not a URL: try the next one
    }
  }
  return null;
}
