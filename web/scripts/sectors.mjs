// Sorts every company into a themed sector (IT & software, Medicine & pharmacy, Healthcare, Sports & fitness, ...).
// The category (from the source label, e.g. "Bakery") is the finer level inside a sector.
//
// Order of evidence: the source tag ("shop: bakery"), then keywords in the label, the company name and the website
// title and description, then the SBI industry section. Run after every import:
//   node --env-file=.env.local scripts/sectors.mjs
import pg from "pg";

/** Sector names, in display order. Keep in step with SECTORS in src/lib/sectors.ts. */
const SECTOR_NAMES = [
  "IT & software",
  "Electronics & telecom",
  "Medicine & pharmacy",
  "Healthcare",
  "Sports & fitness",
  "Beauty & wellness",
  "Restaurants & cafés",
  "Bars & nightlife",
  "Hotels & holiday stays",
  "Food & groceries",
  "Fashion & accessories",
  "Home & garden",
  "Cars & mobility",
  "Shops & retail",
  "Animals & pets",
  "Finance & insurance",
  "Legal & accounting",
  "Consulting, marketing & design",
  "Real estate",
  "Construction & trades",
  "Manufacturing & industry",
  "Transport & logistics",
  "Energy & environment",
  "Education & childcare",
  "Staffing & business services",
  "Media, culture & leisure",
  "Government & non-profit",
  "Agriculture",
  "Other services",
];

/** Source tag values per sector, as "key:value" or "key:*" for every value of a key. */
const TAGS = {
  "IT & software": ["office:it", "office:software", "office:internet", "office:web_design", "office:telecommunication", "shop:computer", "shop:software"],
  "Electronics & telecom": ["shop:electronics", "shop:mobile_phone", "shop:hifi", "shop:telecommunication", "shop:appliance",
    "shop:camera", "shop:radiotechnics", "shop:electrical", "shop:vacuum_cleaner", "shop:sewing_machine", "craft:electronics_repair"],
  "Medicine & pharmacy": ["amenity:pharmacy", "shop:chemist", "shop:medical_supply", "shop:hearing_aids", "shop:optician",
    "shop:herbalist", "shop:nutrition_supplements", "healthcare:pharmacy", "healthcare:laboratory", "healthcare:optometrist",
    "healthcare:audiologist", "healthcare:blood_donation", "healthcare:sample_collection", "office:medical", "office:laboratory", "craft:optician"],
  "Healthcare": ["amenity:doctors", "amenity:dentist", "amenity:clinic", "amenity:hospital", "healthcare:*", "office:healthcare",
    "office:therapist", "office:physician", "shop:massage_therapy"],
  "Sports & fitness": ["shop:sports", "shop:outdoor", "shop:fishing", "shop:golf", "shop:scuba_diving", "shop:ski", "shop:hunting",
    "shop:equestrian", "shop:surf", "leisure:fitness_centre", "leisure:sports_centre", "leisure:sports_hall", "leisure:golf_course",
    "leisure:horse_riding", "leisure:dance", "leisure:ice_rink", "leisure:swimming_pool", "leisure:climbing", "office:sports"],
  "Beauty & wellness": ["shop:hairdresser", "shop:beauty", "shop:cosmetics", "shop:perfumery", "shop:massage", "shop:tattoo",
    "shop:nails", "shop:hairdresser_supply", "shop:piercing", "shop:tanning", "shop:cosmetics_service", "craft:hairdresser",
    "craft:beautician", "leisure:sauna", "leisure:tanning_salon"],
  "Restaurants & cafés": ["amenity:restaurant", "amenity:fast_food", "amenity:cafe", "amenity:ice_cream", "craft:caterer",
    "shop:caterer"],
  "Bars & nightlife": ["amenity:bar", "amenity:pub", "amenity:nightclub", "amenity:biergarten"],
  "Hotels & holiday stays": ["tourism:*"],
  "Food & groceries": ["shop:supermarket", "shop:convenience", "shop:bakery", "shop:butcher", "shop:cheese", "shop:seafood",
    "shop:greengrocer", "shop:deli", "shop:confectionery", "shop:chocolate", "shop:pastry", "shop:alcohol", "shop:wine",
    "shop:beverages", "shop:coffee", "shop:tea", "shop:farm", "shop:frozen_food", "shop:spices", "shop:health_food",
    "shop:dairy", "shop:organic", "shop:food", "shop:water", "shop:nuts", "shop:pasta", "shop:butcher;deli", "shop:poultry",
    "shop:ice_cream", "shop:catering", "shop:brewing_supplies", "shop:kiosk", "amenity:marketplace", "craft:bakery",
    "craft:confectionery", "craft:butcher", "craft:cheese"],
  "Fashion & accessories": ["shop:clothes", "shop:shoes", "shop:jewelry", "shop:bag", "shop:boutique", "shop:watches",
    "shop:fabric", "shop:leather", "shop:fashion", "shop:fashion_accessories", "shop:tailor", "shop:wool", "shop:sewing",
    "shop:baby_goods", "shop:wedding", "shop:hat", "shop:lingerie", "craft:tailor", "craft:shoemaker", "craft:jeweller",
    "craft:dressmaker", "craft:goldsmith", "craft:watchmaker", "craft:sewing"],
  "Home & garden": ["shop:furniture", "shop:interior_decoration", "shop:kitchen", "shop:houseware", "shop:garden_centre",
    "shop:florist", "shop:doityourself", "shop:hardware", "shop:bed", "shop:curtain", "shop:paint", "shop:lighting",
    "shop:carpet", "shop:bathroom_furnishing", "shop:tiles", "shop:flooring", "shop:window_blind", "shop:doors",
    "shop:garden_furniture", "shop:swimming_pool", "shop:fireplace", "shop:candles", "shop:frame", "shop:glaziery",
    "shop:security", "shop:locksmith", "shop:energy", "shop:stove", "shop:plant_nursery", "craft:upholsterer",
    "craft:gardener", "craft:florist"],
  "Cars & mobility": ["shop:car", "shop:car_repair", "shop:car_parts", "shop:tyres", "shop:motorcycle", "shop:bicycle",
    "shop:scooter", "shop:boat", "shop:caravan", "shop:motorcycle_repair", "shop:fuel", "shop:truck", "shop:car_wash",
    "amenity:fuel", "amenity:car_wash", "amenity:car_rental", "amenity:bicycle_rental", "amenity:boat_rental",
    "craft:car_repair", "craft:boatbuilder"],
  "Animals & pets": ["shop:pet", "shop:pet_grooming", "shop:animal_feed", "amenity:veterinary", "office:veterinary",
    "craft:pet_grooming"],
  "Finance & insurance": ["amenity:bank", "amenity:bureau_de_change", "amenity:money_transfer", "office:insurance",
    "office:financial", "office:financial_advisor", "office:bank", "office:investment", "shop:money_lender",
    "shop:pawnbroker", "shop:insurance", "shop:bank"],
  "Legal & accounting": ["office:lawyer", "office:notary", "office:accountant", "office:tax_advisor", "office:tax"],
  "Consulting, marketing & design": ["office:consulting", "office:advertising_agency", "office:graphic_design",
    "office:architect", "office:engineer", "office:research", "office:surveyor", "office:translator", "office:translation", "office:communication", "office:marketing",
    "office:design", "office:geodesist", "craft:signmaker", "craft:graphic_designer"],
  "Real estate": ["office:estate_agent", "office:property_management", "office:housing_association", "shop:estate_agent",
    "office:real_estate"],
  "Construction & trades": ["office:construction_company", "office:construction", "office:contractor", "shop:trade", "shop:building_materials",
    "craft:*"],
  "Manufacturing & industry": ["industrial:*", "craft:brewery", "craft:distillery", "craft:winery", "craft:metal_construction",
    "craft:blacksmith", "craft:printer", "craft:sawmill", "craft:cabinet_maker", "craft:joiner", "office:manufacturer"],
  "Transport & logistics": ["office:logistics", "office:moving_company", "office:courier", "office:transport", "office:taxi",
    "office:shipping", "office:forwarder", "office:airline", "office:harbour_master"],
  "Energy & environment": ["office:energy_supplier", "office:water_utility", "office:utility", "office:energy", "office:waste"],
  "Education & childcare": ["amenity:childcare", "amenity:kindergarten", "amenity:driving_school", "office:educational_institution",
    "office:tutoring", "office:education", "office:school", "shop:music_school"],
  "Staffing & business services": ["office:employment_agency", "office:coworking", "office:security", "office:cleaning",
    "office:travel_agent", "shop:travel_agency", "shop:copyshop", "shop:rental", "shop:tool_hire", "shop:storage_rental",
    "shop:ticket", "shop:dry_cleaning", "shop:laundry", "office:company_services", "office:administrative_services"],
  "Media, culture & leisure": ["amenity:cinema", "amenity:casino", "office:newspaper", "office:publisher", "office:media", "office:guide",
    "craft:photographer", "shop:photo_studio", "shop:video_games", "shop:games", "shop:art", "shop:music",
    "shop:musical_instrument", "shop:books", "shop:photo", "shop:video", "shop:hobby", "shop:model", "shop:craft",
    "leisure:bowling_alley", "leisure:escape_game", "leisure:amusement_arcade", "leisure:water_park",
    "leisure:trampoline_park", "leisure:miniature_golf", "leisure:*"],
  "Government & non-profit": ["office:government", "office:administrative", "office:police", "office:diplomatic", "office:ngo",
    "office:association", "office:foundation", "office:charity", "office:religion", "office:political_party", "office:union",
    "office:quango", "office:public_service", "office:trade_union", "office:trade_organisation", "shop:charity", "shop:funeral_directors"],
  "Agriculture": ["shop:agrarian", "office:agriculture", "office:forestry", "craft:agricultural_engines"],
  "Other services": ["office:funeral", "office:cooperative"],
  "Shops & retail": ["shop:*"],
};

/** Keywords (start of a word) for companies whose tag says little, such as "office: company". First match wins. */
const KEYWORDS = [
  ["IT & software", ["internet", "online", "digitaal", "digital", "telematica", "software", "ict", "it-dienst", "it dienst", "it-bedrijf", "it solutions", "it services", "webdesign",
    "webdevelop", "web develop", "website", "hosting", "saas", "cloud", "cyber", "automatisering", "internetbureau", "digital agency",
    "app-ontwikk", "app ontwikk", "data", "kunstmatige intelligentie", "artificial intelligence", "tech", "softwareindustrie",
    "informatietechnologie", "systeembeheer", "netwerk", "computer", "e-commerce", "ecommerce", "platform"]],
  ["Electronics & telecom", ["elektronica", "electronics", "telecom", "elektra", "besturingstechniek", "meettechniek", "domotica"]],
  ["Medicine & pharmacy", ["lab", "apothe", "pharma", "farma", "medisch", "medical", "biotech", "laborator", "life science",
    "medische hulpmiddel", "diagnost", "vaccin", "geneesmid", "medicijn", "optiek", "opticien", "audicien"]],
  ["Healthcare", ["zorg", "huisarts", "tandarts", "mondzorg", "fysiotherap", "kliniek", "clinic", "therap", "healthcare",
    "thuiszorg", "psycholo", "verloskund", "orthodont", "ziekenhuis", "osteopa", "podotherap", "logopedi", "ergotherap",
    "diëtist", "dietist", "gezondheid", "health", "revalidat", "praktijk", "verpleeg", "ggz"]],
  ["Sports & fitness", ["sport", "fitness", "gym", "yoga", "pilates", "golf", "tennis", "padel", "voetbal", "hockey", "zwem",
    "crossfit", "bootcamp", "boks", "kickboks", "martial", "judo", "karate", "taekwondo", "ski", "surf", "wielren", "fiets",
    "dansschool", "danscentrum", "personal train", "atletiek", "squash", "klim", "bouldering", "zeil", "watersport", "manege",
    "paard", "ruiter", "schaats", "bowling"]],
  ["Beauty & wellness", ["kapper", "kapsalon", "haarmode", "barber", "beauty", "schoonheid", "nagel", "nail", "salon",
    "massage", "wellness", "sauna", "spa", "pedicure", "manicure", "cosmetic", "huidverzorg", "tattoo", "visagie", "lash"]],
  ["Finance & insurance", ["bank", "verzeker", "insurance", "hypothe", "mortgage", "financ", "invest", "fintech", "crowdfund",
    "vermogensbeheer", "pensioen", "krediet", "lening", "crypto", "betaal", "payment", "fonds", "fund"]],
  ["Legal & accounting", ["advocat", "advocaat", "notaris", "accountan", "administratiekantoor", "administratie", "boekhoud",
    "belastingadvies", "fiscal", "juridisch", "legal", "law", "incasso", "deurwaarder", "mediat"]],
  ["Real estate", ["makelaar", "vastgoed", "real estate", "woningverhuur", "vastgoedbeheer", "property", "woningcorporatie",
    "projectontwikkel", "beleggingspand"]],
  ["Consulting, marketing & design", ["consult", "advies", "adviesbureau", "marketing", "reclame", "ontwerp", "design",
    "architect", "ingenieur", "engineering", "branding", "communicatie", "pr-bureau", "strategie", "management", "interim",
    "onderzoek", "research", "vertaal", "translation", "fotograf"]],
  ["Construction & trades", ["airco", "techniek", "montage", "onderhoud", "glas", "graniet", "natuursteen", "hijs", "heftechniek", "kraan", "steiger", "dak", "isolatie", "stucwerk", "tegel", "riool", "sanitair", "verwarming", "elektricien", "bouwbedrijf", "bouw", "aannem", "construction", "installat", "loodgiet", "dakdek", "schilder",
    "timmer", "renovat", "verbouw", "elektrotechn", "klimaattechn", "stukadoor", "tegelzet", "metsel", "grondwerk",
    "bestrating", "hovenier", "kozijn", "sloop", "infra", "aannemer", "bouwkund"]],
  ["Manufacturing & industry", ["marine", "machine", "spuiterij", "spuijterij", "coating", "graveer", "engineering", "precisie", "laser", "lasbedrijf", "constructie", "fabriek", "fabricage", "productie", "manufactur", "machinebouw", "metaal", "staal",
    "plaatwerk", "drukkerij", "brouwerij", "industri", "verpakking", "kunststof", "chemie", "chemical", "factory", "textiel",
    "levensmiddelenindustrie", "auto-industrie", "scheepsbouw", "maritiem"]],
  ["Transport & logistics", ["freight", "cargo", "trucking", "container", "bezorg", "delivery", "aviation", "transport", "logistie", "logistic", "koerier", "verhuis", "taxi", "expeditie", "shipping",
    "opslag", "warehous", "vervoer", "pakketdienst", "freight", "haven", "luchtvaart", "airline", "rederij", "spoor"]],
  ["Energy & environment", ["energie", "energy", "zonnepane", "solar", "windenergie", "laadpal", "warmtepomp", "afval",
    "recycl", "waterbedrijf", "duurzaam", "sustainab", "olie", "gas", "milieu"]],
  ["Education & childcare", ["school", "opleiding", "training", "cursus", "academy", "academie", "onderwijs", "rijschool",
    "bijles", "education", "university", "universiteit", "hogeschool", "taalschool", "coaching", "kinderopvang",
    "buitenschoolse", "peuter", "gastouder", "huiswerk"]],
  ["Staffing & business services", ["uitzendbureau", "uitzend", "recruit", "werving", "detacher", "schoonmaak", "cleaning",
    "beveilig", "security", "reisbureau", "travel", "facilit", "callcenter", "verhuur", "rental", "lease", "personeel",
    "payroll", "vacature", "jobs"]],
  ["Media, culture & leisure", ["uitgeve", "gokken", "casino", "toeris", "tourism", "media", "uitgever", "publish", "omroep", "broadcast", "museum", "theater", "theatre",
    "kunst", "muziek", "music", "film", "game", "event", "festival", "galerie", "gallery", "bioscoop", "radio", "televisie",
    "studio", "escape room", "recreatie", "pretpark", "attractie"]],
  ["Government & non-profit", ["gemeente", "overheid", "government", "provincie", "waterschap", "ministerie", "politie",
    "brandweer", "stichting", "vereniging", "foundation", "kerk", "church", "moskee", "goede doel", "charity"]],
  ["Restaurants & cafés", ["fastfood", "restaurant", "eetcaf", "café", "cafe", "bistro", "lunchroom", "catering", "pizzeria",
    "brasserie", "snackbar", "koffie", "coffee", "sushi"]],
  ["Hotels & holiday stays", ["hotel", "bed & breakfast", "b&b", "camping", "vakantiepark", "hostel", "vakantiehuis"]],
  ["Food & groceries", ["supermarkt", "bakker", "slager", "kaas", "visboer", "groente", "delicatess", "wijn", "food",
    "voeding", "levensmiddel"]],
  ["Animals & pets", ["dierenarts", "dierenkliniek", "dierenspeciaal", "hondentrim", "hond", "kat", "pet", "dieren"]],
  ["Cars & mobility", ["tankstation", "auto", "garage", "car", "fiets", "bike", "scooter", "motor", "lease", "autobedrijf", "bandencentrum"]],
  ["Fashion & accessories", ["mode", "fashion", "kleding", "schoen", "juwelier", "sieraden", "boutique", "boetiek"]],
  ["Home & garden", ["meubel", "interieur", "woonwinkel", "keuken", "tuincentrum", "bloem", "badkamer", "vloer", "gordijn"]],
  ["Shops & retail", ["trading", "handel", "groothandel", "wholesale", "import", "export", "shop", "store", "winkel"]],
  ["Agriculture", ["boerderij", "agrar", "landbouw", "kwekerij", "tuinbouw", "veehouderij", "melkvee", "akkerbouw",
    "visserij", "bosbouw", "farm", "loonbedrijf"]],
];

/** Last resort: the SBI section letter. */
const SECTION_SECTOR = {
  A: "Agriculture", B: "Energy & environment", C: "Manufacturing & industry", D: "Energy & environment",
  E: "Energy & environment", F: "Construction & trades", G: "Shops & retail", H: "Transport & logistics",
  I: "Restaurants & cafés", J: "IT & software", K: "Finance & insurance", L: "Real estate",
  M: "Consulting, marketing & design", N: "Staffing & business services", O: "Government & non-profit",
  P: "Education & childcare", Q: "Healthcare", R: "Media, culture & leisure", S: "Other services",
  U: "Government & non-profit",
};

const exact = new Map();
const wildcard = new Map();
for (const [sector, tags] of Object.entries(TAGS)) {
  for (const tag of tags) {
    const [key, value] = tag.split(":");
    if (value === "*") {
      if (!wildcard.has(key)) wildcard.set(key, sector);
    } else if (!exact.has(tag)) {
      exact.set(tag, sector);
    }
  }
}
const escape = (word) => word.replace(/[.*+?^${}()|[\]\\&]/g, "\\$&");
const KEYWORD_PATTERNS = KEYWORDS.map(([sector, words]) => [
  sector,
  new RegExp(`(^|[^a-zà-ÿ])(${words.map(escape).join("|")})`, "i"),
]);
// Dutch joins words ("Besturingstechniek", "Grapefreight"): a second pass matches longer stems inside a word.
const INNER_PATTERNS = KEYWORDS.map(([sector, words]) => [
  sector,
  new RegExp(`(${words.filter((word) => word.length >= 6 && !/\s/.test(word)).map(escape).join("|") || "(?!)"})`, "i"),
]);

/** Sector for one company row. */
function sectorFor(row) {
  const label = (row.industry_label ?? "").trim().toLowerCase();
  const match = label.match(/^([a-z_]+): (.+)$/);
  if (match) {
    const key = match[1];
    const value = match[2].split(",")[0].trim().replace(/ /g, "_");
    const bySource = exact.get(`${key}:${value}`);
    if (bySource) return bySource;
    // A tagged office without a specific value is decided by its text, below. Other keys fall back to their wildcard.
    if (key !== "office" && wildcard.has(key)) {
      // An unlisted shop or craft value often still names its trade ("sports_nutrition", "it_repair").
      if (key === "craft" || key === "shop") {
        for (const [sector, pattern] of KEYWORD_PATTERNS) if (pattern.test(value.replace(/_/g, " "))) return sector;
      }
      return wildcard.get(key);
    }
  }
  const sourceText = match ? "" : label;
  const text = [sourceText, row.name, row.site_description].filter(Boolean).join(" — ");
  for (const [sector, pattern] of KEYWORD_PATTERNS) if (pattern.test(text)) return sector;
  for (const [sector, pattern] of INNER_PATTERNS) if (pattern.test(text)) return sector;
  if (row.section_letter && SECTION_SECTOR[row.section_letter]) return SECTION_SECTOR[row.section_letter];
  return "Other services";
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
  const { rows } = await client.query(
    `select c.id, c.name, c.industry_label, c.site_description, c.sector, i.section_letter
     from companies c left join industries i on i.cbs_key = c.industry_key`,
  );
  const changed = { id: [], sector: [] };
  const tally = {};
  for (const row of rows) {
    const sector = sectorFor(row);
    tally[sector] = (tally[sector] ?? 0) + 1;
    if (sector !== row.sector) {
      changed.id.push(row.id);
      changed.sector.push(sector);
    }
  }
  for (let index = 0; index < changed.id.length; index += 5000) {
    await client.query(
      `update companies c set sector = u.sector
       from unnest($1::uuid[], $2::text[]) as u(id, sector)
       where c.id = u.id`,
      [changed.id.slice(index, index + 5000), changed.sector.slice(index, index + 5000)],
    );
  }
  const unknown = Object.keys(tally).filter((sector) => !SECTOR_NAMES.includes(sector));
  if (unknown.length) throw new Error(`Sectors missing from SECTOR_NAMES: ${unknown.join(", ")}`);
  console.log(`sectors set for ${rows.length} companies (${changed.id.length} changed)`);
  for (const name of SECTOR_NAMES) console.log(`  ${String(tally[name] ?? 0).padStart(7)}  ${name}`);
  const { rows: check } = await client.query("select count(*)::int as missing from companies where sector is null");
  await client.end();
  if (check[0].missing) throw new Error(`${check[0].missing} companies have no sector.`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
