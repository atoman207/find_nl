import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { formatCount } from "@/lib/format";
import { listSends, sendCounts } from "@/lib/messages";
import { STATUS_LABEL, STATUS_TONE, dateTimeFormat } from "@/lib/send-status";
import { listUsers, requireUser } from "@/lib/users";

export const metadata: Metadata = { title: "Sent messages · Netherlands companies" };

const PAGE_SIZE = 50;
const STATUS_FILTERS = [
  ["", "All"],
  ["delivered", "Delivered"],
  ["sent", "Sent"],
  ["unconfirmed", "Not confirmed"],
  ["manual", "By hand"],
  ["failed", "Failed"],
] as const;

function param(value: string | string[] | undefined) {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

export default async function MessagesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const filter = {
    userId: /^[0-9a-f-]{36}$/i.test(param(params.user)) ? param(params.user) : "",
    status: param(params.status),
    q: param(params.q).trim().slice(0, 80),
    page: Math.max(1, Number.parseInt(param(params.page), 10) || 1),
    pageSize: PAGE_SIZE,
  };
  // The account check runs together with the queries: one database round trip.
  const [, { rows, total }, counts, users] = await Promise.all([requireUser(), listSends(filter), sendCounts(), listUsers()]);
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const href = (change: Partial<typeof filter>) => {
    const next = { ...filter, page: 1, ...change };
    const search = new URLSearchParams();
    if (next.userId) search.set("user", next.userId);
    if (next.status) search.set("status", next.status);
    if (next.q) search.set("q", next.q);
    if (next.page > 1) search.set("page", String(next.page));
    const value = search.toString();
    return value ? `/messages?${value}` : "/messages";
  };

  return (
    <main className="page-shell">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Sent messages</h1>
        <p className="text-sm text-muted">
          Every message sent from this site, by any account. {formatCount(counts.sent ?? 0)} sent ·{" "}
          {formatCount(counts.unconfirmed ?? 0)} not confirmed · {formatCount(counts.manual ?? 0)} by hand ·{" "}
          {formatCount(counts.failed ?? 0)} failed
        </p>
      </div>

      <Form action="/messages" scroll={false} className="flex flex-wrap items-center gap-2">
        <input name="q" defaultValue={filter.q} placeholder="Company name" className="field" />
        <select name="user" defaultValue={filter.userId} className="field">
          <option value="">All accounts</option>
          {users.map((user) => (
            <option key={user.id} value={user.id}>
              {user.username} ({user.email})
            </option>
          ))}
        </select>
        <select name="status" defaultValue={filter.status} className="field">
          {STATUS_FILTERS.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <button type="submit" className="btn">
          Apply
        </button>
      </Form>

      {rows.length > 0 ? (
        <div className="list-table">
          <table className="w-full min-w-[52rem] text-sm">
            <thead>
              <tr>
                <th>When</th>
                <th>Company</th>
                <th>Account</th>
                <th>Status</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((send) => (
                <tr key={send.id}>
                  <td className="whitespace-nowrap">
                    <Link href={`/messages/${send.id}`} className="font-medium text-accent hover:underline">
                      {dateTimeFormat.format(new Date(send.created_at))}
                    </Link>
                  </td>
                  <td className="font-semibold">
                    {send.company_id ? (
                      <Link href={`/bedrijf/${send.company_id}#messages`} className="hover:text-accent">
                        {send.company_name}
                      </Link>
                    ) : (
                      send.company_name
                    )}
                  </td>
                  <td>
                    {send.user_name}
                    <span className="block text-xs text-muted">{send.user_email}</span>
                  </td>
                  <td>
                    <span className={`status-pill tone-${STATUS_TONE[send.status]}`}>{STATUS_LABEL[send.status]}</span>
                  </td>
                  <td className="max-w-[28rem] text-muted">{send.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="panel px-4 py-8 text-center text-muted">No messages match these filters.</p>
      )}

      <nav className="flex items-center justify-between gap-3 text-sm">
        {filter.page > 1 ? (
          <Link href={href({ page: filter.page - 1 })} className="pager text-sm">
            Previous
          </Link>
        ) : (
          <span />
        )}
        <span className="text-muted">
          Page {filter.page} of {pageCount} · {formatCount(total)} messages
        </span>
        {filter.page < pageCount ? (
          <Link href={href({ page: filter.page + 1 })} className="pager text-sm">
            Next
          </Link>
        ) : (
          <span />
        )}
      </nav>
    </main>
  );
}
