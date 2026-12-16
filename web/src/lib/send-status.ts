// Labels for message statuses. No server imports: used by client components too.

export type AnyStatus = "sent" | "unconfirmed" | "failed" | "manual";

export const STATUS_LABEL: Record<AnyStatus, string> = {
  sent: "Sent",
  unconfirmed: "Submitted, not confirmed",
  failed: "Failed",
  manual: "Sent by hand",
};

export const STATUS_TONE: Record<AnyStatus, "ok" | "warn" | "bad"> = {
  sent: "ok",
  manual: "ok",
  unconfirmed: "warn",
  failed: "bad",
};

/** Replaces {company} (or {bedrijf}) with the company's name. Mirrors personalise() in contact-form.ts. */
export function personalise(text: string, companyName: string) {
  return text.replace(/\{\s*(company|bedrijf)\s*\}/gi, companyName);
}

export const dateTimeFormat = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short" });
