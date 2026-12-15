import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CompanyLogo } from "@/components/company-logo";
import { getCompany } from "@/lib/data";
import { directoryHref, hostname, socialLinks } from "@/lib/format";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const company = await getCompany((await params).id);
  return { title: company ? `${company.name} · Netherlands companies` : "Company" };
}

export default async function CompanyPage({ params }: { params: Promise<{ id: string }> }) {
  const company = await getCompany((await params).id);
  if (!company) notFound();
  const links = socialLinks(company);
  const site = hostname(company.website_url);

  return (
    <main className="m-0 flex min-h-screen w-full max-w-none flex-1 flex-col gap-6 bg-white p-0">
      <Link href="/" className="text-sm font-medium text-accent">
        All companies
      </Link>
      <div className="flex items-start gap-4">
        <CompanyLogo name={company.name} logoUrl={company.logo_url} website={company.website_url} />
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">{company.name}</h1>
          <p className="mt-1 text-muted">
            {[company.city, company.region_name].filter(Boolean).join(" · ") || "Region not published"}
          </p>
          <p className="text-muted">{company.industry_title || company.industry_label || "Industry not matched"}</p>
        </div>
      </div>

      <dl className="grid gap-4 bg-white p-5 text-sm">
        <div>
          <dt className="text-xs uppercase tracking-wide text-muted">Website</dt>
          <dd className="mt-1">
            {company.website_url ? (
              <a href={company.website_url} target="_blank" rel="noreferrer" className="font-medium text-accent">
                {site}
              </a>
            ) : (
              "Not published"
            )}
          </dd>
        </div>
        <div>
          <dt className="text-xs uppercase tracking-wide text-muted">Email</dt>
          <dd className="mt-1">
            {company.email ? (
              <a href={`mailto:${company.email}`} className="font-medium text-accent">
                {company.email}
              </a>
            ) : (
              "Not published"
            )}
          </dd>
        </div>
        <div>
          <dt className="text-xs uppercase tracking-wide text-muted">Social</dt>
          <dd className="mt-1 flex flex-wrap gap-3">
            {links.length > 0
              ? links.map(([label, href]) => (
                  <a key={label} href={href} target="_blank" rel="noreferrer" className="font-medium text-clay">
                    {label}
                  </a>
                ))
              : "Not published"}
          </dd>
        </div>
        {company.industry_label ? (
          <div>
            <dt className="text-xs uppercase tracking-wide text-muted">Published activity</dt>
            <dd className="mt-1">{company.industry_label}</dd>
          </div>
        ) : null}
      </dl>

      <div className="flex flex-wrap gap-3 text-sm">
        {company.region_key ? (
          <Link href={directoryHref({ region: company.region_key })} className="bg-white px-3 py-2">
            More in {company.region_name}
          </Link>
        ) : null}
        {company.industry_key ? (
          <Link
            href={directoryHref({ industry: company.industry_key })}
            className="bg-white px-3 py-2"
          >
            More in this industry
          </Link>
        ) : null}
        {company.source_url ? (
          <a href={company.source_url} target="_blank" rel="noreferrer" className="bg-white px-3 py-2">
            Wikidata record
          </a>
        ) : null}
      </div>
    </main>
  );
}
