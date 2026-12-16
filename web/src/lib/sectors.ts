// Themed sectors, in display order. Companies are sorted into them by scripts/sectors.mjs (keep both lists in step).
// No server imports: used by client components too.

export type SectorInfo = { name: string; hint: string; hue: number };

export const SECTORS: SectorInfo[] = [
  { name: "IT & software", hint: "Software, web, hosting, IT services", hue: 215 },
  { name: "Electronics & telecom", hint: "Electronics, phones, appliances", hue: 230 },
  { name: "Medicine & pharmacy", hint: "Pharmacies, opticians, labs, medical supplies", hue: 160 },
  { name: "Healthcare", hint: "Doctors, dentists, clinics, therapists", hue: 175 },
  { name: "Sports & fitness", hint: "Gyms, sports centres, sports shops", hue: 25 },
  { name: "Beauty & wellness", hint: "Hairdressers, beauty salons, saunas", hue: 330 },
  { name: "Restaurants & cafés", hint: "Restaurants, cafés, fast food, catering", hue: 12 },
  { name: "Bars & nightlife", hint: "Bars, pubs, clubs", hue: 285 },
  { name: "Hotels & holiday stays", hint: "Hotels, B&Bs, campsites, holiday homes", hue: 195 },
  { name: "Food & groceries", hint: "Supermarkets, bakers, butchers, delis", hue: 90 },
  { name: "Fashion & accessories", hint: "Clothes, shoes, jewellery", hue: 345 },
  { name: "Home & garden", hint: "Furniture, interiors, DIY, garden centres", hue: 120 },
  { name: "Cars & mobility", hint: "Car dealers, garages, bikes, fuel", hue: 205 },
  { name: "Shops & retail", hint: "Department stores, gifts, books, toys", hue: 40 },
  { name: "Animals & pets", hint: "Vets, pet shops, grooming", hue: 30 },
  { name: "Finance & insurance", hint: "Banks, insurers, financial advisers", hue: 250 },
  { name: "Legal & accounting", hint: "Lawyers, notaries, accountants", hue: 260 },
  { name: "Consulting, marketing & design", hint: "Consultants, agencies, architects, engineers", hue: 270 },
  { name: "Real estate", hint: "Estate agents, property management", hue: 50 },
  { name: "Construction & trades", hint: "Builders, installers, plumbers, painters", hue: 35 },
  { name: "Manufacturing & industry", hint: "Factories, workshops, breweries", hue: 0 },
  { name: "Transport & logistics", hint: "Haulage, couriers, movers, warehousing", hue: 220 },
  { name: "Energy & environment", hint: "Energy, water, waste, recycling", hue: 140 },
  { name: "Education & childcare", hint: "Schools, training, childcare, driving schools", hue: 55 },
  { name: "Staffing & business services", hint: "Recruitment, cleaning, security, travel", hue: 190 },
  { name: "Media, culture & leisure", hint: "Publishers, cinemas, studios, attractions", hue: 300 },
  { name: "Government & non-profit", hint: "Government, foundations, associations", hue: 210 },
  { name: "Agriculture", hint: "Farms, growers, forestry", hue: 100 },
  { name: "Other services", hint: "Companies without a clearer sector", hue: 0 },
];

export const SECTOR_NAMES = new Set(SECTORS.map((sector) => sector.name));
