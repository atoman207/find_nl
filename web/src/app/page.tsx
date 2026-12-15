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
      className={`px-3 py-2 text-left transition-colors ${
        selected ? "bg-accent text-white" : "bg-white"
      }`}
    >
      <span className="block text-sm font-semibold">{title}</span>
      <span className={`block text-xs ${selected ? "text-white/80" : "text-muted"}`}>{detail}</span>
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
      <main className="m-0 flex min-h-screen w-full max-w-none flex-1 flex-col gap-8 bg-white p-0">
        <header className="flex flex-col gap-3">
          <p className="text-sm font-semibold uppercase tracking-[0.16em] text-clay">CBS 81589NED · 81578NED</p>
          <h1 className="max-w-3xl text-4xl font-semibold tracking-tight">Netherlands companies</h1>
          <p className="max-w-3xl text-base leading-7 text-muted">
            CBS counts every Dutch business by industry and every establishment by region. The cards below are public
            organization profiles: name, logo, website, published email address, and social links, sorted into those
            same regions and industries.
          </p>
        </header>

        <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            ["Businesses", formatCount(totalBusinesses?.company_count ?? null), totalBusinesses?.period_label || "CBS"],
            ["Establishments", formatCount(netherlands?.establishment_count ?? null), netherlands?.period_label || "CBS"],
            ["Public profiles", formatCount(counts.total), "Name, site, and contact fields"],
            ["Categories", `${provinces.length} provinces · ${sections.length} industries`, "Filter and sort below"],
          ].map(([label, value, note]) => (
            <article key={label} className="bg-white px-4 py-3">
              <p className="text-xs uppercase tracking-wide text-muted">{label}</p>
              <p className="mt-1 text-2xl font-semibold tracking-tight">{value}</p>
              <p className="text-sm text-muted">{note}</p>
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
                className="h-10 bg-white px-3 text-sm"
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
                className="h-10 bg-white px-3 text-sm"
              >
                <option value="name">Name</option>
                <option value="industry">Industry</option>
                <option value="region">Region</option>
              </select>
              <button type="submit" className="h-10 rounded-xl bg-accent px-4 text-sm font-semibold text-white">
                Apply
              </button>
            </form>
          </div>

          {listing.companies.length > 0 ? (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {listing.companies.map((company) => (
                <CompanyCard key={company.id} company={company} />
              ))}
            </div>
          ) : (
            <p className="bg-white px-4 py-8 text-center text-muted">
              No public profiles match this search or category.
            </p>
          )}

          <nav className="flex items-center justify-between gap-3 text-sm">
            {listing.page > 1 ? (
              <Link
                href={directoryHref({ ...query, page: listing.page - 1 })}
                className="bg-white px-3 py-2 font-medium"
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
                className="bg-white px-3 py-2 font-medium"
              >
                Next
              </Link>
            ) : (
              <span />
            )}
          </nav>
        </section>

        <section className="flex flex-col gap-3">
          <div>
            <h2 className="text-xl font-semibold">Every industry branch</h2>
            <p className="text-sm text-muted">
              {formatCount(branches.length)} SBI 2008 branches from CBS table 81589NED. Counts are rounded to multiples
              of five.
            </p>
          </div>
          <div className="max-h-[32rem] overflow-auto bg-white">
            <table className="w-full min-w-[40rem] text-left text-sm">
              <thead className="sticky top-0 bg-white text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th className="px-3 py-2 font-medium">SBI</th>
                  <th className="px-3 py-2 font-medium">Industry</th>
                  <th className="px-3 py-2 font-medium">Businesses</th>
                  <th className="px-3 py-2 font-medium">Sole traders and partnerships</th>
                  <th className="px-3 py-2 font-medium">Legal entities</th>
                </tr>
              </thead>
              <tbody>
                {branches.map((industry) => (
                  <tr key={industry.cbs_key}>
                    <td className="px-3 py-2 font-mono text-xs">{industry.sbi_code || "–"}</td>
                    <td className="px-3 py-2">{industry.title}</td>
                    <td className="px-3 py-2">{formatCount(industry.company_count)}</td>
                    <td className="px-3 py-2">{formatCount(industry.natural_persons)}</td>
                    <td className="px-3 py-2">{formatCount(industry.legal_persons)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <footer className="bg-white text-sm leading-6 text-muted">
          Population:{" "}
          <a className="text-accent hover:underline" href="https://www.cbs.nl/nl-nl/cijfers/detail/81589NED">
            CBS 81589NED
          </a>
          . Establishments by region:{" "}
          <a className="text-accent hover:underline" href="https://www.cbs.nl/nl-nl/cijfers/detail/81578NED">
            CBS 81578NED
          </a>
          . Profile fields come from public Wikidata statements. CBS figures for 2026 are provisional.
        </footer>
      </main>
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "The database could not be read.";
    return (
      <main className="m-0 flex min-h-screen w-full max-w-none flex-1 flex-col gap-4 bg-white p-0">
        <h1 className="text-3xl font-semibold">Netherlands companies</h1>
        <p className="bg-white px-4 py-3 text-sm leading-6">
          The directory could not retrieve companies from Supabase. {message}
        </p>
      </main>
    );
  }
}
