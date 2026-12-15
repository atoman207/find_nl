import Link from "next/link";
import { CompanyLogo } from "@/components/company-logo";
import { hostname, socialLinks } from "@/lib/format";
import type { Company } from "@/lib/types";

export function CompanyCard({ company }: { company: Company }) {
  const links = socialLinks(company);
  const site = hostname(company.website_url);

  return (
    <article className="panel flex h-full flex-col gap-4 p-4">
      <div className="flex items-start gap-3">
        <CompanyLogo name={company.name} logoUrl={company.logo_url} website={company.website_url} />
        <div className="min-w-0">
          <h2 className="text-lg font-semibold leading-6 tracking-tight">
            <Link href={`/bedrijf/${company.id}`} className="hover:text-accent">
              {company.name}
            </Link>
          </h2>
          <p className="mt-1 text-sm text-muted">
            {[company.city, company.region_name].filter(Boolean).join(" · ") || "Region not published"}
          </p>
          <p className="text-sm text-muted">{company.industry_title || company.industry_label || "Industry not matched"}</p>
        </div>
      </div>
      <dl className="grid gap-2 text-sm">
        <div>
          <dt className="text-xs uppercase tracking-wide text-muted">Website</dt>
          <dd>
            {company.website_url ? (
              <a href={company.website_url} target="_blank" rel="noreferrer" className="font-medium text-accent hover:underline">
                {site}
              </a>
            ) : (
              <span className="text-muted">Not published</span>
            )}
          </dd>
        </div>
        <div>
          <dt className="text-xs uppercase tracking-wide text-muted">Email</dt>
          <dd>
            {company.email ? (
              <a href={`mailto:${company.email}`} className="font-medium text-accent hover:underline">
                {company.email}
              </a>
            ) : (
              <span className="text-muted">Not published</span>
            )}
          </dd>
        </div>
        {company.contact_url || company.recruitment_url ? (
          <div>
            <dt className="text-xs uppercase tracking-wide text-muted">Pages</dt>
            <dd className="flex flex-wrap gap-x-3 gap-y-1">
              {company.contact_url ? (
                <a href={company.contact_url} target="_blank" rel="noreferrer" className="font-medium text-accent hover:underline">
                  Contact
                </a>
              ) : null}
              {company.recruitment_url ? (
                <a href={company.recruitment_url} target="_blank" rel="noreferrer" className="font-medium text-accent hover:underline">
                  Recruitment
                </a>
              ) : null}
            </dd>
          </div>
        ) : null}
        <div>
          <dt className="text-xs uppercase tracking-wide text-muted">Social</dt>
          <dd className="flex flex-wrap gap-x-3 gap-y-1">
            {links.length > 0 ? (
              links.map(([label, href]) => (
                <a key={label} href={href} target="_blank" rel="noreferrer" className="font-medium text-clay hover:underline">
                  {label}
                </a>
              ))
            ) : (
              <span className="text-muted">Not published</span>
            )}
          </dd>
        </div>
      </dl>
    </article>
  );
}
