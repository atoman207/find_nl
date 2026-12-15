import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CompanyLogo } from "@/components/company-logo";
import { trackActivity } from "@/lib/activity";
import { getCompany } from "@/lib/data";
import { directoryHref, hostname, pageLabel, socialLinks } from "@/lib/format";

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
  trackActivity("Viewed a company", company.name);
  const links = socialLinks(company);
  const site = hostname(company.website_url);

  return (
    <main className="page-shell max-w-3xl">
      <Link href="/" className="text-sm font-medium text-accent">
        Directory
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

      <dl className="panel grid gap-4 p-5 text-sm">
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
          <dt className="text-xs uppercase tracking-wide text-muted">Contact page</dt>
          <dd className="mt-1">
            {company.contact_url ? (
              <a href={company.contact_url} target="_blank" rel="noreferrer" className="font-medium text-accent">
                {pageLabel(company.contact_url)}
              </a>
            ) : (
              "Not published"
            )}
          </dd>
        </div>
        <div>
          <dt className="text-xs uppercase tracking-wide text-muted">Recruitment page</dt>
          <dd className="mt-1">
            {company.recruitment_url ? (
              <a href={company.recruitment_url} target="_blank" rel="noreferrer" className="font-medium text-accent">
                {pageLabel(company.recruitment_url)}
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
      </dl>

      <div className="flex flex-wrap gap-3 text-sm">
        {company.region_key ? (
          <Link href={directoryHref({ region: company.region_key })} className="pager text-sm">
            More in {company.region_name}
          </Link>
        ) : null}
        {company.industry_key ? (
          <Link
            href={directoryHref({ industry: company.industry_key })}
            className="pager text-sm"
          >
            More in this industry
          </Link>
        ) : null}
      </div>
    </main>
  );
}
