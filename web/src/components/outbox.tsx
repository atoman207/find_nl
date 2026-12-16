"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { templateProblems } from "@/lib/message-template";
import type { SenderDetails } from "@/lib/contact-form";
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
};

type OutboxState = {
  selected: Map<string, OutboxCompany>;
  toggle: (company: OutboxCompany, on?: boolean) => void;
  setMany: (companies: OutboxCompany[], on: boolean) => void;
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

export function OutboxProvider({ template: initialTemplate, children }: { template: SenderDetails; children: ReactNode }) {
  const selected = useSyncExternalStore(subscribeSelection, readSelection, () => EMPTY_SELECTION);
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
      for (const company of companies) {
        if (on) next.set(company.id, company);
        else next.delete(company.id);
      }
      return next;
    });
  }, []);
  const clear = useCallback(() => setSelected(() => new Map()), []);
  const openSend = useCallback(
    (companies?: OutboxCompany[]) => setSending(companies ?? [...selected.values()]),
    [selected],
  );

  const value = useMemo(
    () => ({ selected, toggle, setMany, clear, template, setTemplate, openSend }),
    [selected, toggle, setMany, clear, template, openSend],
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
  const { selected, setMany, clear, openSend } = useOutbox();
  const [loadingAll, setLoadingAll] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const onPage = pageCompanies.filter((company) => selected.has(company.id)).length;
  const pageAll = pageCompanies.length > 0 && onPage === pageCompanies.length;

  async function selectAllResults() {
    setLoadingAll(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(allHref);
      const data = (await response.json()) as {
        companies?: { id: string; name: string; contact_url: string | null; website_url: string | null; email: string | null }[];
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
        })),
        true,
      );
      if (data.total && data.total > data.companies.length) {
        setNotice(
          `Selected the first ${data.companies.length.toLocaleString("nl-NL")} of ${data.total.toLocaleString("nl-NL")}. ` +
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
          onChange={(event) => setMany(pageCompanies, event.target.checked)}
        />
        <span>Select all on this page ({pageCompanies.length})</span>
      </label>
      {total > pageCompanies.length ? (
        <button type="button" className="link-button" onClick={selectAllResults} disabled={loadingAll}>
          {loadingAll
            ? "Selecting…"
            : total > MAX_SELECT_ALL
              ? `Select first ${MAX_SELECT_ALL.toLocaleString("nl-NL")} of ${total.toLocaleString("nl-NL")} results`
              : `Select all ${total.toLocaleString("nl-NL")} results`}
        </button>
      ) : null}
      <span className="selection-count">
        {selected.size > 0 ? `${selected.size.toLocaleString("nl-NL")} selected` : "Nothing selected"}
      </span>
      {selected.size > 0 ? (
        <button type="button" className="link-button" onClick={clear}>
          Clear selection
        </button>
      ) : null}
      {error ? <span className="form-error">{error}</span> : null}
      {notice ? <span className="text-sm text-muted">{notice}</span> : null}
      <button type="button" className="btn ml-auto" disabled={selected.size === 0} onClick={() => openSend()}>
        Send message{selected.size > 0 ? ` (${selected.size.toLocaleString("nl-NL")})` : ""}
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
  const [contacted, setContacted] = useState<Record<string, { userName: string; at: string; count: number }> | null>(null);
  const [skipContacted, setSkipContacted] = useState(true);
  const [results, setResults] = useState<Record<string, Result>>({});
  const [openRow, setOpenRow] = useState<string | null>(null);
  const [copied, setCopied] = useState("");
  const batchId = useRef(newBatchId());
  const stopped = useRef(false);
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
      .then((data: { contacted?: Record<string, { userName: string; at: string; count: number }> }) => {
        if (!cancelled) setContacted(data.contacted ?? {});
      })
      .catch(() => !cancelled && setContacted({}));
    return () => {
      cancelled = true;
    };
  }, [companies]);

  const recipients = useMemo(
    () => (skipContacted && contacted ? companies.filter((company) => !contacted[company.id]) : companies),
    [companies, contacted, skipContacted],
  );
  const alreadyContacted = contacted ? companies.filter((company) => contacted[company.id]) : [];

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
    const queue = [...recipients];
    stopped.current = false;
    setResults(Object.fromEntries(queue.map((company) => [company.id, { state: "waiting" } as Result])));
    setPhase("sending");
    await Promise.all(
      Array.from({ length: Math.min(CONCURRENCY, queue.length) }, async () => {
        while (queue.length && !stopped.current) await sendOne(queue.shift()!);
      }),
    );
    setPhase("done");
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
  };
  const total = Object.keys(results).length;
  const sentList = companies.filter((company) => results[company.id]);
  // Failed rows first once everything is done, so they are easy to act on.
  const ordered =
    phase === "done"
      ? [...sentList].sort((a, b) => Number(results[b.id]?.status === "failed") - Number(results[a.id]?.status === "failed"))
      : sentList;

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
                <label className="select-box">
                  <input type="checkbox" checked={skipContacted} onChange={(event) => setSkipContacted(event.target.checked)} />
                  <span>
                    Skip {alreadyContacted.length} compan{alreadyContacted.length === 1 ? "y" : "ies"} that already received a message
                  </span>
                </label>
                <ul className="text-sm">
                  {alreadyContacted.slice(0, 8).map((company) => (
                    <li key={company.id}>
                      {company.name} — by {contacted[company.id].userName}, {dateTimeFormat.format(new Date(contacted[company.id].at))}
                    </li>
                  ))}
                  {alreadyContacted.length > 8 ? <li>…and {alreadyContacted.length - 8} more</li> : null}
                </ul>
              </div>
            ) : null}
            {recipients.some((company) => !company.contactUrl) ? (
              <p className="text-sm text-muted">
                {recipients.filter((company) => !company.contactUrl).length} of these have no known contact page; their homepage
                will be searched for a form.
              </p>
            ) : null}
            <p className="text-sm text-muted">
              Forms behind a CAPTCHA are not filled in automatically. They are listed as failed so you can send them by hand.
            </p>
          </div>
        ) : (
          <ol className="result-list">
            {ordered.map((company) => {
              const result = results[company.id];
              const failed = result.status === "failed" || result.status === "unconfirmed";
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
                              Retry automatically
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
              Send to {recipients.length} compan{recipients.length === 1 ? "y" : "ies"}
            </button>
          </>
        ) : phase === "done" ? (
          <>
            {counts.failed + counts.unconfirmed > 0 ? (
              <span className="mr-auto text-sm text-muted">Click a failed or unconfirmed row to retry or send it by hand.</span>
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
