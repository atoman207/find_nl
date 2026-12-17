// Fills in a province and an industry where the source data had none.
//   Province: from other companies in the same city, then the same 4-digit postcode area.
//   Industry: from keywords in the source label, the company name and the website title and description
//             (stored by find-pages.mjs). Only rows without an industry, or with an earlier inferred one, change.
// Inferred values are flagged (region_inferred, industry_inferred) and kept by later imports.
//
//   node --env-file=.env.local scripts/classify.mjs
import pg from "pg";

const client = new pg.Client({
  host: "db.kctelquqpkuzaduinqgy.supabase.co",
  port: 5432,
  user: "postgres",
  password: process.env.SUPABASE_DB_PASSWORD,
  database: "postgres",
  ssl: { rejectUnauthorized: false },
});

// Keyword stems per SBI section letter, Dutch and English. Matched at the start of a word.
const KEYWORDS = {
  A: ["boerderij", "agrar", "landbouw", "kwekerij", "tuinbouw", "veehouderij", "melkvee", "akkerbouw", "visserij", "bosbouw", "farm"],
  C: ["fabriek", "fabricage", "productie", "manufactur", "machinebouw", "metaalbewerk", "metaal", "staalbouw", "constructiebedrijf",
    "plaatwerk", "drukkerij", "brouwerij", "industri", "verpakking", "kunststof", "meubelmak", "factory", "engineering & manufacturing"],
  D: ["energie", "energy", "zonnepane", "solar", "windenergie", "laadpal", "warmtepomp"],
  E: ["afval", "recycl", "waterbedrijf", "riolering", "sloopwerk", "containerverhuur"],
  F: ["bouwbedrijf", "aannem", "bouw", "construction", "installat", "loodgiet", "dakdek", "schilder", "timmer", "renovat", "verbouw",
    "elektrotechn", "klimaattechn", "stukadoor", "tegelzet", "metsel", "grondwerk", "bestrating", "hovenier", "kozijn", "keukenmontage"],
  G: ["winkel", "webshop", "webwinkel", "groothandel", "wholesale", "e-commerce", "ecommerce", "verkoop", "shop", "store", "dealer",
    "importeur", "distributeur", "retail", "outlet", "boetiek", "boutique"],
  H: ["transport", "logistie", "logistic", "koerier", "verhuis", "taxi", "expeditie", "shipping", "opslag", "warehous", "vervoer",
    "pakketdienst", "bus", "freight", "haven"],
  I: ["restaurant", "eetcaf", "café", "cafe", "hotel", "bistro", "lunchroom", "catering", "pizzeria", "brasserie", "bed & breakfast",
    "b&b", "camping", "snackbar", "horeca", "grand café", "bakkerij-café"],
  J: ["software", "ict", "it-dienst", "it dienst", "webdesign", "webdevelop", "website", "app-ontwikk", "app ontwikk", "hosting",
    "saas", "cloud", "telecom", "uitgever", "publish", "omroep", "broadcast", "media", "kunstmatige intelligentie", "data", "cyber"],
  K: ["bank", "verzeker", "insurance", "hypothe", "mortgage", "financieel advies", "financial", "invest", "fintech", "crowdfund",
    "vermogensbeheer", "pensioen", "lening", "krediet"],
  L: ["makelaar", "vastgoed", "real estate", "woningverhuur", "vve-beheer", "vastgoedbeheer", "property"],
  M: ["advocat", "advocaat", "notaris", "accountan", "administratiekantoor", "administrat", "boekhoud", "belastingadvies", "consultan",
    "adviesbureau", "advies", "ingenieur", "engineering", "architect", "marketing", "reclame", "ontwerp", "design", "onderzoek",
    "research", "juridisch", "legal", "fotograf", "vertaal", "communicatiebureau", "dierenarts", "veterinar"],
  N: ["uitzendbureau", "uitzend", "recruit", "werving", "detacher", "schoonmaak", "cleaning", "beveilig", "security", "verhuur",
    "rental", "lease", "reisbureau", "travel", "facilit", "callcenter", "evenementenbureau", "event"],
  O: ["gemeente", "overheid", "government", "provincie", "waterschap", "ministerie", "politie", "brandweer", "rijkswaterstaat"],
  P: ["school", "opleiding", "training", "cursus", "academy", "academie", "onderwijs", "rijschool", "bijles", "education", "university",
    "universiteit", "hogeschool", "taalschool", "coaching"],
  Q: ["zorg", "huisarts", "tandarts", "mondzorg", "fysiotherap", "kliniek", "clinic", "therap", "healthcare", "thuiszorg", "apothe",
    "psycholo", "verloskund", "orthodont", "kinderopvang", "dagbesteding", "ziekenhuis", "praktijk voor", "osteopa", "podotherap"],
  R: ["sport", "fitness", "museum", "theater", "theatre", "kunst", "muziek", "recreatie", "dansschool", "golf", "zwembad", "escape room",
    "bioscoop", "galerie", "gallery", "festival", "manege", "speeltuin"],
  S: ["kapper", "kapsalon", "haarmode", "salon", "beauty", "schoonheid", "nagelstudio", "uitvaart", "vereniging", "massage", "wasserette",
    "stomerij", "reparatie", "tattoo", "barbershop", "barber", "kerk", "church", "hondentrim", "pedicure"],
};

const SECTION_KEYS = {
  A: "301000", B: "305700", C: "307500", D: "346600", E: "348000", F: "350000", G: "354200", H: "383100", I: "389100",
  J: "391600", K: "396300", L: "402000", M: "403300", N: "410200", O: "417400", P: "419000", Q: "422400", R: "428100",
  S: "435500",
};

const PATTERNS = Object.entries(KEYWORDS).map(([letter, words]) => [
  letter,
  words.map((word) => new RegExp(`(^|[^a-zà-ÿ])${word.replace(/[.*+?^${}()|[\]\\&]/g, "\\$&")}`, "i")),
]);

/** Best SBI section letter for a piece of text, or null when no section clearly wins. */
export function guessSection(text) {
  if (!text) return null;
  const scores = [];
  for (const [letter, patterns] of PATTERNS) {
    let score = 0;
    for (const pattern of patterns) if (pattern.test(text)) score += 1;
    if (score) scores.push([letter, score]);
  }
  scores.sort((a, b) => b[1] - a[1]);
  if (scores.length === 0) return null;
  if (scores.length > 1 && scores[0][1] === scores[1][1]) return null;
  return scores[0][0];
}

async function fillRegions() {
  const byCity = await client.query(
    `with votes as (
       select lower(city) as city_key, region_key, region_name, count(*) as n,
              row_number() over (partition by lower(city) order by count(*) desc) as rank,
              sum(count(*)) over (partition by lower(city)) as total
       from companies
       where region_key is not null and not region_inferred and city is not null
       group by lower(city), region_key, region_name
     )
     update companies c
     set region_key = v.region_key, region_name = v.region_name, region_inferred = true
     from votes v
     where (c.region_key is null or c.region_inferred) and lower(c.city) = v.city_key and v.rank = 1 and v.n * 10 >= v.total * 8`,
  );
  const byPostcode = await client.query(
    `with votes as (
       select left(regexp_replace(postcode, '\\s', '', 'g'), 4) as pc4, region_key, region_name, count(*) as n,
              row_number() over (partition by left(regexp_replace(postcode, '\\s', '', 'g'), 4) order by count(*) desc) as rank
       from companies
       where region_key is not null and not region_inferred and postcode ~ '^[1-9][0-9]{3}'
       group by 1, region_key, region_name
     )
     update companies c
     set region_key = v.region_key, region_name = v.region_name, region_inferred = true
     from votes v
     where c.region_key is null and c.postcode ~ '^[1-9][0-9]{3}'
       and left(regexp_replace(c.postcode, '\\s', '', 'g'), 4) = v.pc4 and v.rank = 1`,
  );
  console.log(`provinces filled: ${byCity.rowCount} from the city, ${byPostcode.rowCount} from the postcode`);
}

async function fillIndustries() {
  const titles = new Map(
    (await client.query("select section_letter, title from industries where level = 'section'")).rows.map((row) => [
      row.section_letter,
      row.title,
    ]),
  );
  const { rows } = await client.query(
    `select id, name, industry_label, site_description
     from companies
     where industry_key is null or industry_inferred`,
  );
  const updates = { id: [], key: [], title: [] };
  const cleared = [];
  const tally = {};
  for (const row of rows) {
    const label = row.industry_label && !["office", "office: company"].includes(row.industry_label) ? row.industry_label : "";
    const letter = guessSection(label) ?? guessSection([row.name, row.site_description].filter(Boolean).join(" — "));
    if (!letter) {
      cleared.push(row.id);
      continue;
    }
    updates.id.push(row.id);
    updates.key.push(SECTION_KEYS[letter]);
    updates.title.push(titles.get(letter) ?? letter);
    tally[letter] = (tally[letter] ?? 0) + 1;
  }
  for (let index = 0; index < updates.id.length; index += 5000) {
    await client.query(
      `update companies c
       set industry_key = u.key, industry_title = u.title, industry_inferred = true
       from unnest($1::uuid[], $2::text[], $3::text[]) as u(id, key, title)
       where c.id = u.id`,
      [updates.id.slice(index, index + 5000), updates.key.slice(index, index + 5000), updates.title.slice(index, index + 5000)],
    );
  }
  // An earlier guess that no longer holds is removed rather than kept.
  await client.query(
    `update companies set industry_key = null, industry_title = null, industry_inferred = false
     where industry_inferred and id = any($1::uuid[])`,
    [cleared],
  );
  console.log(`industries inferred for ${updates.id.length} of ${rows.length} unclassified companies`, tally);
}

await client.connect();
// The updates touch most of the table; the default statement timeout is too short for that.
await client.query("set statement_timeout = 0");
await fillRegions();
await fillIndustries();
const { rows } = await client.query(
  `select count(*)::int as total,
          count(*) filter (where region_key is null)::int as no_region,
          count(*) filter (where industry_key is null)::int as no_industry
   from companies`,
);
console.log(rows[0]);
await client.end();
