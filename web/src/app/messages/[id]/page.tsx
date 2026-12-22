import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getSend } from "@/lib/messages";
import { STATUS_LABEL, STATUS_TONE, dateTimeFormat, personalise } from "@/lib/send-status";
import { requireUser } from "@/lib/users";

export const metadata: Metadata = { title: "Message · Netherlands companies" };

const PLATFORM_LABEL: Record<string, string> = {
  "contact-form-7": "Contact Form 7 (WordPress)",
  elementor: "Elementor form (WordPress)",
  "gravity-forms": "Gravity Forms (WordPress)",
  wpforms: "WPForms (WordPress)",
  odoo: "Odoo website form",
  generic: "HTML form",
};

export default async function MessagePage({ params }: { params: Promise<{ id: string }> }) {
  const [, send] = await Promise.all([requireUser(), getSend((await params).id)]);
  if (!send) notFound();
  const sender = send.sender;

  return (
    <main className="page-shell max-w-3xl">
      <div className="flex flex-wrap gap-4 text-sm">
        {send.company_id ? (
          <Link href={`/bedrijf/${send.company_id}#messages`} className="font-medium text-accent">
            {send.company_name}
          </Link>
        ) : null}
        <Link href="/messages" className="font-medium text-accent">
          All sent messages
        </Link>
      </div>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Message to {send.company_name}</h1>
          <p className="text-muted">
            {dateTimeFormat.format(new Date(send.created_at))} · by {send.user_name} ({send.user_email})
          </p>
        </div>
        <span className={`status-pill tone-${STATUS_TONE[send.status]}`}>{STATUS_LABEL[send.status]}</span>
      </div>

      <dl className="panel grid gap-4 p-5 text-sm">
        <div>
          <dt className="text-xs uppercase tracking-wide text-muted">Result</dt>
          <dd className="mt-1">{send.detail || "–"}</dd>
        </div>
        <div>
          <dt className="text-xs uppercase tracking-wide text-muted">Contact page</dt>
          <dd className="mt-1">
            {send.form_url ? (
              <a href={send.form_url} target="_blank" rel="noreferrer" className="font-medium text-accent break-all">
                {send.form_url}
              </a>
            ) : (
              "–"
            )}
          </dd>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <dt className="text-xs uppercase tracking-wide text-muted">Form type</dt>
            <dd className="mt-1">{send.platform ? (PLATFORM_LABEL[send.platform] ?? send.platform) : "–"}</dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-wide text-muted">Server answer</dt>
            <dd className="mt-1">{send.http_status ? `HTTP ${send.http_status}` : "–"}</dd>
          </div>
        </div>
      </dl>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-semibold">What was entered in the form</h2>
        {send.filled.length > 0 ? (
          <dl className="panel filled-list p-5">
            {send.filled.map((field, index) => (
              <div key={`${field.name}-${index}`}>
                <dt>
                  {field.label}
                  <span className="text-muted font-normal"> · {field.name}</span>
                </dt>
                <dd className="whitespace-pre-wrap">{field.value || "–"}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="panel px-4 py-6 text-center text-muted">No form fields were filled in: the form could not be used.</p>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-semibold">Message template used</h2>
        <dl className="panel filled-list p-5">
          {[
            ["Name", [sender.firstName, sender.lastName].filter(Boolean).join(" ")],
            ["Company", sender.company],
            ["Email", sender.email],
            ["Phone", sender.phone],
            ["Website", sender.website],
            ["Subject", personalise(sender.subject, send.company_name)],
            ["Message", personalise(sender.message, send.company_name)],
          ].map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd className="whitespace-pre-wrap">{value || "–"}</dd>
            </div>
          ))}
        </dl>
      </section>
    </main>
  );
}
