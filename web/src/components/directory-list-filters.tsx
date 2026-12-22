"use client";

import { startTransition, useOptimistic } from "react";
import { useRouter } from "next/navigation";
import { CONTACT_GROUP_LABEL, CONTACT_GROUPS, CONTACT_FORM_TONE, directoryHref, formatCount } from "@/lib/format";
import type { ContactGroup, Reach } from "@/lib/types";

type DirectoryBase = {
  q?: string;
  region?: string;
  industry?: string;
  sector?: string;
  category?: string;
  city?: string;
  reach?: Reach;
  unsent?: boolean;
  canSend?: boolean;
  hasContact?: boolean;
  forms?: ContactGroup[];
  hasCareers?: boolean;
  sort?: string;
  view?: string;
  pageSize?: number;
};

type Filters = Pick<DirectoryBase, "reach" | "unsent" | "canSend" | "hasContact" | "hasCareers" | "forms">;
type Box = "canSend" | "unsent" | "hasContact" | "hasCareers";

/** Which boxes are ticked. Some "Reach" dropdown values imply a box: "new" is a contact page and not contacted yet. */
function ticked(filters: Filters): Record<Box, boolean> {
  return {
    canSend: Boolean(filters.canSend) || filters.reach === "form",
    unsent: Boolean(filters.unsent) || filters.reach === "new",
    hasContact: Boolean(filters.hasContact) || filters.reach === "contact" || filters.reach === "new",
    hasCareers: Boolean(filters.hasCareers) || filters.reach === "careers",
  };
}

/**
 * The filters after ticking or unticking one box. A dropdown value that a box stands for is first turned into the
 * boxes themselves, so changing one box never drops another filter.
 */
function toggle(filters: Filters, box: Box, on: boolean): Filters {
  const implied = filters.reach === "new" || filters.reach === "contact" || filters.reach === "careers" || filters.reach === "form";
  const next: Filters = implied ? { ...filters, ...ticked(filters), reach: "" } : { ...filters };
  next[box] = on;
  // The contact form groups belong to the contact page filter and go with it.
  if (box === "hasContact" && !on) next.forms = [];
  return next;
}

const BOXES: { box: Box; label: string }[] = [
  { box: "canSend", label: "Show only sites that can be sent to" },
  { box: "unsent", label: "Show only companies that haven’t been sent to" },
  { box: "hasContact", label: "Show only companies with a contact page" },
  { box: "hasCareers", label: "Show only companies with job postings" },
];

const GROUP_HINT: Record<ContactGroup, string> = {
  form: "A form the system can fill in and send automatically.",
  captcha: "A form behind a CAPTCHA or anti-spam question: send by hand.",
  none: "The contact page has no form the system can fill in.",
  no_page: "No contact page was found at the last check.",
  unreachable: "The website could not be loaded at the last check.",
  unchecked: "The contact page has not been checked yet.",
};

/** The groups shown after ticking or unticking one. Every group ticked is stored as "no group filter". */
function toggleGroup(shown: ContactGroup[], available: ContactGroup[], group: ContactGroup, on: boolean): ContactGroup[] {
  const next = new Set(shown);
  if (on) next.add(group);
  else next.delete(group);
  if (next.size === 0) return shown;
  return available.every((item) => next.has(item)) ? [] : CONTACT_GROUPS.filter((item) => next.has(item));
}

/**
 * Quick filters shown above the company list. A box ticks the moment it is clicked; the URL then updates and the
 * server reloads the matching companies, which are dimmed until they arrive.
 */
export function DirectoryListFilters({
  base,
  groups = [],
}: {
  base: DirectoryBase;
  /** With a contact page shown: each contact form group and its number of companies under the other filters. */
  groups?: { group: ContactGroup; total: number }[];
}) {
  const router = useRouter();
  const current: Filters = {
    reach: base.reach,
    unsent: base.unsent,
    canSend: base.canSend,
    hasContact: base.hasContact,
    hasCareers: base.hasCareers,
    forms: base.forms ?? [],
  };
  // Shown in place of the URL's filters while the navigation runs, so quick clicks build on each other.
  const [filters, setFilters] = useOptimistic(current);
  const [pending, setPending] = useOptimistic(false);
  const checked = ticked(filters);

  const available = groups.map((row) => row.group);
  const chosen = filters.forms ?? [];
  // No group filter means every group is shown.
  const shown = chosen.length ? chosen : available;

  function change(box: Box, on: boolean) {
    go(toggle(filters, box, on));
  }

  function changeGroups(forms: ContactGroup[]) {
    go({ ...filters, forms });
  }

  function go(next: Filters) {
    startTransition(() => {
      setFilters(next);
      setPending(true);
      router.push(directoryHref({ ...base, ...next, page: undefined }), { scroll: false });
    });
  }

  return (
    <div className="list-filters" role="group" aria-label="List filters" aria-busy={pending} data-pending={pending ? "" : undefined}>
      {BOXES.map(({ box, label }) => (
        <label key={box} className={`select-box${checked[box] ? " is-checked" : ""}`}>
          <input type="checkbox" checked={checked[box]} onChange={(event) => change(box, event.target.checked)} />
          <span>{label}</span>
        </label>
      ))}
      {pending ? <span className="list-filters-status">Updating…</span> : null}
      {checked.hasContact && groups.length > 0 ? (
        <div className="contact-groups" role="group" aria-label="Contact page groups">
          <span className="contact-groups-label">Contact page groups</span>
          {groups.map(({ group, total }) => {
            const on = shown.includes(group);
            const only = on && shown.length === 1;
            return (
              <span key={group} className={`group-chip tone-${group === "unchecked" ? "idle" : CONTACT_FORM_TONE[group]}${on ? " is-checked" : ""}`}>
                <label title={only ? "At least one group stays selected." : GROUP_HINT[group]}>
                  <input
                    type="checkbox"
                    checked={on}
                    disabled={only}
                    onChange={(event) => changeGroups(toggleGroup(shown, available, group, event.target.checked))}
                  />
                  <span>{CONTACT_GROUP_LABEL[group]}</span>
                  <span className="group-chip-count">{formatCount(total)}</span>
                </label>
                {!only && groups.length > 1 ? (
                  <button
                    type="button"
                    className="group-chip-only"
                    onClick={() => changeGroups([group])}
                    title={`Show only: ${CONTACT_GROUP_LABEL[group]}`}
                  >
                    only
                  </button>
                ) : null}
              </span>
            );
          })}
          {chosen.length ? (
            <button type="button" className="link-button" onClick={() => changeGroups([])}>
              Show all groups
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
