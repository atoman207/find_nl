"use client";

import { useState } from "react";
import { saveTemplate } from "@/app/messages/actions";
import type { SenderDetails } from "@/lib/contact-form";

const PERSONAL_FIELDS: { key: keyof SenderDetails; label: string; type?: string; autoComplete?: string }[] = [
  { key: "firstName", label: "First name", autoComplete: "given-name" },
  { key: "lastName", label: "Last name", autoComplete: "family-name" },
  { key: "jobTitle", label: "Job title", autoComplete: "organization-title" },
  { key: "company", label: "Your company", autoComplete: "organization" },
  { key: "email", label: "Email", type: "email", autoComplete: "email" },
  { key: "phone", label: "Phone number", type: "tel", autoComplete: "tel" },
  { key: "website", label: "Website", type: "url", autoComplete: "url" },
  { key: "address", label: "Street address", autoComplete: "street-address" },
  { key: "postcode", label: "Postcode", autoComplete: "postal-code" },
  { key: "city", label: "City", autoComplete: "address-level2" },
  { key: "country", label: "Country", autoComplete: "country-name" },
];

export function MessageDetailsForm({ userId, template }: { userId: string; template: SenderDetails }) {
  const [saved, setSaved] = useState(template);
  const [draft, setDraft] = useState(template);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  const fieldId = (key: string) => `tpl-${userId}-${key}`;

  async function save() {
    setSaving(true);
    setStatus(null);
    try {
      const result = await saveTemplate(userId, draft);
      if (result.ok) {
        setSaved(result.template);
        setDraft(result.template);
        setStatus({ ok: true, text: "Saved." });
      } else {
        setStatus({ ok: false, text: result.error });
      }
    } catch {
      setStatus({ ok: false, text: "Could not save. Try again." });
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      className="template-form"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <p className="text-sm text-muted">
        These details are saved for this user and entered into each company&apos;s contact form when this user sends a
        message. Write <code>{"{company}"}</code> in the subject, message, or additional information to insert that
        company&apos;s name. Additional information is added at the end of the message.
      </p>
      <h3 className="text-sm font-semibold uppercase tracking-wide text-muted">Your details</h3>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {PERSONAL_FIELDS.map((field) => (
          <div key={field.key} className="flex flex-col gap-1">
            <label htmlFor={fieldId(field.key)} className="text-sm font-semibold">
              {field.label}
              {["firstName", "email"].includes(field.key) ? <span className="text-clay"> *</span> : null}
            </label>
            <input
              id={fieldId(field.key)}
              type={field.type ?? "text"}
              autoComplete={field.autoComplete}
              value={draft[field.key]}
              onChange={(event) => setDraft({ ...draft, [field.key]: event.target.value })}
              className="field"
            />
          </div>
        ))}
      </div>
      <h3 className="text-sm font-semibold uppercase tracking-wide text-muted">Message</h3>
      <div className="grid gap-3">
        <div className="flex flex-col gap-1">
          <label htmlFor={fieldId("subject")} className="text-sm font-semibold">
            Subject
          </label>
          <input
            id={fieldId("subject")}
            value={draft.subject}
            onChange={(event) => setDraft({ ...draft, subject: event.target.value })}
            className="field"
            placeholder="Introduction to {company}"
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={fieldId("message")} className="text-sm font-semibold">
            Message<span className="text-clay"> *</span>
          </label>
          <textarea
            id={fieldId("message")}
            rows={7}
            value={draft.message}
            onChange={(event) => setDraft({ ...draft, message: event.target.value })}
            className="field textarea"
            placeholder={"Beste {company},\n\n…"}
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={fieldId("additional")} className="text-sm font-semibold">
            Additional information
          </label>
          <textarea
            id={fieldId("additional")}
            rows={4}
            value={draft.additional}
            onChange={(event) => setDraft({ ...draft, additional: event.target.value })}
            className="field textarea"
            placeholder="Anything else to include, such as a reference, availability, or a link."
          />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className="btn" disabled={saving || !dirty}>
          {saving ? "Saving…" : "Save message"}
        </button>
        {dirty ? <span className="text-sm text-clay">Unsaved changes</span> : null}
        {status ? <span className={status.ok ? "form-ok" : "form-error"}>{status.text}</span> : null}
      </div>
    </form>
  );
}
