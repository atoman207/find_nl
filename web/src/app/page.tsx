import Link from "next/link";
import { CompanyCard, toOutboxCompany } from "@/components/company-card";
import { CompanyList } from "@/components/company-list";
import { OutboxProvider, SelectionBar } from "@/components/outbox";
import { PageSizeSelect } from "@/components/page-size-select";
import { trackActivity } from "@/lib/activity";
import { UNMATCHED, getDirectoryCatalog, getProfileCounts, getSearchCoverage, listCategories, listCities, listCompanies } from "@/lib/data";
import { DEFAULT_PAGE_SIZE, PAGE_SIZES, REACH_OPTIONS, directoryHref, formatCount, parseCompanyQuery } from "@/lib/format";
import { getSendSummaries, getSenderProfile } from "@/lib/messages";
import type { CompanyQuery } from "@/lib/types";
import { requireUser } from "@/lib/users";

function companyLabel(count: number) {
  return `${formatCount(count)} ${count === 1 ? "company" : "companies"}`;
}

function Chip({ href, selected, title, detail }: { href: string; selected: boolean; title: string; detail: string }) {
  return (
    <Link href={href} aria-current={selected ? "true" : undefined} className="chip text-left">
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
  const user = await requireUser();
  const query = parseCompanyQuery(await searchParams, { pageSize: DEFAULT_PAGE_SIZE });

  const loaded = await Promise.all([
    getDirectoryCatalog(),
    listCompanies(query),
    getSearchCoverage(),
    getProfileCounts({ q: query.q, category: query.category, city: query.city, reach: query.reach }),
    listCategories(query),
    listCities(query),
    getSenderProfile(user.id),
  ])
    .then(async (results) => ({
      results,
      summaries: await getSendSummaries(results[1].companies.map((company) => company.external_id)),
    }))
    .catch((error: unknown) => (error instanceof Error ? error : new Error("The database could not be read.")));
  if (loaded instanceof Error) {
    return (
      <main className="page-shell">
        <p className="panel px-4 py-3 text-sm leading-6">{loaded.message}</p>
      </main>
    );
  }
  {
    const {
      results: [catalog, listing, coverage, counts, categories, cities, template],
      summaries,
    } = loaded;

    const { sections, regions } = catalog;
    const provinces = regions.filter((row) => row.level === "province");
    const landsdelen = regions.filter((row) => row.level === "landsdeel");
    const pageCount = Math.max(1, Math.ceil(listing.total / listing.pageSize));
    const start = listing.total === 0 ? 0 : (listing.page - 1) * listing.pageSize + 1;
    const end = Math.min(listing.total, listing.page * listing.pageSize);
    const selectedRegion =
      query.region === UNMATCHED ? { name: "region unknown" } : regions.find((row) => row.cbs_key === query.region);
    const selectedIndustry =
      query.industry === UNMATCHED ? { title: "Industry not matched" } : sections.find((row) => row.cbs_key === query.industry);
    const selectedReach = REACH_OPTIONS.find((option) => option.value === query.reach && option.value);
    // Chip counts use the same filters as the listing: selecting a chip shows exactly that many companies.
    const inIndustry = (region: string) => counts.count(region, query.industry);
    const inRegion = (industry: string) => counts.count(query.region, industry);
    const filterSummary = [
      selectedRegion?.name,
      selectedIndustry?.title,
      query.category || null,
      query.city || null,
      selectedReach?.label,
      query.q ? `“${query.q}”` : null,
    ].filter(Boolean) as string[];
    trackActivity(
      user,
      "Viewed the directory",
      [query.view === "list" ? "List" : "Cards", ...filterSummary, query.page > 1 ? `page ${query.page}` : null]
        .filter(Boolean)
        .join(" · "),
    );
    const kept = {
      q: query.q,
      region: query.region,
      industry: query.industry,
      category: query.category,
      city: query.city,
      reach: query.reach,
      sort: query.sort,
      view: query.view,
      pageSize: query.pageSize,
    };
    const allParams = new URLSearchParams({ all: "1" });
    for (const key of ["q", "region", "industry", "category", "city", "reach"] as const) {
      if (query[key]) allParams.set(key, query[key]);
    }
    const sizeOptions = [...new Set([...PAGE_SIZES, query.pageSize])]
      .sort((a, b) => a - b)
      .map((size) => ({ size, href: directoryHref({ ...kept, pageSize: size, page: undefined }) }));
    const hasFilters = filterSummary.length > 0;
    const categoryOptions =
      query.category && !categories.some((row) => row.category === query.category)
        ? [{ category: query.category, total: listing.total }, ...categories]
        : categories;

    return (
      <main className="page-shell">
        <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {[
            ["Companies", formatCount(coverage.total), "In the Netherlands, stored"],
            ["With a website", formatCount(coverage.websites), `${formatCount(coverage.checked)} checked so far`],
            ["Contact pages", formatCount(coverage.contacts), `${percent(coverage.contacts, coverage.checked)} of checked sites`],
            ["Automatic forms", formatCount(coverage.forms), `${formatCount(coverage.captcha)} more behind a CAPTCHA`],
            ["Careers pages", formatCount(coverage.careers), `${percent(coverage.careers, coverage.checked)} of checked sites`],
          ].map(([label, value, note]) => (
            <article key={label} className="stat">
              <p className="text-xs uppercase tracking-wide text-muted">{label}</p>
              <p className="mt-1 text-2xl font-semibold tracking-tight">{value}</p>
              <p className="text-sm text-muted">{note}</p>
            </article>
          ))}
        </section>

        <SearchPanel
          query={query}
          categories={categoryOptions}
          cities={cities.map((row) => row.city)}
          clearHref={hasFilters ? directoryHref({ sort: query.sort, view: query.view, pageSize: query.pageSize }) : null}
        />

        <section className="flex flex-col gap-3">
          <div>
            <h2 className="text-xl font-semibold">Region</h2>
            <p className="text-sm text-muted">Province, then landsdeel. Numbers follow the other filters.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Chip
              href={directoryHref({ ...kept, region: "", page: undefined })}
              selected={!query.region || query.region === "NL01"}
              title="All of the Netherlands"
              detail={companyLabel(inIndustry(""))}
            />
            {provinces.map((region) => (
              <Chip
                key={region.cbs_key}
                href={directoryHref({ ...kept, region: region.cbs_key, city: "", page: undefined })}
                selected={query.region === region.cbs_key}
                title={region.name}
                detail={companyLabel(inIndustry(region.cbs_key))}
              />
            ))}
            {inIndustry(UNMATCHED) > 0 || query.region === UNMATCHED ? (
              <Chip
                href={directoryHref({ ...kept, region: UNMATCHED, city: "", page: undefined })}
                selected={query.region === UNMATCHED}
                title="Region unknown"
                detail={companyLabel(inIndustry(UNMATCHED))}
              />
            ) : null}
          </div>
          <div className="flex flex-wrap gap-2">
            {landsdelen.map((region) => (
              <Chip
                key={region.cbs_key}
                href={directoryHref({ ...kept, region: region.cbs_key, city: "", page: undefined })}
                selected={query.region === region.cbs_key}
                title={region.name}
                detail={`Landsdeel · ${companyLabel(inIndustry(region.cbs_key))}`}
              />
            ))}
          </div>
        </section>

        <section className="flex flex-col gap-3">
          <div>
            <h2 className="text-xl font-semibold">Industry</h2>
            <p className="text-sm text-muted">SBI sections. Pick a category in the search above for a finer split.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Chip
              href={directoryHref({ ...kept, industry: "", page: undefined })}
              selected={!query.industry}
              title="All industries"
              detail={companyLabel(inRegion(""))}
            />
            {sections.map((industry) => (
              <Chip
                key={industry.cbs_key}
                href={directoryHref({ ...kept, industry: industry.cbs_key, category: "", page: undefined })}
                selected={query.industry === industry.cbs_key}
                title={industry.title}
                detail={companyLabel(inRegion(industry.cbs_key))}
              />
            ))}
            {inRegion(UNMATCHED) > 0 || query.industry === UNMATCHED ? (
              <Chip
                href={directoryHref({ ...kept, industry: UNMATCHED, category: "", page: undefined })}
                selected={query.industry === UNMATCHED}
                title="Industry not matched"
                detail={companyLabel(inRegion(UNMATCHED))}
              />
            ) : null}
          </div>
        </section>

        <OutboxProvider template={template}>
          <section className="flex flex-col gap-4">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
              <div>
                <h2 className="text-xl font-semibold">Companies</h2>
                <p className="text-sm text-muted">
                  {formatCount(start)}–{formatCount(end)} of {formatCount(listing.total)}
                  {filterSummary.length ? ` · ${filterSummary.join(" · ")}` : ""}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="view-toggle" role="group" aria-label="Company view">
                  <Link href={directoryHref({ ...kept, view: "card", page: query.page })} aria-current={query.view === "card" ? "true" : undefined}>
                    Cards
                  </Link>
                  <Link href={directoryHref({ ...kept, view: "list", page: query.page })} aria-current={query.view === "list" ? "true" : undefined}>
                    List
                  </Link>
                </div>
                <PageSizeSelect value={query.pageSize} options={sizeOptions} />
              </div>
            </div>

            <SelectionBar
              pageCompanies={listing.companies.map(toOutboxCompany)}
              total={listing.total}
              allHref={`/api/companies?${allParams}`}
            />

            {listing.companies.length > 0 ? (
              query.view === "list" ? (
                <CompanyList companies={listing.companies} summaries={summaries} />
              ) : (
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {listing.companies.map((company) => (
                    <CompanyCard key={company.id} company={company} summary={summaries.get(company.external_id)} />
                  ))}
                </div>
              )
            ) : (
              <p className="panel px-4 py-8 text-center text-muted">No companies match this search.</p>
            )}

            <nav className="flex items-center justify-between gap-3 text-sm">
              {listing.page > 1 ? (
                <Link href={directoryHref({ ...kept, page: listing.page - 1 })} className="pager text-sm">
                  Previous
                </Link>
              ) : (
                <span />
              )}
              <span className="text-muted">
                Page {formatCount(listing.page)} of {formatCount(pageCount)}
              </span>
              {listing.page < pageCount ? (
                <Link href={directoryHref({ ...kept, page: listing.page + 1 })} className="pager text-sm">
                  Next
                </Link>
              ) : (
                <span />
              )}
            </nav>
          </section>
        </OutboxProvider>
      </main>
    );
  }
}

function SearchPanel({
  query,
  categories,
  cities,
  clearHref,
}: {
  query: CompanyQuery;
  categories: { category: string; total: number }[];
  cities: string[];
  clearHref: string | null;
}) {
  return (
    <form action="/" method="get" className="panel flex flex-col gap-4 p-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">Search companies</h2>
          <p className="text-sm text-muted">
            Combine a keyword, city, category and whether the company can be messaged with the region and industry below.
          </p>
        </div>
        {clearHref ? (
          <Link href={clearHref} className="text-sm font-medium text-accent">
            Clear filters
          </Link>
        ) : null}
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-muted">Keyword</span>
          <input name="q" defaultValue={query.q} placeholder="Name or website text" className="field" />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-muted">City</span>
          <input name="city" defaultValue={query.city} placeholder="Any city" list="city-options" className="field" />
          <datalist id="city-options">
            {cities.map((city) => (
              <option key={city} value={city} />
            ))}
          </datalist>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-muted">Category</span>
          <select name="category" defaultValue={query.category} className="field">
            <option value="">Any category</option>
            {categories.map((row) => (
              <option key={row.category} value={row.category}>
                {row.category} ({formatCount(row.total)})
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-muted">Can be messaged</span>
          <select name="reach" defaultValue={query.reach} className="field">
            {REACH_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-muted">Sort by</span>
          <select name="sort" defaultValue={query.sort} className="field">
            <option value="name">Name</option>
            <option value="city">City</option>
            <option value="region">Region</option>
            <option value="industry">Industry</option>
          </select>
        </label>
      </div>
      {query.region ? <input type="hidden" name="region" value={query.region} /> : null}
      {query.industry ? <input type="hidden" name="industry" value={query.industry} /> : null}
      {query.view === "list" ? <input type="hidden" name="view" value="list" /> : null}
      {query.pageSize !== DEFAULT_PAGE_SIZE ? <input type="hidden" name="pageSize" value={query.pageSize} /> : null}
      <div>
        <button type="submit" className="btn">
          Search
        </button>
      </div>
    </form>
  );
}
