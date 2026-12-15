import Link from "next/link";
import { CompanyCard } from "@/components/company-card";
import { listCompanies, listIndustries, listRegionIndustries, listRegions, profileCounts, profilePairs } from "@/lib/data";
import { directoryHref, formatCount, parseCompanyQuery } from "@/lib/format";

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
    <Link
      href={href}
      aria-current={selected ? "true" : undefined}
      className="chip text-left"
    >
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
    const [industries, regions, regionIndustries, counts, pairs, listing] = await Promise.all([
      listIndustries(),
      listRegions(),
      listRegionIndustries(),
      profileCounts(),
      profilePairs(),
      listCompanies(query),
    ]);

    const totalBusinesses = industries.find((row) => row.cbs_key === "T001081");
    const netherlands = regions.find((row) => row.cbs_key === "NL01");
    const sections = industries.filter((row) => row.level === "section");
    const branches = industries.filter((row) => row.level !== "aggregate");
    const provinces = regions.filter((row) => row.level === "province");
    const landsdelen = regions.filter((row) => row.level === "landsdeel");
    const regionalCounts = new Map(
      regionIndustries
        .filter((row) => row.region_key === query.region)
        .map((row) => [row.industry_key, row.establishment_count]),
    );
    const pageCount = Math.max(1, Math.ceil(listing.total / listing.pageSize));
    const start = listing.total === 0 ? 0 : (listing.page - 1) * listing.pageSize + 1;
    const end = Math.min(listing.total, listing.page * listing.pageSize);
    const selectedRegion = regions.find((row) => row.cbs_key === query.region);
    const selectedIndustry = industries.find((row) => row.cbs_key === query.industry);

    return (
      <main className="page-shell">
        <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            ["Businesses", formatCount(totalBusinesses?.company_count ?? null), totalBusinesses?.period_label],
            ["Establishments", formatCount(netherlands?.establishment_count ?? null), netherlands?.period_label],
            ["Profiles", formatCount(counts.total), undefined],
            ["Categories", `${provinces.length} provinces`, `${sections.length} industries`],
          ].map(([label, value, note]) => (
            <article key={label} className="stat">
              <p className="text-xs uppercase tracking-wide text-muted">{label}</p>
              <p className="mt-1 text-2xl font-semibold tracking-tight">{value}</p>
              {note ? <p className="text-sm text-muted">{note}</p> : null}
            </article>
          ))}
        </section>

        <section className="flex flex-col gap-4">
          <div className="flex items-end justify-between gap-3">
            <h2 className="text-xl font-semibold">Region</h2>
            {query.region || query.industry || query.q ? (
              <Link href={directoryHref({ sort: query.sort })} className="text-sm font-medium text-accent">
                Clear filters
              </Link>
            ) : null}
          </div>
          <div className="flex flex-wrap gap-2">
            <Chip
              href={directoryHref({ q: query.q, industry: query.industry, sort: query.sort })}
              selected={!query.region}
              title="All regions"
              detail={`${formatCount(netherlands?.establishment_count ?? null)} establishments`}
            />
            {provinces.map((region) => (
              <Chip
                key={region.cbs_key}
                href={directoryHref({ q: query.q, region: region.cbs_key, industry: query.industry, sort: query.sort })}
                selected={query.region === region.cbs_key}
                title={region.name}
                detail={`${formatCount(region.establishment_count)} · ${profileLabel(counts.regions.get(region.cbs_key) ?? 0)}`}
              />
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            {landsdelen.map((region) => (
              <Chip
                key={region.cbs_key}
                href={directoryHref({ q: query.q, region: region.cbs_key, industry: query.industry, sort: query.sort })}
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
              href={directoryHref({ q: query.q, region: query.region, sort: query.sort })}
              selected={!query.industry}
              title="All industries"
              detail={`${formatCount(totalBusinesses?.company_count ?? null)} businesses`}
            />
            {sections.map((industry) => {
              const regional = query.region ? regionalCounts.get(industry.cbs_key) : null;
              const profileCount = query.region
                ? (pairs.get(`${query.region}|${industry.cbs_key}`) ?? 0)
                : (counts.industries.get(industry.cbs_key) ?? 0);
              const countLabel = query.region
                ? `${formatCount(regional ?? null)} in ${selectedRegion?.name ?? "region"}`
                : `${formatCount(industry.company_count)} businesses`;
              return (
                <Chip
                  key={industry.cbs_key}
                  href={directoryHref({
                    q: query.q,
                    region: query.region,
                    industry: industry.cbs_key,
                    sort: query.sort,
                  })}
                  selected={query.industry === industry.cbs_key}
                  title={industry.title}
                  detail={`${countLabel} · ${profileLabel(profileCount)}`}
                />
              );
            })}
          </div>
        </section>

        <section className="flex flex-col gap-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="text-xl font-semibold">Profiles</h2>
              <p className="text-sm text-muted">
                {formatCount(start)}–{formatCount(end)} of {formatCount(listing.total)}
                {selectedRegion ? ` in ${selectedRegion.name}` : ""}
                {selectedIndustry ? ` · ${selectedIndustry.title}` : ""}
              </p>
            </div>
            <form action="/" method="get" className="flex flex-wrap items-center gap-2">
              <input
                name="q"
                defaultValue={query.q}
                placeholder="Search by company name"
                className="field"
              />
              {query.region ? <input type="hidden" name="region" value={query.region} /> : null}
              {query.industry ? <input type="hidden" name="industry" value={query.industry} /> : null}
              <label className="text-sm text-muted" htmlFor="sort">
                Sort
              </label>
              <select
                id="sort"
                name="sort"
                defaultValue={query.sort}
                className="field"
              >
                <option value="name">Name</option>
                <option value="industry">Industry</option>
                <option value="region">Region</option>
              </select>
              <button type="submit" className="btn">
                Apply
              </button>
            </form>
          </div>

          {listing.companies.length > 0 ? (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {listing.companies.map((company) => (
                <CompanyCard key={company.id} company={company} />
              ))}
            </div>
          ) : (
            <p className="panel px-4 py-8 text-center text-muted">
              No public profiles match this search or category.
            </p>
          )}

          <nav className="flex items-center justify-between gap-3 text-sm">
            {listing.page > 1 ? (
              <Link
                href={directoryHref({ ...query, page: listing.page - 1 })}
                className="pager text-sm"
              >
                Previous
              </Link>
            ) : (
              <span />
            )}
            <span className="text-muted">
              Page {listing.page} of {pageCount}
            </span>
            {listing.page < pageCount ? (
              <Link
                href={directoryHref({ ...query, page: listing.page + 1 })}
                className="pager text-sm"
              >
                Next
              </Link>
            ) : (
              <span />
            )}
          </nav>
        </section>

        <section className="flex flex-col gap-3">
          <h2 className="text-xl font-semibold">Industry branches</h2>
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
                {branches.map((industry) => (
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
