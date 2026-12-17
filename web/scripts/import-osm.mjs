// Imports named businesses in the Netherlands from OpenStreetMap (Overpass API, ODbL)
// into public.companies, next to the Wikidata profiles written by import-data.mjs.
// Run after import-data.mjs: that script recreates the companies table.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import pg from "pg";
import { dropRemovedCompanies } from "./removed-companies.mjs";

// overpass-api.de is listed twice so it gets two of every three attempts.
const OVERPASS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass-api.de/api/interpreter",
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
];
// Each province response is kept here, so an interrupted run resumes instead of fetching everything again.
// Pass --fresh to fetch every province again.
const CACHE_DIR = new URL("./.osm-cache/", import.meta.url);
const FRESH = process.argv.includes("--fresh");
const USER_AGENT = "NLCompanyDirectory/1.0 (OpenStreetMap business import)";
const PROVINCES = [
  ["NL-GR", "Groningen"],
  ["NL-FR", "Fryslân"],
  ["NL-DR", "Drenthe"],
  ["NL-OV", "Overijssel"],
  ["NL-FL", "Flevoland"],
  ["NL-GE", "Gelderland"],
  ["NL-UT", "Utrecht"],
  ["NL-NH", "Noord-Holland"],
  ["NL-ZH", "Zuid-Holland"],
  ["NL-ZE", "Zeeland"],
  ["NL-NB", "Noord-Brabant"],
  ["NL-LI", "Limburg"],
];
const AMENITIES =
  "restaurant|cafe|bar|pub|fast_food|ice_cream|biergarten|nightclub|pharmacy|bank|bureau_de_change|dentist|doctors|clinic|veterinary|car_rental|car_wash|fuel|cinema|driving_school|childcare|kindergarten|casino|marketplace|bicycle_rental|boat_rental|money_transfer";
const TOURISM = "hotel|guest_house|hostel|motel|camp_site|chalet|apartment";
const INACTIVE = /^(vacant|disused|abandoned|no|closed)$/i;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const LEISURE =
  "fitness_centre|sports_centre|sports_hall|golf_course|horse_riding|dance|ice_rink|swimming_pool|climbing|bowling_alley|escape_game|amusement_arcade|water_park|trampoline_park|miniature_golf|sauna|tanning_salon";

// Each province is fetched in smaller queries: busy Overpass servers reject one large query.
// The first three make up {iso}.json; "leisure" (gyms, sports centres, ...) is cached on its own.
const QUERY_PARTS = {
  shops: ["nwr(area.p)[name][shop];"],
  offices: ["nwr(area.p)[name][office];", "nwr(area.p)[name][craft];", "nwr(area.p)[name][industrial];"],
  services: [
    `nwr(area.p)[name][amenity~"^(${AMENITIES})$"];`,
    `nwr(area.p)[name][tourism~"^(${TOURISM})$"];`,
    "nwr(area.p)[name][healthcare][!amenity];",
  ],
  leisure: [`nwr(area.p)[name][leisure~"^(${LEISURE})$"][!shop][!amenity];`],
};
const BASE_PARTS = ["shops", "offices", "services"];

function provinceQuery(iso, part) {
  return `[out:json][timeout:300];
area["ISO3166-2"="${iso}"]["admin_level"="4"]->.p;
(
  ${QUERY_PARTS[part].join("\n  ")}
);
out center tags;`;
}

async function overpass(query) {
  let lastError;
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const endpoint = OVERPASS[attempt % OVERPASS.length];
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "User-Agent": USER_AGENT, "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ data: query }),
        signal: AbortSignal.timeout(960_000),
      });
      const text = await response.text();
      if (!response.ok) throw new Error(`${endpoint} ${response.status} ${text.slice(0, 160)}`);
      if (!text.trimStart().startsWith("{")) throw new Error(`${endpoint} sent no JSON: ${text.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 160)}`);
      const json = JSON.parse(text);
      if (json.remark && /runtime error|timed out|out of memory/i.test(json.remark)) throw new Error(json.remark);
      return json.elements ?? [];
    } catch (error) {
      lastError = error;
      console.log(`  retry ${attempt + 1}: ${String(error.message).slice(0, 160)}`);
      await sleep(Math.min(120_000, 10_000 * (attempt + 1)));
    }
  }
  throw lastError;
}

const SHOP_SERVICES = {
  hairdresser: "S",
  beauty: "S",
  laundry: "S",
  dry_cleaning: "S",
  tattoo: "S",
  massage: "S",
  funeral_directors: "S",
  cosmetics_service: "S",
  travel_agency: "N",
  copyshop: "N",
  rental: "N",
  tool_hire: "N",
  storage_rental: "N",
  estate_agent: "L",
  money_lender: "K",
  pawnbroker: "K",
  ticket: "N",
  photo_studio: "M",
};
const OFFICE = {
  insurance: "K",
  financial: "K",
  financial_advisor: "K",
  bank: "K",
  investment: "K",
  tax_advisor: "M",
  accountant: "M",
  lawyer: "M",
  notary: "M",
  architect: "M",
  engineer: "M",
  consulting: "M",
  advertising_agency: "M",
  research: "M",
  surveyor: "M",
  graphic_design: "M",
  translator: "M",
  veterinary: "M",
  estate_agent: "L",
  property_management: "L",
  housing_association: "L",
  it: "J",
  telecommunication: "J",
  newspaper: "J",
  publisher: "J",
  software: "J",
  web_design: "J",
  employment_agency: "N",
  travel_agent: "N",
  coworking: "N",
  security: "N",
  cleaning: "N",
  government: "O",
  administrative: "O",
  police: "O",
  diplomatic: "U",
  educational_institution: "P",
  tutoring: "P",
  ngo: "S",
  association: "S",
  foundation: "S",
  charity: "S",
  religion: "S",
  political_party: "S",
  union: "S",
  logistics: "H",
  moving_company: "H",
  courier: "H",
  transport: "H",
  energy_supplier: "D",
  water_utility: "E",
  construction_company: "F",
  construction: "F",
  healthcare: "Q",
  therapist: "Q",
  physician: "Q",
  medical: "Q",
};
const CRAFT_BUILD =
  /^(carpenter|builder|plumber|electrician|roofer|painter|tiler|hvac|glaziery|plasterer|stonemason|floorer|insulation|scaffolder|bricklayer|window_construction|parquet_layer|sweep|heating_engineer|metal_construction|joiner)$/;
const AMENITY = {
  pharmacy: "G",
  fuel: "G",
  marketplace: "G",
  bank: "K",
  bureau_de_change: "K",
  money_transfer: "K",
  dentist: "Q",
  doctors: "Q",
  clinic: "Q",
  veterinary: "M",
  car_rental: "N",
  bicycle_rental: "N",
  boat_rental: "N",
  car_wash: "S",
  cinema: "J",
  driving_school: "P",
  kindergarten: "P",
  childcare: "Q",
  casino: "R",
};

function sectionLetter(tags) {
  if (tags.amenity && AMENITY[tags.amenity]) return AMENITY[tags.amenity];
  if (tags.amenity || tags.tourism) return "I";
  if (tags.healthcare) return "Q";
  if (tags.shop) return SHOP_SERVICES[tags.shop] ?? "G";
  if (tags.office) return OFFICE[tags.office] ?? null;
  if (tags.craft) {
    if (CRAFT_BUILD.test(tags.craft)) return "F";
    if (tags.craft === "caterer") return "I";
    if (tags.craft === "photographer") return "M";
    if (tags.craft === "gardener") return "N";
    if (tags.craft === "hairdresser") return "S";
    return "C";
  }
  if (tags.leisure) return "R";
  if (tags.industrial) {
    if (/warehouse|logistics|port|depot|distributor/.test(tags.industrial)) return "H";
    if (/scrap|waste|recycling/.test(tags.industrial)) return "E";
    if (/agricultur|farm|greenhouse|horticulture/.test(tags.industrial)) return "A";
    if (/oil|gas|power|electric/.test(tags.industrial)) return "D";
    return "C";
  }
  return null;
}

function categoryLabel(tags) {
  for (const key of ["shop", "office", "craft", "amenity", "tourism", "healthcare", "industrial", "leisure"]) {
    const value = tags[key];
    if (value && value !== "yes") return `${key}: ${value.replace(/_/g, " ").replace(/;/g, ", ")}`.slice(0, 400);
    if (value === "yes") return key;
  }
  return null;
}

function isActive(tags) {
  for (const key of ["shop", "office", "craft", "amenity", "tourism", "healthcare", "industrial", "leisure"]) {
    if (tags[key] && INACTIVE.test(tags[key])) return false;
  }
  return !tags["disused:shop"] && !tags.disused && !tags["abandoned"] && !tags["end_date"];
}

function first(tags, keys) {
  for (const key of keys) {
    const value = tags[key]?.split(";")[0]?.trim();
    if (value) return value;
  }
  return null;
}

function normalizeUrl(value) {
  if (!value) return null;
  let url = value.trim();
  if (!/^https?:\/\//i.test(url)) {
    if (!/^[\w.-]+\.[a-z]{2,}(\/|$)/i.test(url)) return null;
    url = `https://${url}`;
  }
  try {
    return new URL(url).toString().slice(0, 500);
  } catch {
    return null;
  }
}

function socialUrl(value, base) {
  if (!value) return null;
  if (/^https?:\/\//i.test(value)) return normalizeUrl(value);
  if (/^(www\.)?[\w-]+\.com\//i.test(value)) return normalizeUrl(value);
  const handle = value.replace(/^@/, "").trim();
  if (!handle || /\s/.test(handle)) return null;
  return `${base}${encodeURIComponent(handle)}`.slice(0, 500);
}

function validEmail(value) {
  if (!value) return null;
  const cleaned = value.replace(/^mailto:/i, "").trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned) ? cleaned.slice(0, 200) : null;
}

function toCompany(element, province) {
  const tags = element.tags ?? {};
  const name = tags.name?.replace(/\s+/g, " ").trim();
  if (!name || name.length < 2 || !isActive(tags)) return null;
  const street = [tags["addr:street"], tags["addr:housenumber"]].filter(Boolean).join(" ") || null;
  return {
    external_id: `osm:${element.type[0]}${element.id}`,
    name: name.slice(0, 300),
    website_url: normalizeUrl(first(tags, ["website", "contact:website", "url", "brand:website"])),
    email: validEmail(first(tags, ["email", "contact:email"])),
    phone: first(tags, ["phone", "contact:phone", "contact:mobile"])?.slice(0, 60) ?? null,
    street_address: street?.slice(0, 200) ?? null,
    postcode: tags["addr:postcode"]?.replace(/\s+/g, " ").trim().toUpperCase().slice(0, 12) || null,
    city: (tags["addr:city"] || tags["addr:place"] || "").trim().slice(0, 120) || null,
    province,
    letter: sectionLetter(tags),
    industry_label: categoryLabel(tags),
    // X, Facebook and Instagram are deliberately not read.
    social_linkedin: socialUrl(first(tags, ["contact:linkedin", "linkedin"]), "https://www.linkedin.com/company/"),
    social_youtube: socialUrl(first(tags, ["contact:youtube", "youtube"]), "https://www.youtube.com/"),
    wikidata: tags.wikidata ?? null,
    source: "openstreetmap",
    source_url: `https://www.openstreetmap.org/${element.type}/${element.id}`,
  };
}

function dedupeKey(company) {
  const name = company.name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
  const place = company.postcode && company.street_address ? `${company.postcode}|${company.street_address.toLowerCase()}` : null;
  return place ? `${name}|${place}` : null;
}

async function main() {
  const client = new pg.Client({
    host: "db.kctelquqpkuzaduinqgy.supabase.co",
    port: 5432,
    user: "postgres",
    password: process.env.SUPABASE_DB_PASSWORD,
    database: "postgres",
    ssl: { rejectUnauthorized: false },
  });
  await client.connect();

  const { rows: regions } = await client.query("select cbs_key, name from regions where level = 'province'");
  const { rows: sections } = await client.query("select cbs_key, title, section_letter from industries where level = 'section'");
  const { rows: wikidataRows } = await client.query("select external_id from companies where source = 'wikidata'");
  const regionByName = new Map(regions.map((row) => [row.name, row]));
  const sectionByLetter = new Map(sections.map((row) => [row.section_letter, row]));
  const wikidataIds = new Set(wikidataRows.map((row) => row.external_id));

  const companies = new Map();
  const seenPlaces = new Set();
  let duplicates = 0;
  let wikidataOverlap = 0;
  for (const [iso, provinceName] of PROVINCES) {
    console.log(`fetching ${provinceName} (${iso})`);
    mkdirSync(CACHE_DIR, { recursive: true });
    const cacheFile = new URL(`${iso}.json`, CACHE_DIR);
    const fetchPart = async (part) => {
      const partFile = new URL(`${iso}-${part}.json`, CACHE_DIR);
      if (!FRESH && existsSync(partFile)) return JSON.parse(readFileSync(partFile, "utf8"));
      const partElements = await overpass(provinceQuery(iso, part));
      writeFileSync(partFile, JSON.stringify(partElements));
      await sleep(5_000);
      return partElements;
    };
    let elements;
    if (!FRESH && existsSync(cacheFile)) {
      elements = JSON.parse(readFileSync(cacheFile, "utf8"));
      console.log("  base from cache");
    } else {
      elements = [];
      for (const part of BASE_PARTS) {
        const partElements = await fetchPart(part);
        console.log(`  ${part}: ${partElements.length} elements`);
        elements.push(...partElements);
      }
      writeFileSync(cacheFile, JSON.stringify(elements));
    }
    const leisure = await fetchPart("leisure");
    console.log(`  leisure: ${leisure.length} elements`);
    elements.push(...leisure);
    let added = 0;
    for (const element of elements) {
      const company = toCompany(element, provinceName);
      if (!company || companies.has(company.external_id)) continue;
      if (company.wikidata && wikidataIds.has(company.wikidata)) {
        wikidataOverlap += 1;
        continue;
      }
      const key = dedupeKey(company);
      if (key && seenPlaces.has(key)) {
        duplicates += 1;
        continue;
      }
      if (key) seenPlaces.add(key);
      companies.set(company.external_id, company);
      added += 1;
    }
    console.log(`  ${elements.length} elements, ${added} companies added, total ${companies.size}`);
  }
  console.log(`skipped ${duplicates} duplicate entries and ${wikidataOverlap} already listed from Wikidata`);

  const rows = [...companies.values()].map((company) => {
    const region = regionByName.get(company.province);
    const section = company.letter ? sectionByLetter.get(company.letter) : null;
    return {
      ...company,
      region_key: region?.cbs_key ?? null,
      region_name: region?.name ?? null,
      industry_key: section?.cbs_key ?? null,
      industry_title: section?.title ?? null,
    };
  });
  if (rows.length < 50_000) throw new Error(`Only ${rows.length} companies were fetched; refusing to replace the OpenStreetMap rows.`);

  const columns = [
    "external_id",
    "name",
    "website_url",
    "email",
    "phone",
    "street_address",
    "postcode",
    "city",
    "region_key",
    "region_name",
    "industry_key",
    "industry_title",
    "industry_label",
    "social_linkedin",
    "social_youtube",
    "source",
    "source_url",
  ];
  // Regions and industries inferred by scripts/classify.mjs are kept when OpenStreetMap still has none.
  const inferred = { region_key: "region", region_name: "region", industry_key: "industry", industry_title: "industry" };
  const updates = columns
    .filter((column) => column !== "external_id")
    .map((column) => {
      const kind = inferred[column];
      if (!kind) return column === "email" ? "email = coalesce(excluded.email, companies.email)" : `${column} = excluded.${column}`;
      return `${column} = case when excluded.${kind}_key is null and companies.${kind}_inferred then companies.${column} else excluded.${column} end`;
    })
    .concat([
      "region_inferred = companies.region_inferred and excluded.region_key is null",
      "industry_inferred = companies.industry_inferred and excluded.industry_key is null",
    ]);

  try {
    await client.query("begin");
    await client.query(`create temp table osm_import (like public.companies including defaults) on commit drop`);
    for (let index = 0; index < rows.length; index += 2000) {
      const batch = rows.slice(index, index + 2000);
      await client.query(
        `insert into osm_import (${columns.join(", ")})
         select * from unnest(${columns.map((_, i) => `$${i + 1}::text[]`).join(", ")})`,
        columns.map((column) => batch.map((row) => row[column] ?? null)),
      );
    }
    const removed = await client.query(
      `delete from public.companies c
       where c.source = 'openstreetmap'
         and not exists (select 1 from osm_import i where i.external_id = c.external_id)`,
    );
    await client.query(
      `insert into public.companies (${columns.join(", ")})
       select ${columns.join(", ")} from osm_import
       on conflict (external_id) do update set ${updates.join(", ")}, updated_at = now()`,
    );
    await dropRemovedCompanies(client);
    await client.query("commit");
    console.log(`removed ${removed.rowCount} OpenStreetMap rows that are no longer in the source`);
  } catch (error) {
    await client.query("rollback").catch(() => {});
    throw error;
  }

  const { rows: check } = await client.query(
    `select count(*) filter (where source = 'openstreetmap')::int as osm, count(*)::int as total from public.companies`,
  );
  await client.end();
  console.log(`database: ${check[0].osm} OpenStreetMap companies, ${check[0].total} companies in total`);
  if (check[0].osm !== rows.length) {
    throw new Error(`Expected ${rows.length} OpenStreetMap companies in the database, found ${check[0].osm}.`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
