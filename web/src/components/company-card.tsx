import Link from "next/link";
import { CompanyLogo } from "@/components/company-logo";
import { ContactFormBadge } from "@/components/contact-form-badge";
import { SelectBox, type OutboxCompany } from "@/components/outbox";
import { SentBadge } from "@/components/sent-badge";
import { hostname, socialLinks } from "@/lib/format";
import type { SendSummary } from "@/lib/messages";
import type { Company } from "@/lib/types";

export function toOutboxCompany(company: Company): OutboxCompany {
  return {
    id: company.id,
    name: company.name,
    contactUrl: company.contact_url,
    websiteUrl: company.website_url,
    email: company.email,
  };
}

export function CompanyCard({ company, summary }: { company: Company; summary?: SendSummary }) {
  const links = socialLinks(company);
  const site = hostname(company.website_url);

  return (
    <article className="panel flex h-full flex-col gap-4 p-4">
      <div className="flex items-start gap-3">
        <CompanyLogo name={company.name} logoUrl={company.logo_url} website={company.website_url} />
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-semibold leading-6 tracking-tight">
            <Link href={`/bedrijf/${company.id}`} className="hover:text-accent">
              {company.name}
            </Link>
          </h2>
          <p className="mt-1 text-sm text-muted">
            {[company.city, company.region_name].filter(Boolean).join(" · ") || "Region not published"}
          </p>
          <p className="text-sm text-muted">
            {[company.industry_title, company.category].filter(Boolean).join(" · ") || "Industry not matched"}
          </p>
        </div>
        <SelectBox company={toOutboxCompany(company)} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {company.website_url ? <ContactFormBadge status={company.contact_form} /> : null}
        <SentBadge summary={summary} companyId={company.id} />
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
        {company.phone ? (
          <div>
            <dt className="text-xs uppercase tracking-wide text-muted">Phone</dt>
            <dd>
              <a href={`tel:${company.phone.replace(/[^+\d]/g, "")}`} className="font-medium text-accent hover:underline">
                {company.phone}
              </a>
            </dd>
          </div>
        ) : null}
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
                  Careers
                </a>
              ) : null}
            </dd>
          </div>
        ) : null}
        {links.length > 0 ? (
          <div>
            <dt className="text-xs uppercase tracking-wide text-muted">Social</dt>
            <dd className="flex flex-wrap gap-x-3 gap-y-1">
              {links.map(([label, href]) => (
                <a key={label} href={href} target="_blank" rel="noreferrer" className="font-medium text-clay hover:underline">
                  {label}
                </a>
              ))}
            </dd>
          </div>
        ) : null}
      </dl>
    </article>
  );
}
