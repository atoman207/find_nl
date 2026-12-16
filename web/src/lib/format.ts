import type { Company } from "@/lib/types";

const numberFormat = new Intl.NumberFormat("nl-NL");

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
    return `${host}${path}`;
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

export function socialLinks(company: Pick<
  Company,
  "social_linkedin" | "social_x" | "social_facebook" | "social_instagram" | "social_youtube"
>) {
  return [
    ["LinkedIn", company.social_linkedin],
    ["YouTube", company.social_youtube],
  ].filter((entry): entry is [string, string] => Boolean(entry[1]));
}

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
  const sort = sortValue === "industry" || sortValue === "region" ? sortValue : "name";
  const view = readParam(input, "view") === "list" ? "list" : "card";
  const page = Math.max(1, Number.parseInt(readParam(input, "page"), 10) || 1);
  const branch = Math.max(1, Number.parseInt(readParam(input, "branch"), 10) || 1);
  const searched = readParam(input, "searched") === "1";
  const requestedSize = Number.parseInt(readParam(input, "pageSize"), 10) || defaults?.pageSize || 24;
  const regionValue = readParam(input, "region");
  const industryValue = readParam(input, "industry");
  return {
    q: readParam(input, "q").trim().slice(0, 80),
    region: /^[A-Za-z0-9]+$/.test(regionValue) ? regionValue : "",
    industry: /^[A-Za-z0-9]+$/.test(industryValue) ? industryValue : "",
    sort: sort as "name" | "industry" | "region",
    view: view as "card" | "list",
    branch,
    searched,
    page,
    pageSize: Math.min(1000, Math.max(1, requestedSize)),
    all: readParam(input, "all") === "1",
  };
}

export function directoryHref(query: {
  q?: string;
  region?: string;
  industry?: string;
  sort?: string;
  view?: string;
  branch?: number;
  searched?: boolean;
  page?: number;
  pageSize?: number;
}) {
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (query.region) params.set("region", query.region);
  if (query.industry) params.set("industry", query.industry);
  if (query.sort && query.sort !== "name") params.set("sort", query.sort);
  if (query.view === "list") params.set("view", "list");
  if (query.searched) params.set("searched", "1");
  if (query.branch && query.branch > 1) params.set("branch", String(query.branch));
  if (query.pageSize && query.pageSize !== DEFAULT_PAGE_SIZE) params.set("pageSize", String(query.pageSize));
  if (query.page && query.page > 1) params.set("page", String(query.page));
  const value = params.toString();
  return value ? `/?${value}` : "/";
}
