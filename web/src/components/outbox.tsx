"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { templateProblems } from "@/lib/message-template";
import type { SenderDetails } from "@/lib/contact-form";
import { formatCount } from "@/lib/format";
import { STATUS_LABEL, STATUS_TONE, dateTimeFormat, personalise, type AnyStatus } from "@/lib/send-status";

/* ------------------------------------------------------------------ state */

/** Mirrors MAX_SELECT_ALL in lib/data.ts (that module is server-only). */
const MAX_SELECT_ALL = 5000;

export type OutboxCompany = {
  id: string;
  name: string;
  contactUrl: string | null;
  websiteUrl: string | null;
  email: string | null;
  /** Result of the last website check (form, captcha, none, no_page, unreachable), if known. */
  contactForm?: string | null;
};

/** Companies the last website check found cannot be messaged automatically, and why. */
const SET_ASIDE_REASON: Record<string, string> = {
  captcha: "The contact form has a CAPTCHA or anti-spam question.",
  none: "The contact page has no form the system can fill in.",
  no_page: "No contact page was found on the website.",
  unreachable: "The website could not be loaded at the last check.",
};

/** A selected company that (or whose website) already received a message. */
type Contacted = { userName: string; at: string; count: number; via?: string | null };

type OutboxState = {
  selected: Map<string, OutboxCompany>;
  toggle: (company: OutboxCompany, on?: boolean) => void;
  setMany: (companies: OutboxCompany[], on: boolean) => void;
  /** Replaces the whole selection. Used by "select all on this page" so the count matches that page. */
  replace: (companies: OutboxCompany[]) => void;
  clear: () => void;
  template: SenderDetails;
  setTemplate: (template: SenderDetails) => void;
  openSend: (companies?: OutboxCompany[]) => void;
};

const OutboxContext = createContext<OutboxState | null>(null);
const STORAGE_KEY = "nl-outbox-selection";

function useOutbox() {
  const value = useContext(OutboxContext);
  if (!value) throw new Error("Outbox components must be inside <OutboxProvider>.");
  return value;
}

// The selection lives in sessionStorage, so it survives paging and filtering within this browser tab.
const EMPTY_SELECTION = new Map<string, OutboxCompany>();
const selectionListeners = new Set<() => void>();
let selectionSnapshot: Map<string, OutboxCompany> | null = null;

function readSelection() {
  if (!selectionSnapshot) {
    try {
      const saved = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? "[]") as OutboxCompany[];
      selectionSnapshot = new Map(saved.map((company) => [company.id, company]));
    } catch {
      selectionSnapshot = new Map();
    }
  }
  return selectionSnapshot;
}

function setSelected(update: (current: Map<string, OutboxCompany>) => Map<string, OutboxCompany>) {
  selectionSnapshot = update(readSelection());
  sessionStorage.setItem(STORAGE_KEY, JSON.stringify([...selectionSnapshot.values()]));
  for (const listener of selectionListeners) listener();
}

function subscribeSelection(listener: () => void) {
  selectionListeners.add(listener);
  return () => {
    selectionListeners.delete(listener);
  };
}

/** False during server render and hydration, then true. Keeps the saved selection from changing the first paint. */
function useClient() {
  return useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
}

function uniqueCompanies(companies: OutboxCompany[]) {
  return [...new Map(companies.filter((company) => company.id).map((company) => [company.id, company])).values()];
}

export function clearOutboxSelection() {
  setSelected(() => new Map());
}

export function OutboxProvider({ template: initialTemplate, children }: { template: SenderDetails; children: ReactNode }) {
  const stored = useSyncExternalStore(subscribeSelection, readSelection, () => EMPTY_SELECTION);
  // The saved selection lives in this tab only. Reading it during hydration would not match the server HTML,
  // and React then paints the company list a second time.
  const selected = useClient() ? stored : EMPTY_SELECTION;
  const [template, setTemplate] = useState(initialTemplate);
  const [sending, setSending] = useState<OutboxCompany[] | null>(null);

  const toggle = useCallback((company: OutboxCompany, on?: boolean) => {
    setSelected((current) => {
      const next = new Map(current);
      if (on ?? !next.has(company.id)) next.set(company.id, company);
      else next.delete(company.id);
      return next;
    });
  }, []);
  const setMany = useCallback((companies: OutboxCompany[], on: boolean) => {
    setSelected((current) => {
      const next = new Map(current);
      for (const company of uniqueCompanies(companies)) {
        if (on) next.set(company.id, company);
        else next.delete(company.id);
      }
      return next;
    });
  }, []);
  const replace = useCallback((companies: OutboxCompany[]) => {
    setSelected(() => new Map(uniqueCompanies(companies).map((company) => [company.id, company])));
  }, []);
  const clear = useCallback(() => setSelected(() => new Map()), []);
  const openSend = useCallback(
    (companies?: OutboxCompany[]) => setSending(uniqueCompanies(companies ?? [...selected.values()])),
    [selected],
  );

  const value = useMemo(
    () => ({ selected, toggle, setMany, replace, clear, template, setTemplate, openSend }),
    [selected, toggle, setMany, replace, clear, template, openSend],
  );

  return (
    <OutboxContext.Provider value={value}>
      {children}
      {sending ? (
        <SendDialog
          companies={sending}
          template={template}
          onClose={(deliveredIds) => {
            setSending(null);
            if (deliveredIds.length) setMany(sending.filter((company) => deliveredIds.includes(company.id)), false);
          }}
        />
      ) : null}
    </OutboxContext.Provider>
  );
}

/* ------------------------------------------------------------------ selection */

export function SelectBox({ company, label }: { company: OutboxCompany; label?: string }) {
  const { selected, toggle } = useOutbox();
  const checked = selected.has(company.id);
  return (
    <label className={`select-box ${checked ? "is-checked" : ""}`} title={`Select ${company.name}`}>
      <input type="checkbox" checked={checked} onChange={(event) => toggle(company, event.target.checked)} />
      {label ? <span>{label}</span> : <span className="sr-only">Select {company.name}</span>}
    </label>
  );
}

export function SelectionBar({
  pageCompanies,
  total,
  allHref,
}: {
  pageCompanies: OutboxCompany[];
  total: number;
  /** /api/companies URL that returns every company matching the current filters. */
  allHref: string;
}) {
  const { selected, setMany, replace, clear, openSend } = useOutbox();
  const [loadingAll, setLoadingAll] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const pageList = uniqueCompanies(pageCompanies);
  const onPage = pageList.filter((company) => selected.has(company.id)).length;
  const pageAll = pageList.length > 0 && onPage === pageList.length;

  async function selectAllResults() {
    setLoadingAll(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(allHref);
      const data = (await response.json()) as {
        companies?: {
          id: string;
          name: string;
          contact_url: string | null;
          website_url: string | null;
          email: string | null;
          contact_form: string | null;
        }[];
        total?: number;
        limit?: number;
        error?: string;
      };
      if (!response.ok || !data.companies) throw new Error(data.error ?? "Could not load the companies.");
      setMany(
        data.companies.map((row) => ({
          id: row.id,
          name: row.name,
          contactUrl: row.contact_url,
          websiteUrl: row.website_url,
          email: row.email,
          contactForm: row.contact_form,
        })),
        true,
      );
      if (data.total && data.total > data.companies.length) {
        setNotice(
          `Selected the first ${formatCount(data.companies.length)} of ${formatCount(data.total)}. ` +
            "Narrow the search by region, industry, category or city to select the rest.",
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingAll(false);
    }
  }

  return (
    <div className="selection-bar">
      <label className="select-box">
        <input
          type="checkbox"
          checked={pageAll}
          ref={(input) => {
            if (input) input.indeterminate = onPage > 0 && !pageAll;
          }}
          onChange={(event) => (event.target.checked ? replace(pageList) : setMany(pageList, false))}
        />
        <span>Select all on this page ({pageList.length})</span>
      </label>
      {total > pageList.length ? (
        <button type="button" className="link-button" onClick={selectAllResults} disabled={loadingAll}>
          {loadingAll
            ? "Selecting…"
            : total > MAX_SELECT_ALL
              ? `Select first ${formatCount(MAX_SELECT_ALL)} of ${formatCount(total)} results`
              : `Select all ${formatCount(total)} results`}
        </button>
      ) : null}
      <span className="selection-count">
        {selected.size > 0 ? `${formatCount(selected.size)} selected` : "Nothing selected"}
      </span>
      {selected.size > 0 ? (
        <button type="button" className="link-button" onClick={clear}>
          Clear selection
        </button>
      ) : null}
      {error ? <span className="form-error">{error}</span> : null}
      {notice ? <span className="text-sm text-muted">{notice}</span> : null}
      <button type="button" className="btn ml-auto" disabled={selected.size === 0} onClick={() => openSend()}>
        Send message{selected.size > 0 ? ` (${formatCount(selected.size)})` : ""}
      </button>
    </div>
  );
}

/** A button that sends the message to one company, e.g. on its detail page. */
export function SendOneButton({ company }: { company: OutboxCompany }) {
  const { openSend } = useOutbox();
  return (
    <button type="button" className="btn" onClick={() => openSend([company])}>
      Send message
    </button>
  );
}

/* ------------------------------------------------------------------ sending */

type Result = {
  state: "waiting" | "sending" | "done";
  status?: AnyStatus;
  detail?: string;
  sendId?: string;
  formUrl?: string | null;
  at?: string;
  /** Not sent automatically because the website check says it would fail: send by hand. */
  setAside?: string;
};

const CONCURRENCY = 3;

function StatusPill({ status }: { status: AnyStatus }) {
  return <span className={`status-pill tone-${STATUS_TONE[status]}`}>{STATUS_LABEL[status]}</span>;
}

function SendDialog({
  companies,
  template,
  onClose,
}: {
  companies: OutboxCompany[];
  template: SenderDetails;
  onClose: (deliveredIds: string[]) => void;
}) {
  const router = useRouter();
  const [phase, setPhase] = useState<"confirm" | "sending" | "done">("confirm");
  const [contacted, setContacted] = useState<Record<string, Contacted> | null>(null);
  // Each selected company's website: companies on one site share its contact form and get one message.
  const [sites, setSites] = useState<Record<string, string>>({});
  const [skipUnsendable, setSkipUnsendable] = useState(true);
  const [results, setResults] = useState<Record<string, Result>>({});
  const [openRow, setOpenRow] = useState<string | null>(null);
  const [copied, setCopied] = useState("");
  const batchId = useRef(newBatchId());
  const stopped = useRef(false);
  const running = useRef(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const problems = templateProblems(template);

  useEffect(() => {
    dialogRef.current?.showModal();
    let cancelled = false;
    fetch("/api/messages/check", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ companyIds: companies.map((company) => company.id) }),
    })
      .then((response) => response.json())
      .then((data: { contacted?: Record<string, Contacted>; sites?: Record<string, string> }) => {
        if (cancelled) return;
        setSites(data.sites ?? {});
        setContacted(data.contacted ?? {});
      })
      .catch(() => !cancelled && setContacted({}));
    return () => {
      cancelled = true;
    };
  }, [companies]);

  // Companies whose website already received a message are always left out, and of several selected companies on one
  // website only the first is sent to: a site is never messaged twice.
  const { recipients, sameSite } = useMemo(() => {
    const fresh = contacted ? companies.filter((company) => !contacted[company.id]) : companies;
    const firstOnSite = new Map<string, OutboxCompany>();
    const kept: OutboxCompany[] = [];
    const skipped: { company: OutboxCompany; sentWith: OutboxCompany; site: string }[] = [];
    for (const company of fresh) {
      const site = sites[company.id];
      const first = site ? firstOnSite.get(site) : undefined;
      if (site && first) {
        skipped.push({ company, sentWith: first, site });
        continue;
      }
      if (site) firstOnSite.set(site, company);
      kept.push(company);
    }
    return { recipients: kept, sameSite: skipped };
  }, [companies, contacted, sites]);
  const alreadyContacted = contacted ? companies.filter((company) => contacted[company.id]) : [];
  const unsendable = recipients.filter((company) => company.contactForm && SET_ASIDE_REASON[company.contactForm]);
  const automatic = skipUnsendable ? recipients.filter((company) => !unsendable.includes(company)) : recipients;
  const reasonCounts = unsendable.reduce<Record<string, number>>((tally, company) => {
    tally[company.contactForm!] = (tally[company.contactForm!] ?? 0) + 1;
    return tally;
  }, {});

  const sendOne = useCallback(async (company: OutboxCompany) => {
    setResults((current) => ({ ...current, [company.id]: { state: "sending" } }));
    try {
      const response = await fetch("/api/messages/send", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ companyId: company.id, batchId: batchId.current }),
      });
      const data = (await response.json()) as {
        id?: string;
        status?: AnyStatus;
        detail?: string;
        error?: string;
        formUrl?: string | null;
        createdAt?: string;
      };
      if (!response.ok || !data.status) throw new Error(data.error ?? `The server answered ${response.status}.`);
      setResults((current) => ({
        ...current,
        [company.id]: { state: "done", status: data.status, detail: data.detail, sendId: data.id, formUrl: data.formUrl, at: data.createdAt },
      }));
    } catch (error) {
      setResults((current) => ({
        ...current,
        [company.id]: { state: "done", status: "failed", detail: error instanceof Error ? error.message : String(error) },
      }));
    }
  }, []);

  async function start() {
    if (running.current) return;
    const queue = uniqueCompanies(automatic);
    const aside = skipUnsendable ? uniqueCompanies(unsendable) : [];
    if (queue.length === 0 && aside.length === 0) return;
    running.current = true;
    stopped.current = false;
    setResults(
      Object.fromEntries([
        ...queue.map((company) => [company.id, { state: "waiting" } as Result]),
        ...aside.map((company) => [
          company.id,
          { state: "done", setAside: SET_ASIDE_REASON[company.contactForm!], detail: SET_ASIDE_REASON[company.contactForm!] } as Result,
        ]),
      ]),
    );
    setPhase("sending");
    try {
      await Promise.all(
        Array.from({ length: Math.min(CONCURRENCY, queue.length) }, async () => {
          while (queue.length && !stopped.current) await sendOne(queue.shift()!);
        }),
      );
    } finally {
      running.current = false;
      setPhase("done");
    }
  }

  async function retry(company: OutboxCompany) {
    setPhase("sending");
    await sendOne(company);
    setPhase("done");
  }

  async function markManual(company: OutboxCompany) {
    const response = await fetch("/api/messages/manual", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ companyId: company.id, batchId: batchId.current }),
    });
    const data = (await response.json()) as { id?: string; createdAt?: string; error?: string };
    if (!response.ok) return;
    setResults((current) => ({
      ...current,
      [company.id]: { state: "done", status: "manual", detail: "Sent by hand on the company's contact page.", sendId: data.id, at: data.createdAt },
    }));
    setOpenRow(null);
  }

  async function copy(text: string, what: string) {
    await navigator.clipboard.writeText(text).catch(() => {});
    setCopied(what);
    setTimeout(() => setCopied(""), 1500);
  }

  function close() {
    stopped.current = true;
    const delivered = Object.entries(results)
      .filter(([, result]) => result.status && result.status !== "failed")
      .map(([id]) => id);
    dialogRef.current?.close();
    if (phase !== "confirm") router.refresh();
    onClose(delivered);
  }

  const done = Object.values(results).filter((result) => result.state === "done");
  const counts = {
    sent: done.filter((result) => result.status === "sent" || result.status === "manual").length,
    unconfirmed: done.filter((result) => result.status === "unconfirmed").length,
    failed: done.filter((result) => result.status === "failed").length,
    byHand: done.filter((result) => result.setAside && !result.status).length,
  };
  const total = Object.keys(results).length;
  const sentList = companies.filter((company) => results[company.id]);
  // Failed rows first once everything is done, then the ones to send by hand, so they are easy to act on.
  const rank = (result: Result | undefined) =>
    result?.status === "failed" ? 2 : result?.setAside && !result.status ? 1 : 0;
  const ordered = phase === "done" ? [...sentList].sort((a, b) => rank(results[b.id]) - rank(results[a.id])) : sentList;

  return (
    <dialog
      ref={dialogRef}
      className="send-dialog"
      onCancel={(event) => {
        event.preventDefault();
        if (phase !== "sending") close();
      }}
    >
      <header className="send-dialog-head">
        <div>
          <h2 className="text-lg font-semibold">
            {phase === "confirm" ? "Send message" : phase === "sending" ? "Sending…" : "Send results"}
          </h2>
          {phase !== "confirm" ? (
            <p className="text-sm text-muted">
              {done.length} of {total} done · <span className="tone-text-ok">{counts.sent} sent</span> ·{" "}
              <span className="tone-text-warn">{counts.unconfirmed} not confirmed</span> ·{" "}
              <span className="tone-text-bad">{counts.failed} failed</span>
              {counts.byHand > 0 ? (
                <>
                  {" "}
                  · <span className="tone-text-warn">{counts.byHand} to send by hand</span>
                </>
              ) : null}
            </p>
          ) : (
            <p className="text-sm text-muted">
              {companies.length} selected compan{companies.length === 1 ? "y" : "ies"}
            </p>
          )}
        </div>
        {phase === "sending" ? (
          <button type="button" className="btn-ghost" onClick={() => (stopped.current = true)}>
            Stop after current
          </button>
        ) : (
          <button type="button" className="btn-ghost" onClick={close} aria-label="Close">
            Close
          </button>
        )}
      </header>

      {phase !== "confirm" ? (
        <div className="progress" aria-hidden="true">
          <span style={{ width: `${total ? (done.length / total) * 100 : 0}%` }} />
        </div>
      ) : null}

      <div className="send-dialog-body">
        {phase === "confirm" ? (
          <div className="flex flex-col gap-4">
            {problems.length > 0 ? (
              <p className="notice notice-bad">
                Your message is not ready: add {problems.join(", ")} on the <Link href="/users">Users</Link> page, then save it.
              </p>
            ) : (
              <div className="message-preview">
                <p className="text-xs uppercase tracking-wide text-muted">Preview for {companies[0]?.name}</p>
                <p className="text-sm">
                  <strong>From:</strong> {[template.firstName, template.lastName].filter(Boolean).join(" ")}
                  {template.company ? `, ${template.company}` : ""} &lt;{template.email}&gt;
                  {template.phone ? ` · ${template.phone}` : ""}
                </p>
                {template.subject ? (
                  <p className="text-sm">
                    <strong>Subject:</strong> {personalise(template.subject, companies[0]?.name ?? "")}
                  </p>
                ) : null}
                <pre className="message-text">{personalise(template.message, companies[0]?.name ?? "")}</pre>
              </div>
            )}
            {contacted === null ? (
              <p className="text-sm text-muted">Checking which companies were already contacted…</p>
            ) : alreadyContacted.length > 0 ? (
              <div className="notice notice-warn flex flex-col gap-2">
                <p className="text-sm font-semibold">
                  {alreadyContacted.length} compan{alreadyContacted.length === 1 ? "y has" : "ies have"} already received a message
                  and will be skipped. Messages are never sent twice.
                </p>
                <ul className="text-sm">
                  {alreadyContacted.slice(0, 8).map((company) => (
                    <li key={company.id}>
                      {company.name} — by {contacted[company.id].userName}, {dateTimeFormat.format(new Date(contacted[company.id].at))}
                      {contacted[company.id].via ? ` (same website, messaged for ${contacted[company.id].via})` : ""}
                    </li>
                  ))}
                  {alreadyContacted.length > 8 ? <li>…and {alreadyContacted.length - 8} more</li> : null}
                </ul>
              </div>
            ) : null}
            {sameSite.length > 0 ? (
              <div className="notice notice-warn flex flex-col gap-2">
                <p className="text-sm font-semibold">
                  {sameSite.length} selected compan{sameSite.length === 1 ? "y shares its" : "ies share their"} website with another
                  selected company and will be skipped. Each website gets one message.
                </p>
                <ul className="text-sm">
                  {sameSite.slice(0, 8).map(({ company, sentWith, site }) => (
                    <li key={company.id}>
                      {company.name} — {site}, sent with {sentWith.name}
                    </li>
                  ))}
                  {sameSite.length > 8 ? <li>…and {sameSite.length - 8} more</li> : null}
                </ul>
              </div>
            ) : null}
            {unsendable.length > 0 ? (
              <div className="notice notice-warn flex flex-col gap-2">
                <label className="select-box">
                  <input type="checkbox" checked={skipUnsendable} onChange={(event) => setSkipUnsendable(event.target.checked)} />
                  <span>
                    Set aside {unsendable.length} compan{unsendable.length === 1 ? "y" : "ies"} that the website check says cannot be
                    messaged automatically, and list them to send by hand
                  </span>
                </label>
                <ul className="text-sm">
                  {Object.entries(reasonCounts).map(([status, count]) => (
                    <li key={status}>
                      {count} — {SET_ASIDE_REASON[status]}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {automatic.some((company) => !company.contactUrl) ? (
              <p className="text-sm text-muted">
                {automatic.filter((company) => !company.contactUrl).length} of these have no known contact page; their homepage
                will be searched for a form.
              </p>
            ) : null}
            <p className="text-sm text-muted">
              Forms behind a CAPTCHA or an anti-spam question, and reservation forms, are never filled in automatically. They are
              listed so you can send them by hand.
            </p>
          </div>
        ) : (
          <ol className="result-list">
            {ordered.map((company) => {
              const result = results[company.id];
              const failed = result.status === "failed" || result.status === "unconfirmed" || Boolean(result.setAside && !result.status);
              const expanded = openRow === company.id;
              const target = result.formUrl ?? company.contactUrl ?? company.websiteUrl;
              const subject = personalise(template.subject, company.name);
              const message = personalise(template.message, company.name);
              return (
                <li key={company.id} className={expanded ? "is-open" : ""}>
                  <button
                    type="button"
                    className="result-row"
                    onClick={() => setOpenRow(expanded ? null : company.id)}
                    disabled={result.state !== "done"}
                    aria-expanded={expanded}
                  >
                    <span className="font-semibold">{company.name}</span>
                    <span className="result-detail">{result.state === "done" ? result.detail : ""}</span>
                    {result.state === "waiting" ? <span className="status-pill tone-idle">Waiting</span> : null}
                    {result.state === "sending" ? <span className="status-pill tone-idle spinner">Sending</span> : null}
                    {result.state === "done" && result.status ? <StatusPill status={result.status} /> : null}
                    {result.state === "done" && !result.status && result.setAside ? (
                      <span className="status-pill tone-warn">Send by hand</span>
                    ) : null}
                  </button>
                  {expanded ? (
                    <div className="result-actions">
                      {result.detail ? <p className="text-sm">{result.detail}</p> : null}
                      {failed ? (
                        <>
                          <p className="text-sm text-muted">
                            Send it by hand: open the contact page, paste the message, then mark it as sent.
                          </p>
                          <div className="flex flex-wrap gap-2">
                            <button type="button" className="btn" onClick={() => retry(company)} disabled={phase === "sending"}>
                              {result.setAside && !result.status ? "Try automatically anyway" : "Retry automatically"}
                            </button>
                            {target ? (
                              <a href={target} target="_blank" rel="noreferrer" className="btn-ghost inline-flex items-center">
                                Open contact page ↗
                              </a>
                            ) : null}
                            {subject ? (
                              <button type="button" className="btn-ghost" onClick={() => copy(subject, `${company.id}-s`)}>
                                {copied === `${company.id}-s` ? "Copied" : "Copy subject"}
                              </button>
                            ) : null}
                            <button type="button" className="btn-ghost" onClick={() => copy(message, `${company.id}-m`)}>
                              {copied === `${company.id}-m` ? "Copied" : "Copy message"}
                            </button>
                            {company.email ? (
                              <a
                                className="btn-ghost inline-flex items-center"
                                href={`mailto:${company.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(message)}`}
                              >
                                Email instead
                              </a>
                            ) : null}
                            <button type="button" className="btn-ghost" onClick={() => markManual(company)}>
                              Mark as sent by hand
                            </button>
                          </div>
                        </>
                      ) : null}
                      {result.sendId ? (
                        <Link href={`/messages/${result.sendId}`} className="text-sm font-medium text-accent" onClick={close}>
                          View what was sent →
                        </Link>
                      ) : null}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ol>
        )}
      </div>

      <footer className="send-dialog-foot">
        {phase === "confirm" ? (
          <>
            <button type="button" className="btn-ghost" onClick={close}>
              Cancel
            </button>
            <button
              type="button"
              className="btn"
              disabled={problems.length > 0 || contacted === null || recipients.length === 0}
              onClick={start}
            >
              {automatic.length > 0
                ? `Send to ${automatic.length} compan${automatic.length === 1 ? "y" : "ies"}`
                : "List them to send by hand"}
            </button>
          </>
        ) : phase === "done" ? (
          <>
            {counts.failed + counts.unconfirmed + counts.byHand > 0 ? (
              <span className="mr-auto text-sm text-muted">Click a row to retry it or send it by hand.</span>
            ) : null}
            <button type="button" className="btn" onClick={close}>
              Done
            </button>
          </>
        ) : null}
      </footer>
    </dialog>
  );
}

/** crypto.randomUUID exists only on https and localhost; fall back to getRandomValues elsewhere. */
function newBatchId() {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
