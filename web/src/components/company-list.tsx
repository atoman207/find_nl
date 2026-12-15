import Link from "next/link";
import { hostname } from "@/lib/format";
import type { Company } from "@/lib/types";

function PageLink({ href, label }: { href: string | null; label: string }) {
  if (!href) return <span className="text-muted">–</span>;
  return (
    <a href={href} target="_blank" rel="noreferrer" className="font-medium text-accent hover:underline">
      {label}
    </a>
  );
}

export function CompanyList({ companies }: { companies: Company[] }) {
  return (
    <div className="list-table">
      <table className="w-full min-w-[52rem] text-sm">
        <thead>
          <tr>
            <th>Company</th>
            <th>Region</th>
            <th>Industry</th>
            <th>Website</th>
            <th>Email</th>
            <th>Contact</th>
            <th>Recruitment</th>
          </tr>
        </thead>
        <tbody>
          {companies.map((company) => (
            <tr key={company.id}>
              <td className="font-semibold">
                <Link href={`/bedrijf/${company.id}`} className="hover:text-accent">
                  {company.name}
                </Link>
              </td>
              <td>{[company.city, company.region_name].filter(Boolean).join(" · ") || "–"}</td>
              <td>{company.industry_title || company.industry_label || "–"}</td>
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
                <PageLink href={company.contact_url} label="Contact" />
              </td>
              <td>
                <PageLink href={company.recruitment_url} label="Recruitment" />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
