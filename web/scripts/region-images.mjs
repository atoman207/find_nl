// Downloads one landmark photo per province from Wikimedia Commons into public/regions/,
// resized to 560px-wide WebP, with the author and licence in public/regions/credits.json (shown on the region cards).
//   node scripts/region-images.mjs
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import sharp from "sharp";

const UA = "NLCompanyDirectory/1.0 (region card images)";
const ARTICLES = {
  PV20: "Martinitoren",
  PV21: "Leeuwarden",
  PV22: "Dwingelderveld National Park",
  PV23: "Giethoorn",
  PV24: "Oostvaardersplassen",
  PV25: "Hoge Veluwe National Park",
  PV26: "Dom Tower of Utrecht",
  PV27: "Zaanse Schans",
  PV28: "Kinderdijk",
  PV29: "Oosterscheldekering",
  PV30: "St. John's Cathedral ('s-Hertogenbosch)",
  PV31: "Valkenburg aan de Geul",
};
const strip = (html) => (html ?? "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function api(base, params) {
  for (let attempt = 1; ; attempt += 1) {
    const response = await fetch(`${base}?${new URLSearchParams({ format: "json", ...params })}`, { headers: { "User-Agent": UA } });
    const text = await response.text();
    if (text.startsWith("{")) return JSON.parse(text);
    if (attempt === 5) throw new Error(text.slice(0, 120));
    await sleep(10_000 * attempt);
  }
}

const creditsFile = new URL("../public/regions/credits.json", import.meta.url);
const credits = existsSync(creditsFile) ? JSON.parse(readFileSync(creditsFile, "utf8")) : {};
for (const [key, title] of Object.entries(ARTICLES)) {
  const file = new URL(`../public/regions/${key}.webp`, import.meta.url);
  if (credits[key]?.subject === title && existsSync(file)) continue;
  await sleep(3000);
  const page = Object.values((await api("https://en.wikipedia.org/w/api.php", { action: "query", titles: title, prop: "pageimages", piprop: "name", redirects: "1" })).query.pages)[0];
  if (!page.pageimage) throw new Error(`No image for ${title}`);
  const info = Object.values((await api("https://commons.wikimedia.org/w/api.php", {
    action: "query", titles: `File:${page.pageimage}`, prop: "imageinfo", iiprop: "url|extmetadata", iiurlwidth: "640",
  })).query.pages)[0].imageinfo[0];
  const image = await fetch(info.thumburl, { headers: { "User-Agent": UA } });
  if (!image.ok) throw new Error(`${title}: ${image.status}`);
  await sharp(Buffer.from(await image.arrayBuffer())).resize({ width: 560, height: 360, fit: "cover" }).webp({ quality: 72 }).toFile(file.pathname.replace(/^\/([A-Z]:)/, "$1").replaceAll("%20", " "));
  credits[key] = {
    subject: title,
    author: strip(info.extmetadata.Artist?.value) || "Unknown",
    license: strip(info.extmetadata.LicenseShortName?.value) || "See source",
    source: info.descriptionurl,
  };
  writeFileSync(creditsFile, JSON.stringify(credits, null, 2) + "\n");
  console.log(key, title, credits[key].license);
}
