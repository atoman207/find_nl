import type { Company, ContactFormStatus, ContactGroup, Reach } from "@/lib/types";

const numberFormat = new Intl.NumberFormat("nl-NL", { useGrouping: false });

export function formatCount(value: number | null | undefined) {
  if (value === null || value === undefined) return "–";
  return numberFormat.format(value);
}

export function pageLabel(url: string | null) {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./, "");
    const path = parsed.pathname === "/" ? "" : parsed.pathname.replace(/\/$/, "");
    // Keep "#contact" so a contact section on a one-page site reads as such.
    return `${host}${path}${/^#(contact|kontakt)/i.test(parsed.hash) ? parsed.hash : ""}`;
  } catch {
    return url;
  }
}

export function hostname(url: string | null) {
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** LinkedIn and YouTube only: X, Facebook and Instagram are not collected. */
export function socialLinks(company: Pick<Company, "social_linkedin" | "social_youtube">) {
  return [
    ["LinkedIn", company.social_linkedin],
    ["YouTube", company.social_youtube],
  ].filter((entry): entry is [string, string] => Boolean(entry[1]));
}

const CATEGORY_NAMES: Record<string, string> = {
  It: "IT",
  Doityourself: "DIY store",
  Ngo: "NGO",
  Hifi: "Hi-fi",
  Tv: "TV",
};

/** Display name for a category ("It" -> "IT", "Doityourself" -> "DIY store"). */
export function categoryName(category: string) {
  return CATEGORY_NAMES[category] ?? category.replace(/_/g, " ");
}

export const REACH_OPTIONS: { value: Reach; label: string }[] = [
  { value: "", label: "All companies" },
  { value: "form", label: "Can be messaged automatically" },
  { value: "contact", label: "Has a contact page" },
  { value: "new", label: "Contact page, not contacted yet" },
  { value: "careers", label: "Has a careers page" },
  { value: "checked", label: "Website checked" },
];

export const CONTACT_FORM_LABEL: Record<ContactFormStatus, string> = {
  form: "Automatic form",
  captcha: "Form with CAPTCHA",
  none: "No form on page",
  no_page: "No contact page",
  unreachable: "Site unreachable",
};

/** Groups of companies with a contact page, in the order they are offered. */
export const CONTACT_GROUPS: ContactGroup[] = ["form", "captcha", "none", "no_page", "unreachable", "unchecked"];

export const CONTACT_GROUP_LABEL: Record<ContactGroup, string> = { ...CONTACT_FORM_LABEL, unchecked: "Not checked yet" };

/** The contact form groups in a URL value such as "form,captcha", valid ones only and in the usual order. */
export function parseContactGroups(value: string): ContactGroup[] {
  const wanted = new Set(value.split(","));
  return CONTACT_GROUPS.filter((group) => wanted.has(group));
}

/** Tone for the contact form badge: ok (sent automatically), warn (needs a manual step), idle. */
export const CONTACT_FORM_TONE: Record<ContactFormStatus, "ok" | "warn" | "idle"> = {
  form: "ok",
  captcha: "warn",
  none: "idle",
  no_page: "idle",
  unreachable: "idle",
};

/** Companies per page in the directory unless the user picks another size. */
export const DEFAULT_PAGE_SIZE = 24;
export const PAGE_SIZES = [12, 24, 48, 96, 200];

type QueryInput = URLSearchParams | Record<string, string | string[] | undefined>;

function readParam(input: QueryInput, key: string) {
  if (input instanceof URLSearchParams) return input.get(key) ?? "";
  const value = input[key];
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

export function parseCompanyQuery(
  input: QueryInput,
  defaults?: { pageSize?: number },
) {
  const sortValue = readParam(input, "sort");
  const sort = sortValue === "industry" || sortValue === "region" || sortValue === "city" ? sortValue : "name";
  const view = readParam(input, "view") === "list" ? "list" : "card";
  const page = Math.max(1, Number.parseInt(readParam(input, "page"), 10) || 1);
  const reachValue = readParam(input, "reach") || (readParam(input, "searched") === "1" ? "checked" : "");
  const reach = REACH_OPTIONS.some((option) => option.value === reachValue) ? (reachValue as Reach) : "";
  const requestedSize = Number.parseInt(readParam(input, "pageSize"), 10) || defaults?.pageSize || 24;
  const regionValue = readParam(input, "region");
  const industryValue = readParam(input, "industry");
  return {
    q: readParam(input, "q").trim().slice(0, 80),
    region: /^[A-Za-z0-9]+$/.test(regionValue) ? regionValue : "",
    industry: /^[A-Za-z0-9]+$/.test(industryValue) ? industryValue : "",
    category: readParam(input, "category").trim().slice(0, 80),
    sector: readParam(input, "sector").trim().slice(0, 60),
    unsent: readParam(input, "show") === "new",
    canSend: readParam(input, "send") === "1",
    hasContact: readParam(input, "contact") === "1",
    forms: parseContactGroups(readParam(input, "forms")),
    hasCareers: readParam(input, "careers") === "1",
    city: readParam(input, "city").trim().slice(0, 80),
    reach,
    sort: sort as "name" | "industry" | "region" | "city",
    view: view as "card" | "list",
    page,
    pageSize: Math.min(1000, Math.max(1, requestedSize)),
    all: readParam(input, "all") === "1",
  };
}

export function directoryHref(query: {
  q?: string;
  region?: string;
  industry?: string;
  category?: string;
  sector?: string;
  city?: string;
  reach?: Reach;
  unsent?: boolean;
  canSend?: boolean;
  hasContact?: boolean;
  forms?: ContactGroup[];
  hasCareers?: boolean;
  sort?: string;
  view?: string;
  page?: number;
  pageSize?: number;
}) {
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (query.region) params.set("region", query.region);
  if (query.industry) params.set("industry", query.industry);
  if (query.sector) params.set("sector", query.sector);
  if (query.category) params.set("category", query.category);
  if (query.city) params.set("city", query.city);
  if (query.reach) params.set("reach", query.reach);
  if (query.unsent) params.set("show", "new");
  if (query.canSend) params.set("send", "1");
  if (query.hasContact) params.set("contact", "1");
  if (query.forms?.length) params.set("forms", query.forms.join(","));
  if (query.hasCareers) params.set("careers", "1");
  if (query.sort && query.sort !== "name") params.set("sort", query.sort);
  if (query.view === "list") params.set("view", "list");
  if (query.pageSize && query.pageSize !== DEFAULT_PAGE_SIZE) params.set("pageSize", String(query.pageSize));
  if (query.page && query.page > 1) params.set("page", String(query.page));
  const value = params.toString();
  return value ? `/?${value}` : "/";
}
