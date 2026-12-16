/**
 * Finds the contact form on a company's contact page, fills it with the sender's details and submits it.
 *
 * Self-contained (no "@/" imports) so that Node scripts can import it directly as TypeScript.
 * Forms protected by a CAPTCHA are never bypassed: they are reported so the message can be sent by hand.
 */
import { parse, type HTMLElement } from "node-html-parser";

export type SenderDetails = {
  firstName: string;
  lastName: string;
  company: string;
  email: string;
  phone: string;
  website: string;
  jobTitle: string;
  address: string;
  postcode: string;
  city: string;
  country: string;
  subject: string;
  message: string;
  /** Extra details appended to the message, and used when a form asks for anything further. */
  additional: string;
};

export const EMPTY_SENDER: SenderDetails = {
  firstName: "",
  lastName: "",
  company: "",
  email: "",
  phone: "",
  website: "",
  jobTitle: "",
  address: "",
  postcode: "",
  city: "",
  country: "",
  subject: "",
  message: "",
  additional: "",
};

export type FieldKind =
  | "firstName"
  | "lastName"
  | "fullName"
  | "company"
  | "email"
  | "phone"
  | "website"
  | "subject"
  | "message"
  | "jobTitle"
  | "address"
  | "postcode"
  | "city"
  | "country"
  | "salutation"
  | "consent"
  | "checkbox"
  | "honeypot"
  | "hidden"
  | "file"
  | "unknown";

export type FormField = {
  tag: "input" | "textarea" | "select";
  type: string;
  name: string;
  label: string;
  kind: FieldKind;
  required: boolean;
  value: string;
  options: { value: string; label: string }[];
};

export type FoundForm = {
  pageUrl: string;
  action: string;
  method: "GET" | "POST";
  enctype: string;
  platform: "contact-form-7" | "elementor" | "gravity-forms" | "wpforms" | "generic";
  captcha: string | null;
  fields: FormField[];
  submitter: { name: string; value: string } | null;
};

export type SendStatus = "sent" | "unconfirmed" | "failed";

export type SendOutcome = {
  status: SendStatus;
  detail: string;
  formUrl: string | null;
  platform: FoundForm["platform"] | null;
  httpStatus: number | null;
  /** The values that were entered into the form, by field label. */
  filled: { label: string; name: string; kind: FieldKind; value: string }[];
};

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 NLCompanyDirectory/1.0";
const TIMEOUT_MS = 15_000;

const SUCCESS_RE =
  /(bedankt|dank je|dank u|dankjewel|dankuwel|thank you|thanks for|thank-you|bedankt-voor|verzonden|is verstuurd|succesvol|successfully|has been sent|been received|in goede orde ontvangen|we nemen (zo )?(spoedig|snel|binnenkort)?\s*contact|wpcf7-mail-sent-ok|gform_confirmation_message|wpforms-confirmation|elementor-message-success|form-success|success-message)/i;
const ERROR_RE =
  /(wpcf7-not-valid|wpcf7-validation-errors|gfield_error|validation_error|wpforms-error|has-error|field-error|is verplicht|verplicht veld|is required|required field|ongeldig|invalid e-?mail|niet correct ingevuld|please fill|vul .{0,30} in|er is een fout|something went wrong|an error occurred)/i;
const CAPTCHA_RE =
  /(g-recaptcha|grecaptcha|recaptcha\/api|h-captcha|hcaptcha\.com|cf-turnstile|challenges\.cloudflare\.com\/turnstile|friendly-challenge|frc-captcha|data-sitekey|really-simple-captcha|wpcf7-captchar|name=["'][^"']*captcha)/i;

/* ------------------------------------------------------------------ fetching */

type Page = { url: string; status: number; html: string; cookies: string };

function mergeCookies(existing: string, headers: Headers) {
  const jar = new Map<string, string>();
  for (const part of existing.split(/;\s*/)) {
    const [key, ...rest] = part.split("=");
    if (key) jar.set(key, rest.join("="));
  }
  for (const line of headers.getSetCookie?.() ?? []) {
    const [pair] = line.split(";");
    const [key, ...rest] = pair.split("=");
    if (key) jar.set(key.trim(), rest.join("=").trim());
  }
  return [...jar].map(([key, value]) => `${key}=${value}`).join("; ");
}

function assertWebUrl(url: string) {
  const parsed = new URL(url);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") throw new Error(`Not a web address: ${url}`);
  const host = parsed.hostname;
  // Only for local testing against a mock form (scripts/test-contact-form.mjs).
  if (process.env.CONTACT_FORM_ALLOW_PRIVATE === "1") return parsed;
  if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host)) {
    throw new Error(`Refusing to contact a private address: ${host}`);
  }
  return parsed;
}

async function request(url: string, init: RequestInit & { cookies?: string } = {}): Promise<Page> {
  assertWebUrl(url);
  const headers = new Headers(init.headers);
  headers.set("user-agent", USER_AGENT);
  if (!headers.has("accept")) headers.set("accept", "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8");
  headers.set("accept-language", "nl-NL,nl;q=0.9,en;q=0.8");
  if (init.cookies) headers.set("cookie", init.cookies);
  const response = await fetch(url, { ...init, headers, redirect: "follow", signal: AbortSignal.timeout(TIMEOUT_MS) });
  const text = await response.text();
  return {
    url: response.url || url,
    status: response.status,
    html: text.slice(0, 2_000_000),
    cookies: mergeCookies(init.cookies ?? "", response.headers),
  };
}

/* ------------------------------------------------------------------ parsing */

function clean(value: string | undefined | null) {
  return (value ?? "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

function labelFor(control: HTMLElement, root: HTMLElement) {
  const id = control.getAttribute("id");
  if (id) {
    const label = root.querySelector(`label[for="${id.replace(/"/g, '\\"')}"]`);
    if (label) return clean(label.textContent);
  }
  let node: HTMLElement | null = control.parentNode as HTMLElement | null;
  for (let depth = 0; node && depth < 4; depth += 1) {
    if (node.tagName === "LABEL") return clean(node.textContent);
    node = node.parentNode as HTMLElement | null;
  }
  // Labels that sit next to the control inside the same wrapper (common in page builders).
  const wrapper = control.parentNode as HTMLElement | null;
  const sibling = wrapper?.querySelector("label");
  if (sibling) return clean(sibling.textContent);
  return "";
}

function isHiddenByStyle(control: HTMLElement) {
  let node: HTMLElement | null = control;
  for (let depth = 0; node && depth < 4; depth += 1) {
    const style = (node.getAttribute?.("style") ?? "").replace(/\s/g, "").toLowerCase();
    const cls = (node.getAttribute?.("class") ?? "").toLowerCase();
    if (style.includes("display:none") || style.includes("visibility:hidden") || /left:-\d{3,}/.test(style)) return true;
    if (/(^|\s)(hidden|d-none|sr-only|screen-reader-text|hp-field|honeypot|ohnohoney)(\s|$)/.test(cls) && depth > 0) return true;
    if (node.getAttribute?.("aria-hidden") === "true") return true;
    node = node.parentNode as HTMLElement | null;
  }
  return false;
}

function classify(control: HTMLElement, tag: FormField["tag"], type: string, hint: string): FieldKind {
  if (tag === "input" && type === "hidden") return "hidden";
  if (type === "file") return "file";
  if (/honeypot|ak_hp|_hp_|hp_|leave (this )?(field )?(empty|blank)|laat leeg|niet invullen|trap|_wpcf7_ak|bot[-_]?check/.test(hint)) {
    return "honeypot";
  }
  if (isHiddenByStyle(control) && tag !== "select") return "honeypot";
  if (type === "checkbox") {
    return /privacy|akkoord|agree|consent|toestemming|terms|voorwaarden|avg|gdpr|accept|verklaring/.test(hint) ? "consent" : "checkbox";
  }
  if (tag === "textarea") return /adres|address/.test(hint) && !/bericht|message/.test(hint) ? "address" : "message";
  if (tag === "select") {
    if (/country|\bland\b/.test(hint)) return "country";
    if (/aanhef|salutation|geslacht|gender|titel/.test(hint)) return "salutation";
    if (/subject|onderwerp|betreft|topic|regarding/.test(hint)) return "subject";
    return "unknown";
  }
  if (type === "email" || /e-?mail/.test(hint)) return "email";
  if (type === "tel" || /phone|telefoon|telephone|\btel\b|telnr|mobiel|mobile|gsm/.test(hint)) return "phone";
  if (/bedrijf|company|organi[sz]ation|organisatie|firma|onderneming|praktijk/.test(hint)) return "company";
  if (/first.?name|voornaam|fname|given.?name|firstname/.test(hint)) return "firstName";
  if (/last.?name|achternaam|surname|lname|family.?name|lastname/.test(hint)) return "lastName";
  if (/subject|onderwerp|betreft|topic|regarding/.test(hint)) return "subject";
  // Only a few short inputs are the message itself; most "question" labels on inputs are something else.
  if (/^(your-)?(message|bericht|vraag)$|\[(message|bericht)\]$/.test(control.getAttribute("name")?.toLowerCase() ?? "")) {
    return "message";
  }
  if (/functie|job.?title|jobtitel|beroep|uw functie|position/.test(hint)) return "jobTitle";
  if (type === "url" || /website|homepage|\burl\b/.test(hint)) return "website";
  if (/postcode|zip|postal/.test(hint)) return "postcode";
  if (/woonplaats|\bplaats\b|\bcity\b|\bstad\b|\btown\b/.test(hint)) return "city";
  if (/adres|address|straat|street|huisnummer/.test(hint)) return "address";
  if (/country|\bland\b/.test(hint)) return "country";
  if (/aanhef|salutation|geslacht|gender|title|titel/.test(hint)) return "salutation";
  if (/naam|name|contactpersoon|your-name/.test(hint)) return "fullName";
  return "unknown";
}

function readFields(form: HTMLElement, root: HTMLElement): FormField[] {
  const fields: FormField[] = [];
  for (const control of form.querySelectorAll("input, textarea, select")) {
    const tag = control.tagName.toLowerCase() as FormField["tag"];
    const name = control.getAttribute("name");
    if (!name) continue;
    const type = (tag === "input" ? control.getAttribute("type") || "text" : tag).toLowerCase();
    if (["submit", "button", "image", "reset"].includes(type)) continue;
    if (control.hasAttribute("disabled")) continue;
    const label = labelFor(control, root);
    const hint = [
      name,
      control.getAttribute("id"),
      control.getAttribute("placeholder"),
      control.getAttribute("aria-label"),
      control.getAttribute("autocomplete"),
      label,
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    const options =
      tag === "select"
        ? control.querySelectorAll("option").map((option) => ({
            value: option.getAttribute("value") ?? clean(option.textContent),
            label: clean(option.textContent),
          }))
        : [];
    const required =
      control.hasAttribute("required") ||
      control.getAttribute("aria-required") === "true" ||
      /(^|\s)(wpcf7-validates-as-required|required|gfield_contains_required)(\s|$)/.test(control.getAttribute("class") ?? "") ||
      /\*\s*$/.test(label);
    let value = control.getAttribute("value") ?? "";
    if (tag === "textarea") value = clean(control.textContent);
    fields.push({
      tag,
      type,
      name,
      label: label || control.getAttribute("placeholder") || name,
      kind: classify(control, tag, type, hint),
      required,
      value,
      options,
    });
  }
  return fields;
}

function scoreForm(fields: FormField[], formHtml: string) {
  if (fields.some((field) => field.type === "password")) return -100;
  const visible = fields.filter((field) => !["hidden", "honeypot"].includes(field.kind));
  if (visible.length === 1 && /^(s|q|search|zoek)/i.test(visible[0].name)) return -100;
  let score = 0;
  if (fields.some((field) => field.kind === "message")) score += 6;
  if (fields.some((field) => field.kind === "email")) score += 3;
  if (fields.some((field) => ["fullName", "firstName", "lastName"].includes(field.kind))) score += 2;
  if (fields.some((field) => field.kind === "phone")) score += 1;
  if (/newsletter|nieuwsbrief|mailchimp|subscribe|aanmelden/i.test(formHtml) && !fields.some((f) => f.kind === "message")) score -= 5;
  if (/search|zoek/i.test(formHtml.slice(0, 300))) score -= 3;
  return score;
}

function detectPlatform(form: HTMLElement, fields: FormField[]): FoundForm["platform"] {
  const cls = form.getAttribute("class") ?? "";
  if (fields.some((field) => field.name === "_wpcf7")) return "contact-form-7";
  if (/elementor-form/.test(cls)) return "elementor";
  if (/gform|gravity/.test(`${cls} ${form.getAttribute("id") ?? ""}`) || fields.some((f) => f.name === "gform_submit")) {
    return "gravity-forms";
  }
  if (/wpforms/.test(cls)) return "wpforms";
  return "generic";
}

/** Reads a page and returns its best contact form, or null when the page has none in its HTML. */
export function findContactForm(html: string, pageUrl: string): FoundForm | null {
  const root = parse(html, { comment: false });
  let best: { form: HTMLElement; fields: FormField[]; score: number } | null = null;
  for (const form of root.querySelectorAll("form")) {
    const fields = readFields(form, root);
    const score = scoreForm(fields, form.outerHTML.slice(0, 4000));
    if (!best || score > best.score) best = { form, fields, score };
  }
  if (!best || best.score < 6) return null;
  const { form, fields } = best;
  const actionAttr = form.getAttribute("action");
  const action = actionAttr && !actionAttr.startsWith("javascript") ? new URL(actionAttr, pageUrl).href : pageUrl;
  const method = (form.getAttribute("method") ?? "get").toUpperCase() === "POST" ? "POST" : "GET";
  const captchaMatch = form.outerHTML.match(CAPTCHA_RE) ?? (/recaptcha|hcaptcha|turnstile/i.test(html) ? html.match(CAPTCHA_RE) : null);
  const button = form.querySelector("button[name], input[type=submit][name]");
  return {
    pageUrl,
    action,
    method: method === "GET" && detectPlatform(form, fields) === "generic" ? "GET" : "POST",
    enctype: form.getAttribute("enctype") ?? "application/x-www-form-urlencoded",
    platform: detectPlatform(form, fields),
    captcha: captchaMatch ? captchaMatch[0] : null,
    fields,
    submitter: button ? { name: button.getAttribute("name") ?? "", value: button.getAttribute("value") ?? "" } : null,
  };
}

/* ------------------------------------------------------------------ filling */

function pickOption(field: FormField, wanted: string[]) {
  const options = field.options.filter((option) => option.value.trim() !== "" && !/^(-+|kies|choose|select|maak een keuze)/i.test(option.label));
  for (const want of wanted) {
    const match = options.find((option) => option.label.toLowerCase().includes(want) || option.value.toLowerCase().includes(want));
    if (match) return match.value;
  }
  return options[0]?.value ?? "";
}

export function personalise(text: string, companyName: string) {
  return text.replace(/\{\s*(company|bedrijf)\s*\}/gi, companyName);
}

/** The message body, with any extra details the sender registered appended. */
export function composedMessage(sender: SenderDetails, companyName: string) {
  const body = personalise(sender.message ?? "", companyName).trim();
  const extra = personalise(sender.additional ?? "", companyName).trim();
  if (!extra) return body;
  return body ? `${body}\n\n${extra}` : extra;
}

/** Decides what goes into each field. Returns the values and the fields that could not be filled. */
export function fillForm(form: FoundForm, sender: SenderDetails, companyName: string) {
  const fullName = [sender.firstName, sender.lastName].filter(Boolean).join(" ");
  const hasFirst = form.fields.some((field) => field.kind === "firstName");
  const hasLast = form.fields.some((field) => field.kind === "lastName");
  const values: [string, string][] = [];
  const filled: SendOutcome["filled"] = [];
  const missing: string[] = [];
  const radioDone = new Set<string>();

  for (const field of form.fields) {
    let value: string | null = null;
    switch (field.kind) {
      case "hidden":
        value = field.value;
        break;
      case "honeypot":
        value = field.type === "checkbox" ? null : "";
        break;
      case "file":
        value = null;
        break;
      case "firstName":
        value = hasLast ? sender.firstName : fullName;
        break;
      case "lastName":
        value = hasFirst ? sender.lastName : fullName;
        break;
      case "fullName":
        value = fullName;
        break;
      case "company":
        value = sender.company;
        break;
      case "email":
        value = sender.email;
        break;
      case "phone":
        value = sender.phone;
        break;
      case "website":
        value = sender.website ?? "";
        break;
      case "jobTitle":
        value = sender.jobTitle ?? "";
        break;
      case "address":
        value = sender.address ?? "";
        break;
      case "postcode":
        value = sender.postcode ?? "";
        break;
      case "city":
        value = sender.city ?? "";
        break;
      case "subject":
        value =
          field.tag === "select"
            ? pickOption(field, ["algemeen", "general", "informatie", "information", "overig", "other", "vraag", "contact"])
            : personalise(sender.subject ?? "", companyName);
        break;
      case "message":
        value = composedMessage(sender, companyName);
        break;
      case "salutation":
        value = field.tag === "select" || field.type === "radio" ? (field.required ? pickOption(field, []) || field.value : null) : null;
        break;
      case "country":
        value =
          field.tag === "select"
            ? pickOption(field, [sender.country, "nederland", "netherlands", "nl"].filter((item): item is string => Boolean(item)))
            : sender.country || "Nederland";
        break;
      case "consent":
        value = field.value || "1";
        break;
      case "checkbox":
        value = field.required ? field.value || "1" : null;
        break;
      default:
        if (
          (sender.additional ?? "").trim() &&
          /opmerking|remark|extra|toelichting|additional|aanvull|notes|comment/.test(`${field.name} ${field.label}`.toLowerCase())
        ) {
          value = personalise(sender.additional, companyName);
          break;
        }
        if (field.type === "radio") {
          if (field.required && !radioDone.has(field.name)) value = field.value;
        } else if (field.tag === "select") {
          value = field.required ? pickOption(field, []) : null;
        } else if (field.required) {
          value = field.type === "number" ? "1" : field.type === "date" ? new Date().toISOString().slice(0, 10) : "-";
        }
    }
    if (field.type === "radio") {
      if (radioDone.has(field.name) || value === null) continue;
      radioDone.add(field.name);
      value = field.value;
    }
    if (value === null) continue;
    if (field.required && value.trim() === "" && field.kind !== "hidden" && field.kind !== "honeypot") {
      missing.push(field.label || field.name);
    }
    values.push([field.name, value]);
    if (!["hidden", "honeypot"].includes(field.kind)) {
      filled.push({ label: field.label || field.name, name: field.name, kind: field.kind, value });
    }
  }
  if (form.submitter?.name) values.push([form.submitter.name, form.submitter.value]);
  return { values, filled, missing };
}

/* ------------------------------------------------------------------ result reading */

function readResult(page: Page, formUrl: string): { status: SendStatus; detail: string } {
  const body = page.html;
  if (body.trimStart().startsWith("{")) {
    try {
      const json = JSON.parse(body) as Record<string, unknown>;
      const status = String(json.status ?? "");
      const message = clean(String(json.message ?? (json.data as Record<string, unknown> | undefined)?.message ?? ""));
      if (status === "mail_sent" || json.success === true) return { status: "sent", detail: message || "The site confirmed the message." };
      if (status) return { status: "failed", detail: `${status.replace(/_/g, " ")}${message ? `: ${message}` : ""}` };
      if (json.success === false) return { status: "failed", detail: message || "The site rejected the message." };
    } catch {
      // Not JSON after all: read it as HTML below.
    }
  }
  if (page.status >= 400) return { status: "failed", detail: `The site answered HTTP ${page.status}.` };
  const text = clean(body.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " "));
  const success = body.match(SUCCESS_RE);
  const error = body.match(ERROR_RE);
  if (success && !error) return { status: "sent", detail: `Confirmation on the page: “${success[0]}”.` };
  if (page.url !== formUrl && /thank|bedankt|dank|success|verzonden|verstuurd/i.test(page.url)) {
    return { status: "sent", detail: `Redirected to a confirmation page: ${page.url}` };
  }
  if (error && !success) {
    const at = text.search(ERROR_RE);
    return { status: "failed", detail: `The site rejected the form: “${text.slice(Math.max(0, at - 40), at + 120).trim()}”` };
  }
  return { status: "unconfirmed", detail: "The form was submitted, but the site showed no clear confirmation." };
}

/* ------------------------------------------------------------------ submitting */

function encode(values: [string, string][], multipart: boolean) {
  if (multipart) {
    const data = new FormData();
    for (const [key, value] of values) data.append(key, value);
    return data;
  }
  return new URLSearchParams(values);
}

async function submit(form: FoundForm, values: [string, string][], cookies: string): Promise<Page> {
  const origin = new URL(form.pageUrl).origin;
  const headers = { referer: form.pageUrl, origin };
  if (form.platform === "contact-form-7") {
    const id = values.find(([key]) => key === "_wpcf7")?.[1];
    if (id) {
      const rest = await request(`${origin}/wp-json/contact-form-7/v1/contact-forms/${id}/feedback`, {
        method: "POST",
        body: encode(values, true),
        headers: { ...headers, accept: "application/json" },
        cookies,
      }).catch(() => null);
      if (rest && rest.status < 400 && rest.html.trimStart().startsWith("{")) return rest;
    }
  }
  if (form.platform === "elementor") {
    const ajax = [...values, ["action", "elementor_pro_forms_send_form"], ["referrer", form.pageUrl]] as [string, string][];
    return request(`${origin}/wp-admin/admin-ajax.php`, {
      method: "POST",
      body: encode(ajax, true),
      headers: { ...headers, accept: "application/json", "x-requested-with": "XMLHttpRequest" },
      cookies,
    });
  }
  if (form.method === "GET") {
    const url = new URL(form.action);
    for (const [key, value] of values) url.searchParams.append(key, value);
    return request(url.href, { headers, cookies });
  }
  return request(form.action, {
    method: "POST",
    body: encode(values, form.enctype.includes("multipart")),
    headers,
    cookies,
  });
}

/** Loads a contact page and returns its form without sending anything. */
export async function inspectContactPage(url: string) {
  const page = await request(url);
  if (page.status >= 400) return { page, form: null, error: `The contact page answered HTTP ${page.status}.` };
  const form = findContactForm(page.html, page.url);
  return { page, form, error: form ? null : "No contact form was found in the page's HTML." };
}

function validateSender(sender: SenderDetails) {
  const problems: string[] = [];
  if (!sender.firstName.trim() && !sender.lastName.trim()) problems.push("a name");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(sender.email.trim())) problems.push("a valid email address");
  if (!sender.message.trim()) problems.push("a message");
  return problems;
}

/** Fills in and submits the contact form at the given URL. Never throws: failures come back as an outcome. */
export async function sendContactMessage(url: string, sender: SenderDetails, companyName: string): Promise<SendOutcome> {
  const base: SendOutcome = { status: "failed", detail: "", formUrl: url, platform: null, httpStatus: null, filled: [] };
  const problems = validateSender(sender);
  if (problems.length) return { ...base, detail: `Your message template needs ${problems.join(", ")}.` };
  try {
    const { page, form, error } = await inspectContactPage(url);
    base.formUrl = page.url;
    base.httpStatus = page.status;
    if (!form) return { ...base, detail: error ?? "No contact form found." };
    base.platform = form.platform;
    const { values, filled, missing } = fillForm(form, sender, companyName);
    base.filled = filled;
    if (form.captcha) {
      return { ...base, detail: `The form is protected by a CAPTCHA (${form.captcha}). Send this message by hand.` };
    }
    if (missing.length) {
      return { ...base, detail: `Required fields could not be filled: ${missing.join(", ")}.` };
    }
    const response = await submit(form, values, page.cookies);
    const result = readResult(response, page.url);
    return { ...base, ...result, httpStatus: response.status };
  } catch (error) {
    const message = error instanceof Error ? (error.name === "TimeoutError" ? "The site did not answer in time." : error.message) : String(error);
    return { ...base, detail: message };
  }
}
