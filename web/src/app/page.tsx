import Link from "next/link";
import { CompanyCard } from "@/components/company-card";
import { CompanyList } from "@/components/company-list";
import { trackActivity } from "@/lib/activity";
import { getDirectoryCatalog, getSearchCoverage, listBranches, listCompanies } from "@/lib/data";
import { directoryHref, formatCount, parseCompanyQuery } from "@/lib/format";
import type { CompanyQuery } from "@/lib/types";

function profileLabel(count: number) {
  return `${formatCount(count)} ${count === 1 ? "profile" : "profiles"}`;
}

function Chip({
  href,
  selected,
  title,
  detail,
}: {
  href: string;
  selected: boolean;
  title: string;
  detail: string;
}) {
  return (
    <Link href={href} aria-current={selected ? "true" : undefined} className="chip text-left">
      <span className="block text-sm font-semibold">{title}</span>
      <span className="chip-detail block text-xs">{detail}</span>
    </Link>
  );
}

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = parseCompanyQuery(await searchParams, { pageSize: 24 });

  try {
    const catalog = await getDirectoryCatalog();
    const branchPages = Math.max(1, Math.ceil(catalog.branchCount / 40));
    const branchPage = Math.min(query.branch, branchPages);
    const [listing, branches, coverage] = await Promise.all([
      listCompanies(query),
      listBranches(branchPage, 40),
      getSearchCoverage(),
    ]);

    const { sections, regions, totalBusinesses } = catalog;
    const netherlands = regions.find((row) => row.cbs_key === "NL01");
    const provinces = regions.filter((row) => row.level === "province");
    const landsdelen = regions.filter((row) => row.level === "landsdeel");
    const regionalCounts = new Map(
      catalog.regionIndustries
        .filter((row) => row.region_key === query.region)
        .map((row) => [row.industry_key, row.establishment_count]),
    );
    const pageCount = Math.max(1, Math.ceil(listing.total / listing.pageSize));
    const start = listing.total === 0 ? 0 : (listing.page - 1) * listing.pageSize + 1;
    const end = Math.min(listing.total, listing.page * listing.pageSize);
    const selectedRegion = regions.find((row) => row.cbs_key === query.region);
    const selectedIndustry = sections.find((row) => row.cbs_key === query.industry);
    trackActivity(
      "Viewed the directory",
      [
        query.view === "list" ? "List" : "Cards",
        query.q ? `“${query.q}”` : null,
        selectedRegion?.name,
        selectedIndustry?.title,
        query.page > 1 ? `page ${query.page}` : null,
      ]
        .filter(Boolean)
        .join(" · "),
    );
    const kept = {
      q: query.q,
      region: query.region,
      industry: query.industry,
      sort: query.sort,
      view: query.view,
      branch: branchPage,
      searched: query.searched,
    };

    return (
      <main className="page-shell">
        <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            ["Businesses", formatCount(totalBusinesses?.company_count ?? null), totalBusinesses?.period_label],
            ["Establishments", formatCount(netherlands?.establishment_count ?? null), netherlands?.period_label],
            ["Profiles", formatCount(catalog.profileTotal), undefined],
            ["Categories", `${provinces.length} provinces`, `${sections.length} industries`],
          ].map(([label, value, note]) => (
            <article key={label} className="stat">
              <p className="text-xs uppercase tracking-wide text-muted">{label}</p>
              <p className="mt-1 text-2xl font-semibold tracking-tight">{value}</p>
              {note ? <p className="text-sm text-muted">{note}</p> : null}
            </article>
          ))}
        </section>

        <section className="panel flex flex-col gap-3 p-5">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-xl font-semibold">Companies searched</h2>
              <p className="text-sm text-muted">
                {formatCount(coverage.searched)} of {formatCount(coverage.total)} websites checked for a contact page and a recruitment page.
              </p>
            </div>
            {query.searched ? (
              <Link href={directoryHref({ view: "list" })} className="text-sm font-medium text-accent">
                All companies
              </Link>
            ) : (
              <Link href={directoryHref({ searched: true, view: "list" })} className="text-sm font-medium text-accent">
                Show searched companies
              </Link>
            )}
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            {[
              ["Searched", coverage.searched],
              ["Contact pages", coverage.contacts],
              ["Recruitment pages", coverage.recruitment],
            ].map(([label, value]) => (
              <div key={label} className="rounded-xl bg-accent-soft px-4 py-3">
                <p className="text-xs uppercase tracking-wide text-muted">{label}</p>
                <p className="mt-1 text-2xl font-semibold tracking-tight">{formatCount(Number(value))}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="flex flex-col gap-4">
          <div className="flex items-end justify-between gap-3">
            <h2 className="text-xl font-semibold">Region</h2>
            {query.region || query.industry || query.q ? (
              <Link href={directoryHref({ sort: query.sort, view: query.view })} className="text-sm font-medium text-accent">
                Clear filters
              </Link>
            ) : null}
          </div>
          <div className="flex flex-wrap gap-2">
            <Chip
              href={directoryHref({ ...kept, region: "", page: undefined })}
              selected={!query.region}
              title="All regions"
              detail={`${formatCount(netherlands?.establishment_count ?? null)} establishments`}
            />
            {provinces.map((region) => (
              <Chip
                key={region.cbs_key}
                href={directoryHref({ ...kept, region: region.cbs_key, page: undefined })}
                selected={query.region === region.cbs_key}
                title={region.name}
                detail={`${formatCount(region.establishment_count)} · ${profileLabel(catalog.regionProfiles.get(region.cbs_key) ?? 0)}`}
              />
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            {landsdelen.map((region) => (
              <Chip
                key={region.cbs_key}
                href={directoryHref({ ...kept, region: region.cbs_key, page: undefined })}
                selected={query.region === region.cbs_key}
                title={region.name}
                detail={`Landsdeel · ${formatCount(region.establishment_count)}`}
              />
            ))}
          </div>
        </section>

        <section className="flex flex-col gap-3">
          <h2 className="text-xl font-semibold">Industry</h2>
          <div className="flex flex-wrap gap-2">
            <Chip
              href={directoryHref({ ...kept, industry: "", page: undefined })}
              selected={!query.industry}
              title="All industries"
              detail={`${formatCount(totalBusinesses?.company_count ?? null)} businesses`}
            />
            {sections.map((industry) => {
              const regional = query.region ? regionalCounts.get(industry.cbs_key) : null;
              const profileCount = query.region
                ? (catalog.pairs.get(`${query.region}|${industry.cbs_key}`) ?? 0)
                : (catalog.industryProfiles.get(industry.cbs_key) ?? 0);
              const countLabel = query.region
                ? `${formatCount(regional ?? null)} in ${selectedRegion?.name ?? "region"}`
                : `${formatCount(industry.company_count)} businesses`;
              return (
                <Chip
                  key={industry.cbs_key}
                  href={directoryHref({ ...kept, industry: industry.cbs_key, page: undefined })}
                  selected={query.industry === industry.cbs_key}
                  title={industry.title}
                  detail={`${countLabel} · ${profileLabel(profileCount)}`}
                />
              );
            })}
          </div>
        </section>

        <section className="flex flex-col gap-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <h2 className="text-xl font-semibold">{query.searched ? "Searched companies" : "Profiles"}</h2>
              <p className="text-sm text-muted">
                {formatCount(start)}–{formatCount(end)} of {formatCount(listing.total)}
                {query.searched ? " checked" : ""}
                {selectedRegion ? ` in ${selectedRegion.name}` : ""}
                {selectedIndustry ? ` · ${selectedIndustry.title}` : ""}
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
              <SearchForm query={query} branchPage={branchPage} />
            </div>
          </div>

          {listing.companies.length > 0 ? (
            query.view === "list" ? (
              <CompanyList companies={listing.companies} />
            ) : (
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {listing.companies.map((company) => (
                  <CompanyCard key={company.id} company={company} />
                ))}
              </div>
            )
          ) : (
            <p className="panel px-4 py-8 text-center text-muted">No public profiles match this search or category.</p>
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
              Page {listing.page} of {pageCount}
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

        <section className="flex flex-col gap-3">
          <div className="flex items-end justify-between gap-3">
            <h2 className="text-xl font-semibold">Industry branches</h2>
            <p className="text-sm text-muted">
              {formatCount((branchPage - 1) * 40 + (branches.rows.length ? 1 : 0))}–
              {formatCount((branchPage - 1) * 40 + branches.rows.length)} of {formatCount(catalog.branchCount)}
            </p>
          </div>
          <div className="data-table">
            <table className="w-full min-w-[40rem] text-sm">
              <thead>
                <tr>
                  <th>SBI</th>
                  <th>Industry</th>
                  <th>Businesses</th>
                  <th>Sole traders and partnerships</th>
                  <th>Legal entities</th>
                </tr>
              </thead>
              <tbody>
                {branches.rows.map((industry) => (
                  <tr key={industry.cbs_key}>
                    <td className="font-mono text-xs">{industry.sbi_code || "–"}</td>
                    <td>{industry.title}</td>
                    <td>{formatCount(industry.company_count)}</td>
                    <td>{formatCount(industry.natural_persons)}</td>
                    <td>{formatCount(industry.legal_persons)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <nav className="flex items-center justify-between gap-3 text-sm">
            {branchPage > 1 ? (
              <Link href={directoryHref({ ...kept, branch: branchPage - 1, page: query.page })} className="pager text-sm">
                Previous
              </Link>
            ) : (
              <span />
            )}
            <span className="text-muted">
              Page {branchPage} of {branchPages}
            </span>
            {branchPage < branchPages ? (
              <Link href={directoryHref({ ...kept, branch: branchPage + 1, page: query.page })} className="pager text-sm">
                Next
              </Link>
            ) : (
              <span />
            )}
          </nav>
        </section>
      </main>
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "The database could not be read.";
    return (
      <main className="page-shell">
        <p className="panel px-4 py-3 text-sm leading-6">{message}</p>
      </main>
    );
  }
}

function SearchForm({ query, branchPage }: { query: CompanyQuery; branchPage: number }) {
  return (
    <form action="/" method="get" className="flex flex-wrap items-center gap-2">
      <input name="q" defaultValue={query.q} placeholder="Search by company name" className="field" />
      {query.region ? <input type="hidden" name="region" value={query.region} /> : null}
      {query.industry ? <input type="hidden" name="industry" value={query.industry} /> : null}
      {query.view === "list" ? <input type="hidden" name="view" value="list" /> : null}
      {query.searched ? <input type="hidden" name="searched" value="1" /> : null}
      {branchPage > 1 ? <input type="hidden" name="branch" value={branchPage} /> : null}
      <label className="text-sm text-muted" htmlFor="sort">
        Sort
      </label>
      <select id="sort" name="sort" defaultValue={query.sort} className="field">
        <option value="name">Name</option>
        <option value="industry">Industry</option>
        <option value="region">Region</option>
      </select>
      <button type="submit" className="btn">
        Apply
      </button>
    </form>
  );
}
