import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { toOutboxCompany } from "@/components/company-card";
import { CompanyLogo } from "@/components/company-logo";
import { ContactFormBadge } from "@/components/contact-form-badge";
import { OutboxProvider, SendOneButton } from "@/components/outbox";
import { trackActivity } from "@/lib/activity";
import { getCompany } from "@/lib/data";
import { directoryHref, hostname, pageLabel, socialLinks } from "@/lib/format";
import { getSenderProfile, listSendsForCompanyId } from "@/lib/messages";
import { STATUS_LABEL, STATUS_TONE, dateTimeFormat } from "@/lib/send-status";
import { currentUserId, requireUser } from "@/lib/users";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const company = await getCompany((await params).id);
  return { title: company ? `${company.name} · Netherlands companies` : "Company" };
}

export default async function CompanyPage({ params }: { params: Promise<{ id: string }> }) {
  const id = (await params).id;
  const userId = await currentUserId();
  // Everything in one database round trip: the account, the company, its message history and the sender's template.
  const [user, company, sends, template] = await Promise.all([
    requireUser(),
    getCompany(id),
    listSendsForCompanyId(id),
    userId ? getSenderProfile(userId) : Promise.resolve(null),
  ]);
  if (!company) notFound();
  trackActivity(user, "Viewed a company", company.name);
  const senderTemplate = template ?? (await getSenderProfile(user.id));
  const links = socialLinks(company);
  const site = hostname(company.website_url);

  return (
    <OutboxProvider template={senderTemplate}>
    <main className="page-shell max-w-3xl">
      <Link href="/" className="text-sm font-medium text-accent">
        Directory
      </Link>
      <div className="flex flex-wrap items-start gap-4">
        <CompanyLogo name={company.name} logoUrl={company.logo_url} website={company.website_url} />
        <div className="flex-1">
          <h1 className="text-3xl font-semibold tracking-tight">{company.name}</h1>
          <p className="mt-1 text-muted">
            {[company.city, company.region_name].filter(Boolean).join(" · ") || "Region not published"}
          </p>
          <p className="text-muted">
            {[company.industry_title, company.category].filter(Boolean).join(" · ") || "Industry not matched"}
          </p>
          {company.region_inferred || company.industry_inferred ? (
            <p className="text-xs text-muted">
              {[
                company.region_inferred ? "province derived from the city or postcode" : null,
                company.industry_inferred ? "industry derived from the name and website" : null,
              ]
                .filter(Boolean)
                .join("; ")
                .replace(/^./, (letter) => letter.toUpperCase())}
            </p>
          ) : null}
        </div>
        <SendOneButton company={toOutboxCompany(company)} />
      </div>

      <dl className="panel grid gap-4 p-5 text-sm">
        {company.street_address || company.postcode ? (
          <div>
            <dt className="text-xs uppercase tracking-wide text-muted">Address</dt>
            <dd className="mt-1">
              {[company.street_address, [company.postcode, company.city].filter(Boolean).join(" ")].filter(Boolean).join(", ")}
            </dd>
          </div>
        ) : null}
        {company.phone ? (
          <div>
            <dt className="text-xs uppercase tracking-wide text-muted">Phone</dt>
            <dd className="mt-1">
              <a href={`tel:${company.phone.replace(/[^+\d]/g, "")}`} className="font-medium text-accent">
                {company.phone}
              </a>
            </dd>
          </div>
        ) : null}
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
          <dd className="mt-1 flex flex-wrap items-center gap-2">
            {company.contact_url ? (
              <a href={company.contact_url} target="_blank" rel="noreferrer" className="font-medium text-accent">
                {pageLabel(company.contact_url)}
              </a>
            ) : (
              <span>{company.contact_form ? "Not found" : "Not checked yet"}</span>
            )}
            {company.website_url ? <ContactFormBadge status={company.contact_form} /> : null}
          </dd>
        </div>
        <div>
          <dt className="text-xs uppercase tracking-wide text-muted">Careers page</dt>
          <dd className="mt-1">
            {company.recruitment_url ? (
              <a href={company.recruitment_url} target="_blank" rel="noreferrer" className="font-medium text-accent">
                {pageLabel(company.recruitment_url)}
              </a>
            ) : company.contact_form ? (
              "Not found"
            ) : (
              "Not checked yet"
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
        {links.length > 0 ? (
          <div>
            <dt className="text-xs uppercase tracking-wide text-muted">Social</dt>
            <dd className="mt-1 flex flex-wrap gap-3">
              {links.map(([label, href]) => (
                <a key={label} href={href} target="_blank" rel="noreferrer" className="font-medium text-clay">
                  {label}
                </a>
              ))}
            </dd>
          </div>
        ) : null}
        {company.site_description ? (
          <div>
            <dt className="text-xs uppercase tracking-wide text-muted">About (from the website)</dt>
            <dd className="mt-1 text-muted">{company.site_description}</dd>
          </div>
        ) : null}
      </dl>

      <section id="messages" className="flex flex-col gap-3">
        <h2 className="text-xl font-semibold">Messages sent</h2>
        {sends.length > 0 ? (
          <ol className="send-history">
            {sends.map((send) => (
              <li key={send.id}>
                <Link href={`/messages/${send.id}`} className="send-history-row">
                  <span className={`status-pill tone-${STATUS_TONE[send.status]}`}>{STATUS_LABEL[send.status]}</span>
                  <span className="flex-1">
                    <span className="font-semibold">{send.user_name}</span>
                    <span className="text-muted"> · {send.user_email}</span>
                    <span className="block text-sm text-muted">{send.detail}</span>
                  </span>
                  <time className="text-sm text-muted" dateTime={new Date(send.created_at).toISOString()}>
                    {dateTimeFormat.format(new Date(send.created_at))}
                  </time>
                </Link>
                {send.sender.subject || send.sender.message ? (
                  <details className="send-history-body">
                    <summary>Show message</summary>
                    {send.filled.length > 0 ? (
                      <dl className="filled-list">
                        {send.filled.map((field, index) => (
                          <div key={`${field.name}-${index}`}>
                            <dt>{field.label}</dt>
                            <dd className="whitespace-pre-wrap">{field.value || "–"}</dd>
                          </div>
                        ))}
                      </dl>
                    ) : (
                      <pre className="message-text">{send.sender.message}</pre>
                    )}
                  </details>
                ) : null}
              </li>
            ))}
          </ol>
        ) : (
          <p className="panel px-4 py-6 text-center text-muted">No message has been sent to this company yet.</p>
        )}
      </section>

      {company.source_url ? (
        <p className="text-xs text-muted">
          Source:{" "}
          <a href={company.source_url} target="_blank" rel="noreferrer" className="text-accent">
            {company.source === "openstreetmap" ? "OpenStreetMap contributors (ODbL)" : "Wikidata"}
          </a>
        </p>
      ) : company.source === "web" ? (
        <p className="text-xs text-muted">Source: company website</p>
      ) : null}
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
    </OutboxProvider>
  );
}
