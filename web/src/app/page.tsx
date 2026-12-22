import Image from "next/image";
import Form from "next/form";
import Link from "next/link";
import { CompanyCard, toOutboxCompany } from "@/components/company-card";
import { CompanyList } from "@/components/company-list";
import { CompanyModalRoot } from "@/components/company-modal";
import { DirectoryListFilters } from "@/components/directory-list-filters";
import { OutboxProvider, SelectionBar } from "@/components/outbox";
import { PageSizeSelect } from "@/components/page-size-select";
import { trackActivity } from "@/lib/activity";
import { UNMATCHED, getDirectoryCatalog, getDirectoryFacets, listCompanies } from "@/lib/data";
import { CONTACT_GROUPS, CONTACT_GROUP_LABEL, DEFAULT_PAGE_SIZE, PAGE_SIZES, REACH_OPTIONS, categoryName, directoryHref, formatCount, parseCompanyQuery } from "@/lib/format";
import { getSenderProfile } from "@/lib/messages";
import { SECTORS } from "@/lib/sectors";
import type { CompanyQuery } from "@/lib/types";
import { currentUserId, requireUser } from "@/lib/users";
import regionCredits from "../../public/regions/credits.json";

const credits = regionCredits as Record<string, { subject: string; author: string; license: string; source: string }>;

function companyLabel(count: number) {
  return `${formatCount(count)} ${count === 1 ? "company" : "companies"}`;
}

function Chip({ href, selected, title, detail }: { href: string; selected: boolean; title: string; detail: string }) {
  return (
    <Link scroll={false} href={href} aria-current={selected ? "true" : undefined} className="chip text-left">
      <span className="block text-sm font-semibold">{title}</span>
      <span className="chip-detail block text-xs">{detail}</span>
    </Link>
  );
}

function percent(part: number, whole: number) {
  return whole > 0 ? `${Math.round((part / whole) * 100)}%` : "–";
}

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = parseCompanyQuery(await searchParams, { pageSize: DEFAULT_PAGE_SIZE });

  // Queries in parallel: names (cached), one page of companies, every count on the page in one statement (cached) and
  // the sender's message template. They start before the account is looked up (the signed session cookie already
  // names it), so the page costs one database round trip; requireUser() still decides whether it may be shown.
  const userId = await currentUserId();
  const directory = Promise.all([
    getDirectoryCatalog(),
    listCompanies(query, { withTotal: false }),
    getDirectoryFacets(query),
    userId ? getSenderProfile(userId) : null,
  ]);
  directory.catch(() => {}); // Handled below; this only keeps a failure during the account lookup from going unhandled.
  const user = await requireUser();
  const loaded = await directory
    .then(async ([catalog, listing, facets, template]) => [catalog, listing, facets, template ?? (await getSenderProfile(user.id))] as const)
    .catch((error: unknown) => (error instanceof Error ? error : new Error("The database could not be read.")));
  if (loaded instanceof Error) {
    return (
      <main className="page-shell">
        <p className="panel px-4 py-3 text-sm leading-6">{loaded.message}</p>
      </main>
    );
  }
  const [catalog, listing, facets, template] = loaded;

  const { sections, regions } = catalog;
  const provinces = regions.filter((row) => row.level === "province");
  const landsdelen = regions.filter((row) => row.level === "landsdeel");
  const total = facets.count(query.region, query.industry);
  const pageCount = Math.max(1, Math.ceil(total / listing.pageSize));
  const start = total === 0 ? 0 : (listing.page - 1) * listing.pageSize + 1;
  const end = Math.min(total, listing.page * listing.pageSize);
  const selectedRegion =
    query.region === UNMATCHED ? { name: "Region unknown" } : regions.find((row) => row.cbs_key === query.region);
  const selectedIndustry =
    query.industry === UNMATCHED ? { title: "Industry not matched" } : sections.find((row) => row.cbs_key === query.industry);
  const selectedReach = REACH_OPTIONS.find((option) => option.value === query.reach && option.value);
  // Counts follow the other filters: selecting a card or chip shows exactly the number printed on it.
  const inRegion = (region: string) => facets.count(region, query.industry);
  const inIndustry = (industry: string) => facets.count(query.region, industry);
  const contactOn = query.hasContact || query.reach === "contact" || query.reach === "new";
  const careersOn = query.hasCareers || query.reach === "careers";
  const sendOn = query.canSend || query.reach === "form";
  const filterSummary = [
    selectedRegion?.name,
    query.sector || null,
    query.category ? categoryName(query.category) : null,
    selectedIndustry?.title,
    query.city || null,
    selectedReach?.label,
    query.unsent ? "Not sent to yet" : null,
    sendOn && query.reach !== "form" ? "Can be sent to" : null,
    contactOn && query.reach !== "contact" && query.reach !== "new" ? "Has a contact page" : null,
    contactOn && query.forms.length ? query.forms.map((group) => CONTACT_GROUP_LABEL[group]).join(" or ") : null,
    careersOn && query.reach !== "careers" ? "Has job postings" : null,
    query.q ? `“${query.q}”` : null,
  ].filter(Boolean) as string[];
  trackActivity(
    user,
    "Viewed the directory",
    [query.view === "list" ? "List" : "Cards", ...filterSummary, query.page > 1 ? `page ${query.page}` : null].filter(Boolean).join(" · "),
  );
  const kept = {
    q: query.q,
    region: query.region,
    industry: query.industry,
    sector: query.sector,
    category: query.category,
    city: query.city,
    reach: query.reach,
    unsent: query.unsent,
    canSend: query.canSend,
    hasContact: query.hasContact,
    forms: query.forms,
    hasCareers: query.hasCareers,
    sort: query.sort,
    view: query.view,
    pageSize: query.pageSize,
  };
  const allParams = new URLSearchParams({ all: "1" });
  for (const key of ["q", "region", "industry", "sector", "category", "city", "reach"] as const) {
    if (query[key]) allParams.set(key, query[key]);
  }
  if (query.unsent) allParams.set("show", "new");
  if (query.canSend) allParams.set("send", "1");
  if (query.hasContact) allParams.set("contact", "1");
  if (contactOn && query.forms.length) allParams.set("forms", query.forms.join(","));
  if (query.hasCareers) allParams.set("careers", "1");
  const sizeOptions = [...new Set([...PAGE_SIZES, query.pageSize])]
    .sort((a, b) => a - b)
    .map((size) => ({ size, href: directoryHref({ ...kept, pageSize: size, page: undefined }) }));
  const categoryOptions =
    query.category && !facets.categories.some((row) => row.category === query.category)
      ? [{ category: query.category, total }, ...facets.categories]
      : facets.categories;
  const { coverage } = facets;

  return (
    <main className="page-shell">
      <section className="hero">
        <div className="hero-text">
          <p className="hero-kicker">Netherlands company directory</p>
          <h1 className="hero-title">{formatCount(coverage.total)} companies, by region and sector</h1>
          <div className="coverage-tabs" role="tablist" aria-label="Directory coverage">
            <Link scroll={false}
              href={directoryHref({ ...kept, reach: "", hasContact: false, hasCareers: false, unsent: false, canSend: false, page: undefined })}
              className="coverage-tab"
              role="tab"
              aria-current={!query.reach && !query.hasContact && !query.hasCareers && !query.unsent && !query.canSend ? "true" : undefined}
            >
              <span className="coverage-tab-label">Companies</span>
              <span className="coverage-tab-value">{formatCount(coverage.total)}</span>
              <span className="coverage-tab-note">All records in the directory</span>
            </Link>
            <Link scroll={false}
              href={directoryHref({ ...kept, reach: "checked", hasContact: false, hasCareers: false, page: undefined })}
              className="coverage-tab"
              role="tab"
              aria-current={query.reach === "checked" ? "true" : undefined}
            >
              <span className="coverage-tab-label">Websites</span>
              <span className="coverage-tab-value">{formatCount(coverage.websites)}</span>
              <span className="coverage-tab-note">{formatCount(coverage.checked)} sites checked</span>
            </Link>
            <Link scroll={false}
              href={directoryHref({ ...kept, reach: "", hasContact: true, hasCareers: false, page: undefined })}
              className="coverage-tab"
              role="tab"
              aria-current={query.hasContact || query.reach === "contact" ? "true" : undefined}
            >
              <span className="coverage-tab-label">Contact pages</span>
              <span className="coverage-tab-value">{formatCount(coverage.contacts)}</span>
              <span className="coverage-tab-note">{percent(coverage.contacts, coverage.checked)} of checked sites</span>
            </Link>
            <Link scroll={false}
              href={directoryHref({ ...kept, reach: "form", hasContact: false, hasCareers: false, page: undefined })}
              className="coverage-tab"
              role="tab"
              aria-current={query.reach === "form" ? "true" : undefined}
            >
              <span className="coverage-tab-label">Automatic forms</span>
              <span className="coverage-tab-value">{formatCount(coverage.forms)}</span>
              <span className="coverage-tab-note">{formatCount(coverage.captcha)} with CAPTCHA</span>
            </Link>
            <Link scroll={false}
              href={directoryHref({ ...kept, reach: "", hasContact: false, hasCareers: true, page: undefined })}
              className="coverage-tab"
              role="tab"
              aria-current={query.hasCareers || query.reach === "careers" ? "true" : undefined}
            >
              <span className="coverage-tab-label">Job postings</span>
              <span className="coverage-tab-value">{formatCount(coverage.careers)}</span>
              <span className="coverage-tab-note">Companies with a careers page</span>
            </Link>
          </div>
          <Form action="/" scroll={false} className="hero-search">
            <input name="q" defaultValue={query.q} placeholder="Search a company name or what it does" className="field" />
            <KeptFields query={query} omit={["q"]} />
            <button type="submit" className="btn">
              Search
            </button>
          </Form>
        </div>
        <div className="hero-mosaic" aria-hidden="true">
          {["PV27", "PV28", "PV23", "PV26"].map((key, index) => (
            <Image key={key} src={`/regions/${key}.webp`} alt="" width={280} height={180} priority={index < 2} sizes="180px" />
          ))}
        </div>
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="regions-title">
        <div className="section-head">
          <h2 id="regions-title" className="section-title">
            Region
          </h2>
          <p className="text-sm text-muted">Pick a province. Numbers follow the other filters.</p>
        </div>
        <div className="region-grid">
          <Link scroll={false}
            href={directoryHref({ ...kept, region: "", city: "", page: undefined })}
            aria-current={!query.region || query.region === "NL01" ? "true" : undefined}
            className="region-card region-card-all"
          >
            <span className="region-card-text">
              <span className="region-card-name">All of the Netherlands</span>
              <span className="region-card-count">{companyLabel(inRegion(""))}</span>
            </span>
          </Link>
          {provinces.map((region) => {
            const credit = credits[region.cbs_key];
            return (
              <Link scroll={false}
                key={region.cbs_key}
                href={directoryHref({ ...kept, region: region.cbs_key, city: "", page: undefined })}
                aria-current={query.region === region.cbs_key ? "true" : undefined}
                className="region-card"
                title={credit ? `${region.name} — photo: ${credit.subject}, ${credit.author} (${credit.license})` : region.name}
              >
                <Image src={`/regions/${region.cbs_key}.webp`} alt="" fill sizes="(min-width: 1280px) 16vw, (min-width: 768px) 25vw, 50vw" />
                <span className="region-card-text">
                  <span className="region-card-name">{region.name}</span>
                  <span className="region-card-count">{companyLabel(inRegion(region.cbs_key))}</span>
                </span>
              </Link>
            );
          })}
        </div>
        <div className="flex flex-wrap gap-2">
          {landsdelen.map((region) => (
            <Chip
              key={region.cbs_key}
              href={directoryHref({ ...kept, region: region.cbs_key, city: "", page: undefined })}
              selected={query.region === region.cbs_key}
              title={region.name}
              detail={companyLabel(inRegion(region.cbs_key))}
            />
          ))}
          {inRegion(UNMATCHED) > 0 || query.region === UNMATCHED ? (
            <Chip
              href={directoryHref({ ...kept, region: UNMATCHED, city: "", page: undefined })}
              selected={query.region === UNMATCHED}
              title="Region unknown"
              detail={companyLabel(inRegion(UNMATCHED))}
            />
          ) : null}
        </div>
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="sectors-title">
        <div className="section-head">
          <h2 id="sectors-title" className="section-title">
            Sector
          </h2>
          <p className="text-sm text-muted">Pick a sector, then narrow it to a category.</p>
        </div>
        <div className="sector-grid">
          <Link scroll={false}
            href={directoryHref({ ...kept, sector: "", category: "", page: undefined })}
            aria-current={!query.sector ? "true" : undefined}
            className="sector-card"
            style={{ ["--hue" as string]: "160" }}
          >
            <span className="sector-dot" aria-hidden="true" />
            <span className="sector-name">All sectors</span>
            <span className="sector-count">{formatCount([...facets.sectors.values()].reduce((sum, value) => sum + value, 0))}</span>
          </Link>
          {SECTORS.map((sector) => {
            const count = facets.sectors.get(sector.name) ?? 0;
            const selected = query.sector === sector.name;
            if (!count && !selected) return null;
            return (
              <Link scroll={false}
                key={sector.name}
                href={directoryHref({ ...kept, sector: selected ? "" : sector.name, category: "", page: undefined })}
                aria-current={selected ? "true" : undefined}
                className="sector-card"
                title={sector.hint}
                style={{ ["--hue" as string]: String(sector.hue) }}
              >
                <span className="sector-dot" aria-hidden="true" />
                <span className="sector-name">{sector.name}</span>
                <span className="sector-count">{formatCount(count)}</span>
              </Link>
            );
          })}
        </div>
        {query.sector ? (
          <div className="flex flex-col gap-2">
            <p className="text-sm font-semibold">Categories in {query.sector}</p>
            <div className="flex flex-wrap gap-2">
              <Chip
                href={directoryHref({ ...kept, category: "", page: undefined })}
                selected={!query.category}
                title={`All of ${query.sector}`}
                detail={companyLabel(facets.sectors.get(query.sector) ?? 0)}
              />
              {categoryOptions.slice(0, 40).map((row) => (
                <Chip
                  key={row.category}
                  href={directoryHref({ ...kept, category: query.category === row.category ? "" : row.category, page: undefined })}
                  selected={query.category === row.category}
                  title={categoryName(row.category)}
                  detail={companyLabel(row.total)}
                />
              ))}
            </div>
          </div>
        ) : null}
      </section>

      <FilterBar
        query={query}
        categories={categoryOptions}
        cities={facets.cities.map((row) => row.city)}
        industries={[
          { key: "", label: `All industries (${formatCount(inIndustry(""))})` },
          ...sections.map((row) => ({ key: row.cbs_key, label: `${row.title} (${formatCount(inIndustry(row.cbs_key))})` })),
          { key: UNMATCHED, label: `Industry not matched (${formatCount(inIndustry(UNMATCHED))})` },
        ]}
        clearHref={filterSummary.length ? directoryHref({ sort: query.sort, view: query.view, pageSize: query.pageSize }) : null}
      />

      <OutboxProvider template={template}>
        <section className="flex flex-col gap-4" aria-labelledby="companies-title">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <h2 id="companies-title" className="section-title">
                Companies
              </h2>
              <p className="text-sm text-muted">
                {formatCount(start)}–{formatCount(end)} of {formatCount(total)}
                {filterSummary.length ? ` · ${filterSummary.join(" · ")}` : ""}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="view-toggle" role="group" aria-label="Company view">
                <Link scroll={false} href={directoryHref({ ...kept, view: "card", page: query.page })} aria-current={query.view === "card" ? "true" : undefined}>
                  Cards
                </Link>
                <Link scroll={false} href={directoryHref({ ...kept, view: "list", page: query.page })} aria-current={query.view === "list" ? "true" : undefined}>
                  List
                </Link>
              </div>
              <PageSizeSelect value={query.pageSize} options={sizeOptions} />
            </div>
          </div>
          {facets.contacted > 0 && !query.unsent ? (
            <p className="text-sm text-muted">
              {formatCount(facets.contacted)} of these companies {facets.contacted === 1 ? "has" : "have"} already been messaged,
              directly or through a website they share with another company; the sender is shown on each. A website is never
              messaged twice.
            </p>
          ) : null}

          <DirectoryListFilters
            base={kept}
            groups={
              contactOn
                ? CONTACT_GROUPS.map((group) => ({ group, total: facets.formGroups.get(group) ?? 0 })).filter(
                    (row) => row.total > 0 || query.forms.includes(row.group),
                  )
                : []
            }
          />

          <SelectionBar pageCompanies={listing.companies.map(toOutboxCompany)} total={total} allHref={`/api/companies?${allParams}`} />

          {listing.companies.length > 0 ? (
            query.view === "list" ? (
              <CompanyList companies={listing.companies} summaries={listing.summaries} />
            ) : (
              <div className="card-grid">
                {listing.companies.map((company) => (
                  <CompanyCard key={company.id} company={company} summary={listing.summaries.get(company.external_id)} />
                ))}
              </div>
            )
          ) : (
            <p className="panel px-4 py-8 text-center text-muted">No companies match this search.</p>
          )}

          <nav className="flex items-center justify-between gap-3 text-sm">
            {listing.page > 1 ? (
              <Link href={`${directoryHref({ ...kept, page: listing.page - 1 })}#companies-title`} className="pager text-sm">
                Previous
              </Link>
            ) : (
              <span />
            )}
            <span className="text-muted">
              Page {formatCount(listing.page)} of {formatCount(pageCount)}
            </span>
            {listing.page < pageCount ? (
              <Link href={`${directoryHref({ ...kept, page: listing.page + 1 })}#companies-title`} className="pager text-sm">
                Next
              </Link>
            ) : (
              <span />
            )}
          </nav>
        </section>
        <CompanyModalRoot />
      </OutboxProvider>

      <p className="text-xs text-muted">
        Region photos from Wikimedia Commons (hover a card for its author and licence). Company data from OpenStreetMap
        contributors (ODbL) and Wikidata.
      </p>
    </main>
  );
}

type KeptKey =
  | "q"
  | "region"
  | "industry"
  | "sector"
  | "category"
  | "city"
  | "reach"
  | "sort"
  | "view"
  | "pageSize"
  | "show"
  | "send"
  | "contact"
  | "forms"
  | "careers";

/** Hidden fields that carry the current filters through a GET form, except those the form itself sets. */
function KeptFields({ query, omit }: { query: CompanyQuery; omit: KeptKey[] }) {
  const values: [KeptKey, string][] = [
    ["q", query.q],
    ["region", query.region],
    ["industry", query.industry],
    ["sector", query.sector],
    ["category", query.category],
    ["city", query.city],
    ["reach", query.reach],
    ["sort", query.sort === "name" ? "" : query.sort],
    ["view", query.view === "list" ? "list" : ""],
    ["pageSize", query.pageSize === DEFAULT_PAGE_SIZE ? "" : String(query.pageSize)],
    ["show", query.unsent ? "new" : ""],
    ["send", query.canSend ? "1" : ""],
    ["contact", query.hasContact ? "1" : ""],
    ["forms", query.forms.join(",")],
    ["careers", query.hasCareers ? "1" : ""],
  ];
  return (
    <>
      {values
        .filter(([key, value]) => value && !omit.includes(key))
        .map(([key, value]) => (
          <input key={key} type="hidden" name={key} value={value} />
        ))}
    </>
  );
}

function FilterBar({
  query,
  categories,
  cities,
  industries,
  clearHref,
}: {
  query: CompanyQuery;
  categories: { category: string; total: number }[];
  cities: string[];
  industries: { key: string; label: string }[];
  clearHref: string | null;
}) {
  return (
    <Form action="/" scroll={false} className="panel filter-bar">
      <div className="filter-grid">
        <label className="filter-field">
          <span>City</span>
          <input name="city" defaultValue={query.city} placeholder="Any city" list="city-options" className="field" />
          <datalist id="city-options">
            {cities.map((city) => (
              <option key={city} value={city} />
            ))}
          </datalist>
        </label>
        <label className="filter-field">
          <span>Category{query.sector ? ` in ${query.sector}` : ""}</span>
          <select name="category" defaultValue={query.category} className="field">
            <option value="">Any category</option>
            {categories.map((row) => (
              <option key={row.category} value={row.category}>
                {categoryName(row.category)} ({formatCount(row.total)})
              </option>
            ))}
          </select>
        </label>
        <label className="filter-field">
          <span>Industry (SBI)</span>
          <select name="industry" defaultValue={query.industry} className="field">
            {industries.map((row) => (
              <option key={row.key || "all"} value={row.key}>
                {row.label}
              </option>
            ))}
          </select>
        </label>
        <label className="filter-field">
          <span>Can be messaged</span>
          <select name="reach" defaultValue={query.reach} className="field">
            {REACH_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label className="filter-field">
          <span>Sort by</span>
          <select name="sort" defaultValue={query.sort} className="field">
            <option value="name">Name</option>
            <option value="city">City</option>
            <option value="region">Region</option>
            <option value="industry">Industry</option>
          </select>
        </label>
      </div>
      <KeptFields query={query} omit={["city", "category", "industry", "reach", "sort"]} />
      <div className="flex items-center gap-3">
        <button type="submit" className="btn">
          Apply filters
        </button>
        {clearHref ? (
          <Link scroll={false} href={clearHref} className="text-sm font-medium text-accent">
            Clear all filters
          </Link>
        ) : null}
      </div>
    </Form>
  );
}
