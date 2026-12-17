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

/** Every time on the site is shown in Japan Standard Time, the same on the server and in the browser. */
export const TIME_ZONE = "Asia/Tokyo";
const jstFormat = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: TIME_ZONE });

/** Formats a date and time in JST, e.g. "17 Dec 2026, 13:05 JST". */
export const dateTimeFormat = {
  format(value: Date | string | number) {
    const date = value instanceof Date ? value : new Date(value);
    return Number.isNaN(date.getTime()) ? "–" : `${jstFormat.format(date)} JST`;
  },
};
