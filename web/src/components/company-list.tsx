import { toOutboxCompany } from "@/components/company-card";
import { CompanyLogo } from "@/components/company-logo";
import { CompanyOpenButton } from "@/components/company-modal";
import { ContactFormBadge } from "@/components/contact-form-badge";
import { SelectBox } from "@/components/outbox";
import { SentBadge } from "@/components/sent-badge";
import { categoryName, hostname, pageLabel } from "@/lib/format";
import type { SendSummary } from "@/lib/messages";
import type { Company } from "@/lib/types";

function PageLink({ href, label }: { href: string | null; label: string }) {
  if (!href) return <span className="text-muted">–</span>;
  return (
    <a href={href} target="_blank" rel="noreferrer" title={href} className="page-url font-medium text-accent hover:underline">
      {label}
    </a>
  );
}

export function CompanyList({ companies, summaries }: { companies: Company[]; summaries?: Map<string, SendSummary> }) {
  return (
    <div className="list-table">
      <table className="w-full min-w-[72rem] text-sm">
        <thead>
          <tr>
            <th className="w-8">
              <span className="sr-only">Select</span>
            </th>
            <th>Company</th>
            <th>Region</th>
            <th>Sector</th>
            <th>Website</th>
            <th>Email</th>
            <th>Contact page</th>
            <th>Careers</th>
            <th>Contacted by</th>
          </tr>
        </thead>
        <tbody>
          {companies.map((company) => (
            <tr key={company.id} className={summaries?.get(company.external_id)?.delivered ? "is-contacted" : undefined}>
              <td>
                <SelectBox company={toOutboxCompany(company)} />
              </td>
              <td className="font-semibold">
                <div className="flex items-center gap-2">
                  <CompanyLogo name={company.name} logoUrl={company.logo_url} website={company.website_url} size="sm" />
                  <CompanyOpenButton company={company} summary={summaries?.get(company.external_id)} className="company-open hover:text-accent">
                    {company.name}
                  </CompanyOpenButton>
                </div>
              </td>
              <td>{[company.city, company.region_name].filter(Boolean).join(" · ") || "–"}</td>
              <td>
                {company.sector || company.industry_title || "–"}
                {company.category ? <span className="block text-xs text-muted">{categoryName(company.category)}</span> : null}
              </td>
              <td>
                <PageLink href={company.website_url} label={hostname(company.website_url) || "Website"} />
              </td>
              <td>
                {company.email ? (
                  <a href={`mailto:${company.email}`} className="font-medium text-accent hover:underline">
                    {company.email}
                  </a>
                ) : (
                  <span className="text-muted">–</span>
                )}
              </td>
              <td>
                <div className="flex flex-col items-start gap-1">
                  <PageLink href={company.contact_url} label={pageLabel(company.contact_url) ?? "Contact"} />
                  {company.website_url ? <ContactFormBadge status={company.contact_form} /> : null}
                </div>
              </td>
              <td>
                <PageLink href={company.recruitment_url} label={pageLabel(company.recruitment_url) ?? "Careers"} />
              </td>
              <td>
                {summaries?.get(company.external_id) ? (
                  <SentBadge summary={summaries.get(company.external_id)} companyId={company.id} />
                ) : (
                  <span className="text-muted">Not contacted</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
