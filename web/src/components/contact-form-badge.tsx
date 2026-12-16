import { CONTACT_FORM_LABEL, CONTACT_FORM_TONE } from "@/lib/format";
import type { ContactFormStatus } from "@/lib/types";

const HINT: Record<ContactFormStatus, string> = {
  form: "The contact page has a form that can be filled in and sent automatically.",
  captcha: "The contact form is protected by a CAPTCHA: send it by hand from the contact page.",
  none: "The contact page has no form in its HTML (it may be built with JavaScript, or offer only an email address).",
  no_page: "No contact page was found on the website.",
  unreachable: "The website could not be loaded when it was checked.",
};

/** How a company can be reached through its website, from the last website check. */
export function ContactFormBadge({ status }: { status: ContactFormStatus | null }) {
  if (!status) return <span className="status-pill tone-idle" title="The website has not been checked yet.">Not checked</span>;
  return (
    <span className={`status-pill tone-${CONTACT_FORM_TONE[status]}`} title={HINT[status]}>
      {CONTACT_FORM_LABEL[status]}
    </span>
  );
}
