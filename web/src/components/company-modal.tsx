"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { CompanyLogo } from "@/components/company-logo";
import { ContactFormBadge } from "@/components/contact-form-badge";
import { SendOneButton, type OutboxCompany } from "@/components/outbox";
import { categoryName, hostname, pageLabel, socialLinks } from "@/lib/format";
import { SECTORS } from "@/lib/sectors";
import { STATUS_LABEL, dateTimeFormat } from "@/lib/send-status";
import type { Company } from "@/lib/types";

/** Who sent a company a message, as shown in the directory. Dates arrive as Date or ISO string. */
export type ModalSummary = {
  delivered: {
    userName: string;
    at: Date | string;
    status: keyof typeof STATUS_LABEL;
    count: number;
    via?: string | null;
  } | null;
  last: { userName: string; at: Date | string; status: keyof typeof STATUS_LABEL };
};

type Open = { company: Company; summary: ModalSummary | null };

// The open company, shared by every opener on the page and the one modal.
let current: Open | null = null;
const listeners = new Set<() => void>();
function setOpen(next: Open | null) {
  current = next;
  for (const listener of listeners) listener();
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// Hero images already looked up in this tab.
const heroCache = new Map<string, string | null>();

function toOutbox(company: Company): OutboxCompany {
  return {
    id: company.id,
    name: company.name,
    contactUrl: company.contact_url,
    websiteUrl: company.website_url,
    email: company.email,
    contactForm: company.contact_form,
  };
}

/** Wraps a company name: clicking opens the company's details in a window instead of leaving the list. */
export function CompanyOpenButton({
  company,
  summary,
  className,
  children,
}: {
  company: Company;
  summary?: ModalSummary | null;
  className?: string;
  children: ReactNode;
}) {
  return (
    <a
      href={`/bedrijf/${company.id}`}
      className={className}
      onClick={(event) => {
        // Keep new-tab clicks working as a normal link.
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
        event.preventDefault();
        setOpen({ company, summary: summary ?? null });
      }}
    >
      {children}
    </a>
  );
}

/** The company window. Rendered once, inside the outbox provider so it can send a message. */
export function CompanyModalRoot() {
  const open = useSyncExternalStore(subscribe, () => current, () => null);
  if (!open) return null;
  return <CompanyModal key={open.company.id} company={open.company} summary={open.summary} onClose={() => setOpen(null)} />;
}

function CompanyModal({ company, summary, onClose }: { company: Company; summary: ModalSummary | null; onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const known = company.hero_image_url ?? heroCache.get(company.id);
  const [hero, setHero] = useState<string | null | undefined>(known);
  const [heroLoaded, setHeroLoaded] = useState(false);
  const sector = SECTORS.find((item) => item.name === company.sector);
  const hue = sector?.hue ?? 215;
  const links = socialLinks(company);
  const delivered = summary?.delivered ?? null;

  useEffect(() => {
    dialogRef.current?.showModal();
    document.body.classList.add("modal-open");
    return () => document.body.classList.remove("modal-open");
  }, []);

  useEffect(() => {
    if (hero !== undefined || !company.website_url) return;
    let cancelled = false;
    fetch(`/api/companies/${company.id}/hero`)
      .then((response) => (response.ok ? response.json() : { url: null }))
      .then((data: { url?: string | null }) => {
        heroCache.set(company.id, data.url ?? null);
        if (!cancelled) setHero(data.url ?? null);
      })
      .catch(() => !cancelled && setHero(null));
    return () => {
      cancelled = true;
    };
  }, [company.id, company.website_url, hero]);

  const address = [company.street_address, [company.postcode, company.city].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  const rows: [string, ReactNode][] = [
    [
      "Website",
      company.website_url ? (
        <a href={company.website_url} target="_blank" rel="noreferrer">
          {hostname(company.website_url)}
        </a>
      ) : null,
    ],
    ["Email", company.email ? <a href={`mailto:${company.email}`}>{company.email}</a> : null],
    ["Phone", company.phone ? <a href={`tel:${company.phone.replace(/[^+\d]/g, "")}`}>{company.phone}</a> : null],
    ["Address", address || null],
    [
      "Contact page",
      company.contact_url ? (
        <a href={company.contact_url} target="_blank" rel="noreferrer" className="page-url">
          {pageLabel(company.contact_url)}
        </a>
      ) : null,
    ],
    [
      "Careers page",
      company.recruitment_url ? (
        <a href={company.recruitment_url} target="_blank" rel="noreferrer" className="page-url">
          {pageLabel(company.recruitment_url)}
        </a>
      ) : null,
    ],
    [
      "Social",
      links.length ? (
        <span className="flex flex-wrap gap-3">
          {links.map(([label, href]) => (
            <a key={label} href={href} target="_blank" rel="noreferrer">
              {label}
            </a>
          ))}
        </span>
      ) : null,
    ],
  ];

  return (
    <dialog
      ref={dialogRef}
      className="company-modal"
      aria-labelledby="company-modal-title"
      style={{ ["--hue" as string]: String(hue) }}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === dialogRef.current) onClose();
      }}
    >
      <div className="company-modal-backdrop" aria-hidden="true">
        {hero ? (
          // The company's own hero image, loaded from its website.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={hero}
            alt=""
            referrerPolicy="no-referrer"
            className={heroLoaded ? "is-loaded" : ""}
            onLoad={() => setHeroLoaded(true)}
            onError={() => setHero(null)}
          />
        ) : null}
      </div>

      <div className="company-modal-inner">
        <header className="company-modal-head">
          <button type="button" className="company-modal-close" onClick={onClose} aria-label="Close">
            ×
          </button>
          <div className="flex items-center gap-4">
            <CompanyLogo name={company.name} logoUrl={company.logo_url} website={company.website_url} />
            <div className="min-w-0">
              <p className="company-modal-kicker">
                {[company.sector, company.category ? categoryName(company.category) : null].filter(Boolean).join(" · ")}
              </p>
              <h2 id="company-modal-title" className="company-modal-title">
                {company.name}
              </h2>
              <p className="company-modal-place">
                {[company.city, company.region_name].filter(Boolean).join(" · ") || "Region not published"}
              </p>
            </div>
          </div>
          {hero === undefined && company.website_url ? <p className="company-modal-loading">Loading the website image…</p> : null}
        </header>

        <div className="company-modal-card">
          {company.site_description ? <p className="company-modal-description">{company.site_description}</p> : null}

          <div className={`company-modal-status ${delivered ? "is-sent" : "is-new"}`}>
            {delivered ? (
              <>
                <strong>{STATUS_LABEL[delivered.status]}</strong> by <strong>{delivered.userName}</strong> on{" "}
                {dateTimeFormat.format(new Date(delivered.at))}
                {delivered.count > 1 ? ` (${delivered.count} messages)` : ""}
                {delivered.via ? <>, through the same website, for {delivered.via}</> : null}. A second message will not be
                sent to this website.
              </>
            ) : summary?.last ? (
              <>
                Last attempt by <strong>{summary.last.userName}</strong> failed on {dateTimeFormat.format(new Date(summary.last.at))}. It can
                be sent again.
              </>
            ) : (
              <>Not contacted yet.</>
            )}
          </div>

          {rows.some(([, value]) => value) ? (
            <dl className="company-modal-details">
              {rows
                .filter(([, value]) => value)
                .map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
            </dl>
          ) : (
            <p className="text-sm text-muted">No website, email or phone number is published for this company.</p>
          )}

          <footer className="company-modal-actions">
            {company.website_url ? <ContactFormBadge status={company.contact_form} /> : null}
            <span className="ml-auto" />
            <Link href={`/bedrijf/${company.id}`} className="btn-ghost">
              Full page and history
            </Link>
            {delivered ? (
              <button type="button" className="btn" disabled title="This company already received a message.">
                Already contacted
              </button>
            ) : (
              <SendOneButton company={toOutbox(company)} />
            )}
          </footer>
          {company.source_url ? (
            <p className="company-modal-source">
              Source:{" "}
              <a href={company.source_url} target="_blank" rel="noreferrer">
                {company.source === "openstreetmap" ? "OpenStreetMap contributors (ODbL)" : "Wikidata"}
              </a>
            </p>
          ) : company.source === "web" ? (
            <p className="company-modal-source">Source: company website</p>
          ) : null}
        </div>
      </div>
    </dialog>
  );
}
