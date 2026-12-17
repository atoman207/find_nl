import { readFileSync } from "node:fs";
import pg from "pg";
import { dropRemovedCompanies } from "./removed-companies.mjs";

const CBS_INDUSTRY = "https://opendata.cbs.nl/ODataApi/OData/81589NED";
const CBS_REGION = "https://opendata.cbs.nl/ODataApi/OData/81578NED";
const INDUSTRY_PERIOD = "2026KW04";
const REGION_PERIOD = "2026JJ00";
const USER_AGENT = "NLCompanyDirectory/1.0 (https://www.cbs.nl/nl-nl/cijfers/detail/81589NED)";
const PROVINCES = [
  "wd:Q752",
  "wd:Q770",
  "wd:Q772",
  "wd:Q773",
  "wd:Q774",
  "wd:Q775",
  "wd:Q776",
  "wd:Q701",
  "wd:Q694",
  "wd:Q705",
  "wd:Q1101",
  "wd:Q1093",
];
const CLASSES = [
  ["Q4830453", "business"],
  ["Q6881511", "enterprise"],
  ["Q891723", "public company"],
  ["Q783794", "company"],
  ["Q22687", "bank"],
  ["Q1058914", "software company"],
  ["Q161726", "multinational"],
  ["Q46970", "airline"],
];
const PROVINCE_ORDER = [
  "Groningen",
  "Fryslân",
  "Drenthe",
  "Overijssel",
  "Flevoland",
  "Gelderland",
  "Utrecht",
  "Noord-Holland",
  "Zuid-Holland",
  "Zeeland",
  "Noord-Brabant",
  "Limburg",
];
const CITY_PROVINCE = {
  amsterdam: "Noord-Holland",
  haarlem: "Noord-Holland",
  alkmaar: "Noord-Holland",
  hilversum: "Noord-Holland",
  amstelveen: "Noord-Holland",
  zaandam: "Noord-Holland",
  rotterdam: "Zuid-Holland",
  "den haag": "Zuid-Holland",
  "the hague": "Zuid-Holland",
  "'s-gravenhage": "Zuid-Holland",
  leiden: "Zuid-Holland",
  delft: "Zuid-Holland",
  dordrecht: "Zuid-Holland",
  gouda: "Zuid-Holland",
  zoetermeer: "Zuid-Holland",
  utrecht: "Utrecht",
  amersfoort: "Utrecht",
  eindhoven: "Noord-Brabant",
  tilburg: "Noord-Brabant",
  breda: "Noord-Brabant",
  "'s-hertogenbosch": "Noord-Brabant",
  "den bosch": "Noord-Brabant",
  helmond: "Noord-Brabant",
  maastricht: "Limburg",
  heerlen: "Limburg",
  roermond: "Limburg",
  venlo: "Limburg",
  arnhem: "Gelderland",
  nijmegen: "Gelderland",
  apeldoorn: "Gelderland",
  ede: "Gelderland",
  zwolle: "Overijssel",
  enschede: "Overijssel",
  deventer: "Overijssel",
  hengelo: "Overijssel",
  groningen: "Groningen",
  assen: "Drenthe",
  emmen: "Drenthe",
  leeuwarden: "Fryslân",
  sneek: "Fryslân",
  lelystad: "Flevoland",
  almere: "Flevoland",
  middelburg: "Zeeland",
  vlissingen: "Zeeland",
  goes: "Zeeland",
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function num(value) {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function sectionFromDivision(division) {
  const ranges = [
    ["A", 1, 3],
    ["B", 6, 9],
    ["C", 10, 33],
    ["D", 35, 35],
    ["E", 36, 39],
    ["F", 41, 43],
    ["G", 45, 47],
    ["H", 49, 53],
    ["I", 55, 56],
    ["J", 58, 63],
    ["K", 64, 66],
    ["L", 68, 68],
    ["M", 69, 75],
    ["N", 77, 82],
    ["O", 84, 84],
    ["P", 85, 85],
    ["Q", 86, 88],
    ["R", 90, 93],
    ["S", 94, 96],
    ["T", 97, 98],
    ["U", 99, 99],
  ];
  for (const [letter, start, end] of ranges) {
    if (division >= start && division <= end) return letter;
  }
  return null;
}

function classifyTitle(title) {
  const trimmed = title.trim();
  if (/^[A-U]-[A-U]\b/.test(trimmed) || /^Business Economy\b/i.test(trimmed) || /^Totaal\b/i.test(trimmed)) {
    return { level: "aggregate", sbi: trimmed.split(/\s+/)[0], letter: null };
  }
  const section = trimmed.match(/^([A-U])\s+\S/);
  if (section) return { level: "section", sbi: section[1], letter: section[1] };
  const dotted = trimmed.match(/^(\d{2}(?:\.\d{1,3})?)\s+\S/);
  const compact = trimmed.match(/^(\d{2,5})\s+\S/);
  const sbi = dotted?.[1] || compact?.[1] || null;
  if (!sbi) return { level: "aggregate", sbi: null, letter: null };
  const division = Number(sbi.slice(0, 2));
  const letter = sectionFromDivision(division);
  const depth = sbi.includes(".") ? sbi.replace(".", "").length : sbi.length;
  const level = depth <= 2 ? "division" : depth === 3 ? "group" : depth === 4 ? "class" : "subclass";
  return { level, sbi, letter };
}

function industrySortKey(level, letter, sbi, title) {
  if (level === "aggregate" || !letter) return `Z-${title}`;
  if (level === "section") return `${letter}-0`;
  return `${letter}-${sbi || title}`;
}

function sqlStatements(sql) {
  return sql
    .split(/;\s*\n/)
    .map((part) => part.replace(/;+\s*$/g, "").trim())
    .filter((part) => part && !part.split("\n").every((line) => !line.trim() || line.trim().startsWith("--")));
}

async function fetchJson(url) {
  let lastError;
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(120000) });
      if (!response.ok) {
        const body = await response.text();
        throw new Error(`CBS ${response.status} ${body.slice(0, 180)}`);
      }
      return await response.json();
    } catch (error) {
      lastError = error;
      console.log(`retry ${attempt} ${url.slice(0, 100)}`);
      await sleep(800 * attempt);
    }
  }
  throw lastError;
}

async function fetchOData(url) {
  const rows = [];
  let next = url.includes("$format=") ? url : `${url}${url.includes("?") ? "&" : "?"}$format=json`;
  for (let guard = 0; next && guard < 80; guard += 1) {
    const json = await fetchJson(next);
    rows.push(...(json.value ?? []));
    next = json["odata.nextLink"] ?? null;
  }
  return rows;
}

async function sparql(query, { timeoutMs = 45000, attempts = 3 } = {}) {
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await fetch("https://query.wikidata.org/sparql", {
        method: "POST",
        headers: {
          Accept: "application/sparql-results+json",
          "Content-Type": "application/x-www-form-urlencoded",
          "User-Agent": USER_AGENT,
        },
        body: new URLSearchParams({ query }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const text = await response.text();
      if (text.includes("StackOverflowError") || text.includes("MalformedQuery") || text.includes("Lexical error")) {
        throw new Error(text.slice(0, 180));
      }
      if (response.status === 429 || response.status >= 500) {
        lastError = new Error(text.slice(0, 180));
        if (attempt === attempts) break;
        await sleep(800 * attempt);
        continue;
      }
      if (!response.ok) throw new Error(text.slice(0, 300));
      return JSON.parse(text);
    } catch (error) {
      lastError = error;
      const message = String(error.message || "");
      if (message.includes("MalformedQuery") || message.includes("Lexical error") || message.includes("StackOverflow")) throw error;
      if (attempt === attempts) break;
      await sleep(800 * attempt);
    }
  }
  throw lastError;
}

function bindingValue(row, key) {
  const value = row?.[key]?.value;
  if (!value) return null;
  const trimmed = value.trim();
  return trimmed || null;
}

function cleanLabel(value) {
  if (!value || /^Q\d+$/.test(value)) return null;
  return value;
}

function validEmail(value) {
  if (!value) return null;
  const cleaned = value.replace(/^mailto:/i, "").split("?")[0].trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned) ? cleaned.slice(0, 200) : null;
}

function normalizeLogo(value) {
  if (!value) return null;
  if (value.includes("Special:FilePath/")) {
    const file = decodeURIComponent(value.split("Special:FilePath/")[1] || "").split("?")[0];
    if (!file) return null;
    return `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file)}?width=240`;
  }
  return value.replace(/^http:\/\//i, "https://").slice(0, 500);
}

function socialUrl(value, build) {
  if (!value) return null;
  if (/^https?:\/\//i.test(value)) return value.slice(0, 500);
  const handle = value.replace(/^@/, "").trim();
  if (!handle || /\s/.test(handle)) return null;
  return build(encodeURIComponent(handle)).slice(0, 500);
}

function sectionLetterFromLabel(label) {
  if (!label) return null;
  const rules = [
    [/bank|verzeker|financ|belegg|pensioen|insurance|investment|asset management|hypotheek|payment|betaal/i, "K"],
    [/software|internet|telecommunic|computer|\bict\b|informatie|telecom|hosting|semiconductor|\bchip\b|cyber|video\s?game/i, "J"],
    [/supermarket|supermarkt|detailhandel|groothandel|retail|winkel|wholesale|department store/i, "G"],
    [/hotel|restaurant|horeca|catering|brewery|brouwer|café|cafe|coffee|fast food|\bbeer\b/i, "I"],
    [/agricultur|landbouw|boerderij|\bfarm\b|visser|fisher|bosbouw|forestry/i, "A"],
    [/construction|\bbouw\b|aannemer|civil engineering/i, "F"],
    [/airline|luchtvaart|transport|vervoer|logist|railway|spoor|shipping|scheep|postal/i, "H"],
    [/energy|energie|electric|petroleum|\boil\b|olie|\bpower\b/i, "D"],
    [/waste|afval|water supply|waterbedrijf/i, "E"],
    [/mining|delfstof|mijnbouw/i, "B"],
    [/hospital|ziekenhuis|health|gezondheid|pharma|farmac|medical|biotech|\bzorg\b/i, "Q"],
    [/universit|onderwijs|education|\bschool\b|hogeschool/i, "P"],
    [/government|overheid|ministry|ministerie/i, "O"],
    [/sport|football|voetbal|media|broadcast|omroep|television|publisher|uitgever|museum|music|film|recreation|cultuur/i, "R"],
    [/real estate|onroerend|vastgoed|housing association|woningcorpor/i, "L"],
    [/consult|advies|accountan|legal|advocat|law firm|research|architect/i, "M"],
    [/staffing|uitzend|cleaning|schoonmaak|security company|facility/i, "N"],
    [/manufactur|industrie|chemical|chemie|voedingsmiddel|automotive|steel|staal|electronics|machine/i, "C"],
  ];
  for (const [pattern, letter] of rules) {
    if (pattern.test(label)) return letter;
  }
  return null;
}

function canonicalProvince(label) {
  if (!label) return null;
  const key = label.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "");
  if (key === "friesland" || key === "fryslan") return "Fryslân";
  const match = PROVINCE_ORDER.find((name) => name.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "") === key);
  return match || null;
}

function provinceFromCity(city) {
  if (!city) return null;
  const key = city.split(",")[0].trim().toLowerCase();
  return CITY_PROVINCE[key] || null;
}

async function loadCompanies() {
  const companies = new Map();
  for (const [classId, label] of CLASSES) {
    for (let offset = 0; offset <= 8000; offset += 400) {
      const query = `
SELECT ?item ?itemLabel ?website WHERE {
  ?item wdt:P31 wd:${classId};
        wdt:P17 wd:Q55;
        wdt:P856 ?website.
  FILTER NOT EXISTS { ?item wdt:P31 wd:Q5 }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "nl,en". }
}
ORDER BY ?item
LIMIT 400 OFFSET ${offset}`;
      let json;
      try {
        json = await sparql(query);
      } catch (error) {
        console.log(`class ${label} offset ${offset} failed: ${error.message.slice(0, 160)}`);
        break;
      }
      const rows = json.results?.bindings ?? [];
      let added = 0;
      for (const row of rows) {
        const id = bindingValue(row, "item")?.split("/").pop();
        const name = cleanLabel(bindingValue(row, "itemLabel"));
        const website = bindingValue(row, "website");
        if (!id || !name || !website || name.length < 2) continue;
        const existing = companies.get(id);
        if (!existing) {
          companies.set(id, { external_id: id, name: name.slice(0, 300), website_url: website.slice(0, 500), classLabel: label });
          added += 1;
        } else if (existing.website_url.startsWith("http://") && website.startsWith("https://")) {
          existing.website_url = website.slice(0, 500);
        }
      }
      console.log(`${label} offset ${offset}: ${rows.length} rows, ${added} new, total ${companies.size}`);
      if (rows.length < 400) break;
      await sleep(700);
    }
    await sleep(700);
  }

  const ids = [...companies.keys()];
  let provinceLookup = true;
  for (let index = 0; index < ids.length; index += 50) {
    const batch = ids.slice(index, index + 50);
    const values = batch.map((id) => `wd:${id}`).join(" ");
    const query = `
SELECT ?item ?logo ?email ?industryLabel ?cityLabel ?linkedin ?youtube WHERE {
  VALUES ?item { ${values} }
  OPTIONAL { ?item wdt:P154 ?logo }
  OPTIONAL { ?item wdt:P968 ?email }
  OPTIONAL { ?item wdt:P452 ?industry }
  OPTIONAL { ?item wdt:P159 ?city }
  OPTIONAL { ?item wdt:P4264 ?linkedin }
  OPTIONAL { ?item wdt:P2397 ?youtube }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "nl,en". }
}`;
    let json;
    try {
      json = await sparql(query, { timeoutMs: 40000, attempts: 2 });
    } catch (error) {
      console.log(`enrich ${index} failed: ${error.message.slice(0, 160)}`);
      await sleep(800);
      continue;
    }
    const grouped = new Map();
    for (const row of json.results?.bindings ?? []) {
      const id = bindingValue(row, "item")?.split("/").pop();
      if (!id) continue;
      const current = grouped.get(id) ?? {
        emails: [],
        industries: [],
        logos: [],
        cities: [],
        provinces: [],
        linkedin: null,
        youtube: null,
      };
      const email = validEmail(bindingValue(row, "email"));
      const industry = cleanLabel(bindingValue(row, "industryLabel"));
      const logo = normalizeLogo(bindingValue(row, "logo"));
      const city = cleanLabel(bindingValue(row, "cityLabel"));
      const province = canonicalProvince(bindingValue(row, "provinceLabel"));
      if (email && !current.emails.includes(email)) current.emails.push(email);
      if (industry && !current.industries.includes(industry)) current.industries.push(industry);
      if (logo && !current.logos.includes(logo)) current.logos.push(logo);
      if (city && !current.cities.includes(city)) current.cities.push(city);
      if (province && !current.provinces.includes(province)) current.provinces.push(province);
      current.linkedin ||= bindingValue(row, "linkedin");
      current.youtube ||= bindingValue(row, "youtube");
      grouped.set(id, current);
    }
    for (const [id, extra] of grouped) {
      const company = companies.get(id);
      if (!company) continue;
      company.email = extra.emails[0] ?? null;
      company.industry_label = extra.industries.join(", ").slice(0, 400) || null;
      company.logo_url = extra.logos[0] ?? null;
      company.city = (extra.cities[0] ?? "").slice(0, 120) || null;
      company.province = extra.provinces[0] ?? provinceFromCity(company.city);
      company.social_linkedin = socialUrl(extra.linkedin, (handle) => `https://www.linkedin.com/company/${handle}`);
      // X, Facebook and Instagram are deliberately not looked up.
      company.social_youtube = extra.youtube
        ? /^https?:\/\//i.test(extra.youtube)
          ? extra.youtube.slice(0, 500)
          : extra.youtube.startsWith("UC")
            ? `https://www.youtube.com/channel/${extra.youtube}`
            : `https://www.youtube.com/${extra.youtube.replace(/^@/, "@")}`
        : null;
    }
    if (provinceLookup) {
      try {
        const provinceJson = await sparql(
          `
SELECT ?item ?provinceLabel WHERE {
  VALUES ?item { ${values} }
  ?item wdt:P159/wdt:P131?/wdt:P131? ?province.
  VALUES ?province { ${PROVINCES.join(" ")} }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "nl,en". }
}`,
          { timeoutMs: 15000, attempts: 1 },
        );
        for (const row of provinceJson.results?.bindings ?? []) {
          const id = bindingValue(row, "item")?.split("/").pop();
          const province = canonicalProvince(bindingValue(row, "provinceLabel"));
          const company = id ? companies.get(id) : null;
          if (company && province) company.province = province;
        }
      } catch (error) {
        provinceLookup = false;
        console.log(`province lookup disabled: ${error.message.slice(0, 120)}`);
      }
    }
    console.log(`enriched ${Math.min(index + batch.length, ids.length)} / ${ids.length}`);
    await sleep(350);
  }
  return [...companies.values()];
}

async function connect() {
  let password = process.env.SUPABASE_DB_PASSWORD ?? "";
  if (password.startsWith('"') && password.endsWith('"')) password = password.slice(1, -1);
  const candidates = [
    { host: "db.kctelquqpkuzaduinqgy.supabase.co", port: 5432, user: "postgres" },
    { host: "aws-1-eu-west-1.pooler.supabase.com", port: 5432, user: "postgres.kctelquqpkuzaduinqgy" },
  ];
  let lastError;
  for (const candidate of candidates) {
    const client = new pg.Client({
      ...candidate,
      password,
      database: "postgres",
      ssl: { rejectUnauthorized: false },
      connectionTimeoutMillis: 15000,
    });
    try {
      await client.connect();
      console.log(`connected ${candidate.host}`);
      return client;
    } catch (error) {
      lastError = error;
      console.log(`skip ${candidate.host} ${error.code || error.message}`);
      try {
        await client.end();
      } catch {}
    }
  }
  throw lastError;
}

async function insertUnnest(client, statement, columns) {
  const size = columns[0]?.length ?? 0;
  for (let index = 0; index < size; index += 250) {
    await client.query(statement, columns.map((column) => column.slice(index, index + 250)));
  }
}

async function verifyRest(expectedCompanies) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const response = await fetch(
    `${url}/rest/v1/companies?select=id,name,website_url,email,logo_url,region_name,industry_title&order=name.asc`,
    {
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        Prefer: "count=exact",
        Range: "0-4",
      },
    },
  );
  const text = await response.text();
  console.log("publishable read", response.status, response.headers.get("content-range"));
  if (!response.ok) throw new Error(text.slice(0, 400));
  const rows = JSON.parse(text);
  const range = response.headers.get("content-range") || "";
  const total = Number(range.split("/")[1]);
  if (!Number.isFinite(total) || total !== expectedCompanies) {
    throw new Error(`Expected ${expectedCompanies} companies via the publishable key, received ${range}`);
  }
  console.log("sample", rows.map((row) => row.name).join(", "));
}

async function main() {
  console.log("loading CBS industries");
  const [industryCodes, industryPeriods, industryRows, regionCodes, regionPeriods] = await Promise.all([
    fetchOData(`${CBS_INDUSTRY}/BedrijfstakkenBranchesSBI2008`),
    fetchOData(`${CBS_INDUSTRY}/Perioden`),
    fetchOData(`${CBS_INDUSTRY}/TypedDataSet?$filter=${encodeURIComponent(`Perioden eq '${INDUSTRY_PERIOD}'`)}&$format=json`),
    fetchOData(`${CBS_REGION}/RegioS`),
    fetchOData(`${CBS_REGION}/Perioden`),
  ]);
  const industryPeriod = industryPeriods.find((row) => row.Key === INDUSTRY_PERIOD);
  const regionPeriod = regionPeriods.find((row) => row.Key === REGION_PERIOD);
  const observationByKey = new Map(industryRows.map((row) => [String(row.BedrijfstakkenBranchesSBI2008).trim(), row]));
  console.log(`industry codes ${industryCodes.length}, observations ${industryRows.length}`);

  const industries = industryCodes.map((row) => {
    const title = String(row.Title).replace(/\s+/g, " ").trim();
    const classified = classifyTitle(title);
    const observation = observationByKey.get(String(row.Key).trim());
    return {
      rawKey: row.Key,
      cbs_key: String(row.Key).trim(),
      title,
      description: row.Description ? String(row.Description).replace(/\s+/g, " ").trim().slice(0, 4000) : null,
      sbi_code: classified.sbi,
      section_letter: classified.letter,
      level: classified.level,
      company_count: num(observation?.TotaalBedrijven_1),
      size_1: num(observation?.k_1WerkzaamPersoon_2),
      size_2: num(observation?.k_2WerkzamePersonen_3),
      size_3_5: num(observation?.k_3Tot5WerkzamePersonen_4),
      size_5_10: num(observation?.k_5Tot10WerkzamePersonen_5),
      size_10_20: num(observation?.k_10Tot20WerkzamePersonen_6),
      size_20_50: num(observation?.k_20Tot50WerkzamePersonen_7),
      size_50_100: num(observation?.k_50Tot100WerkzamePersonen_8),
      size_100_plus: num(observation?.k_100WerkzamePersonenOfMeer_9),
      natural_persons: num(observation?.NatuurlijkePersonen_12),
      legal_persons: num(observation?.Rechtspersonen_13),
      period: INDUSTRY_PERIOD,
      period_label: industryPeriod?.Title ?? INDUSTRY_PERIOD,
      period_status: industryPeriod?.Status ?? null,
      sort_key: industrySortKey(classified.level, classified.letter, classified.sbi, title),
    };
  });
  const levelCounts = industries.reduce((counts, row) => {
    counts[row.level] = (counts[row.level] || 0) + 1;
    return counts;
  }, {});
  console.log("industry levels", levelCounts);
  if ((levelCounts.section || 0) < 15) {
    console.log(industries.slice(0, 25).map((row) => `${row.level} ${row.title}`));
    throw new Error("SBI sections were not recognized.");
  }

  const regions = [];
  for (const row of regionCodes) {
    const key = String(row.Key).trim();
    const title = String(row.Title).replace(/\s+/g, " ").trim();
    let level = null;
    if (key === "NL01") level = "country";
    else if (key.startsWith("LD")) level = "landsdeel";
    else if (key.startsWith("PV")) level = "province";
    if (!level) continue;
    const name = level === "country" ? title : title.replace(/\s*\((PV|LD)\)\s*$/, "");
    if (/buitenland|niet in te delen/i.test(name)) continue;
    const order = PROVINCE_ORDER.indexOf(name);
    const sort_key =
      level === "country"
        ? `0-${name}`
        : level === "landsdeel"
          ? `1-${name}`
          : `2-${String(order === -1 ? 50 : order).padStart(2, "0")}-${name}`;
    regions.push({
      rawKey: row.Key,
      cbs_key: key,
      name,
      level,
      establishment_count: null,
      period: REGION_PERIOD,
      period_label: regionPeriod?.Title ?? "2026",
      period_status: regionPeriod?.Status ?? null,
      sort_key,
    });
  }

  const totalIndustry = industries.find((row) => row.cbs_key === "T001081");
  if (!totalIndustry) throw new Error("CBS total industry A-U was not found.");
  const regionalTotals = await fetchOData(
    `${CBS_REGION}/TypedDataSet?$filter=${encodeURIComponent(
      `Perioden eq '${REGION_PERIOD}' and BedrijfstakkenBranchesSBI2008 eq '${totalIndustry.rawKey}'`,
    )}&$format=json`,
  );
  const totalByRegion = new Map(regionalTotals.map((row) => [String(row.RegioS).trim(), num(row.Vestigingen_1)]));
  for (const region of regions) region.establishment_count = totalByRegion.get(region.cbs_key) ?? null;
  console.log(`regions ${regions.length}, regional total rows ${regionalTotals.length}`);

  const sections = industries.filter((row) => row.level === "section");
  const regionKeys = new Set(regions.map((region) => region.cbs_key));
  const regionIndustries = [];
  for (const section of sections) {
    const rows = await fetchOData(
      `${CBS_REGION}/TypedDataSet?$filter=${encodeURIComponent(
        `Perioden eq '${REGION_PERIOD}' and BedrijfstakkenBranchesSBI2008 eq '${section.rawKey}'`,
      )}&$format=json`,
    );
    for (const row of rows) {
      const regionKey = String(row.RegioS).trim();
      if (!regionKeys.has(regionKey)) continue;
      regionIndustries.push({
        region_key: regionKey,
        industry_key: section.cbs_key,
        establishment_count: num(row.Vestigingen_1),
        period: REGION_PERIOD,
      });
    }
    console.log(`${section.title}: ${rows.length} regional rows`);
  }

  console.log("loading public company profiles");
  const companies = await loadCompanies();
  const sectionByLetter = new Map(sections.map((section) => [section.section_letter, section]));
  const regionByName = new Map(regions.filter((region) => region.level === "province").map((region) => [region.name, region]));
  for (const company of companies) {
    const letter = sectionLetterFromLabel(company.industry_label) || sectionLetterFromLabel(company.classLabel);
    const section = letter ? sectionByLetter.get(letter) : null;
    const provinceName = company.province || provinceFromCity(company.city);
    const region = provinceName ? regionByName.get(provinceName) : null;
    company.region_key = region?.cbs_key ?? null;
    company.region_name = region?.name ?? null;
    company.industry_key = section?.cbs_key ?? null;
    company.industry_title = section?.title ?? null;
    company.source = "wikidata";
    company.source_url = `https://www.wikidata.org/wiki/${company.external_id}`;
  }
  const withEmail = companies.filter((company) => company.email).length;
  const withLogo = companies.filter((company) => company.logo_url).length;
  const withSocial = companies.filter((company) =>
    [company.social_linkedin, company.social_youtube].some(Boolean),
  ).length;
  console.log(`profiles ${companies.length}, emails ${withEmail}, logos ${withLogo}, social ${withSocial}`);
  if (companies.length === 0) throw new Error("No public company profiles were found.");

  const client = await connect();
  try {
    const schema = readFileSync(new URL("./schema.sql", import.meta.url), "utf8");
    const statements = sqlStatements(schema);
    await client.query("begin");
    for (const statement of statements) await client.query(statement);
    await insertUnnest(
      client,
      `insert into public.industries (
        cbs_key, title, description, sbi_code, section_letter, level,
        company_count, size_1, size_2, size_3_5, size_5_10, size_10_20,
        size_20_50, size_50_100, size_100_plus, natural_persons, legal_persons,
        period, period_label, period_status, sort_key
      ) select * from unnest(
        $1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[],
        $7::int[], $8::int[], $9::int[], $10::int[], $11::int[], $12::int[],
        $13::int[], $14::int[], $15::int[], $16::int[], $17::int[],
        $18::text[], $19::text[], $20::text[], $21::text[]
      )
      on conflict (cbs_key) do update set
        title = excluded.title, description = excluded.description, sbi_code = excluded.sbi_code,
        section_letter = excluded.section_letter, level = excluded.level, company_count = excluded.company_count,
        size_1 = excluded.size_1, size_2 = excluded.size_2, size_3_5 = excluded.size_3_5, size_5_10 = excluded.size_5_10,
        size_10_20 = excluded.size_10_20, size_20_50 = excluded.size_20_50, size_50_100 = excluded.size_50_100,
        size_100_plus = excluded.size_100_plus, natural_persons = excluded.natural_persons,
        legal_persons = excluded.legal_persons, period = excluded.period, period_label = excluded.period_label,
        period_status = excluded.period_status, sort_key = excluded.sort_key, updated_at = now()`,
      [
        "cbs_key",
        "title",
        "description",
        "sbi_code",
        "section_letter",
        "level",
        "company_count",
        "size_1",
        "size_2",
        "size_3_5",
        "size_5_10",
        "size_10_20",
        "size_20_50",
        "size_50_100",
        "size_100_plus",
        "natural_persons",
        "legal_persons",
        "period",
        "period_label",
        "period_status",
        "sort_key",
      ].map((key) => industries.map((row) => row[key])),
    );
    await insertUnnest(
      client,
      `insert into public.regions (
        cbs_key, name, level, establishment_count, period, period_label, period_status, sort_key
      ) select * from unnest($1::text[], $2::text[], $3::text[], $4::int[], $5::text[], $6::text[], $7::text[], $8::text[])
      on conflict (cbs_key) do update set
        name = excluded.name, level = excluded.level, establishment_count = excluded.establishment_count,
        period = excluded.period, period_label = excluded.period_label, period_status = excluded.period_status,
        sort_key = excluded.sort_key, updated_at = now()`,
      ["cbs_key", "name", "level", "establishment_count", "period", "period_label", "period_status", "sort_key"].map((key) =>
        regions.map((row) => row[key]),
      ),
    );
    await client.query("delete from public.region_industries");
    await insertUnnest(
      client,
      `insert into public.region_industries (region_key, industry_key, establishment_count, period)
       select * from unnest($1::text[], $2::text[], $3::int[], $4::text[])`,
      ["region_key", "industry_key", "establishment_count", "period"].map((key) => regionIndustries.map((row) => row[key])),
    );
    await insertUnnest(
      client,
      `insert into public.companies (
        external_id, name, logo_url, website_url, email, city, region_key, region_name,
        industry_key, industry_title, industry_label, social_linkedin, social_youtube, source, source_url
      ) select * from unnest(
        $1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::text[],
        $9::text[], $10::text[], $11::text[], $12::text[], $13::text[], $14::text[], $15::text[]
      )
      on conflict (external_id) do update set
        name = excluded.name, logo_url = excluded.logo_url, website_url = excluded.website_url,
        email = coalesce(excluded.email, companies.email), city = excluded.city,
        region_key = case when excluded.region_key is null and companies.region_inferred then companies.region_key else excluded.region_key end,
        region_name = case when excluded.region_key is null and companies.region_inferred then companies.region_name else excluded.region_name end,
        region_inferred = companies.region_inferred and excluded.region_key is null,
        industry_key = case when excluded.industry_key is null and companies.industry_inferred then companies.industry_key else excluded.industry_key end,
        industry_title = case when excluded.industry_key is null and companies.industry_inferred then companies.industry_title else excluded.industry_title end,
        industry_inferred = companies.industry_inferred and excluded.industry_key is null,
        industry_label = excluded.industry_label, social_linkedin = excluded.social_linkedin,
        social_youtube = excluded.social_youtube, source = excluded.source, source_url = excluded.source_url,
        updated_at = now()`,
      [
        "external_id",
        "name",
        "logo_url",
        "website_url",
        "email",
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
      ].map((key) => companies.map((row) => row[key] ?? null)),
    );
    // Wikidata companies that are no longer in the source are removed; all other rows are kept.
    const removed = await client.query(
      "delete from public.companies where source = 'wikidata' and not (external_id = any($1::text[]))",
      [companies.map((row) => row.external_id)],
    );
    console.log(`removed ${removed.rowCount} Wikidata companies that are no longer in the source`);
    await dropRemovedCompanies(client);
    await client.query("commit");
    try {
      await client.query("notify pgrst, 'reload schema'");
    } catch (error) {
      console.log("schema reload notify skipped", error.message);
    }
    const counts = await client.query(
      "select (select count(*) from public.companies) as companies, (select count(*) from public.industries) as industries, (select count(*) from public.regions) as regions",
    );
    console.log("database", counts.rows[0]);
  } catch (error) {
    try {
      await client.query("rollback");
    } catch {}
    throw error;
  } finally {
    await client.end();
  }

  await sleep(1500);
  await verifyRest(companies.length);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
