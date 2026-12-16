import Link from "next/link";
import { formatCount } from "@/lib/format";
import type { UserSummary } from "@/lib/users";

const dateFormat = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short" });

/** Horizontal bar chart of delivered messages per account, administrators included. */
export function MessagesByUserChart({ users, currentUserId }: { users: UserSummary[]; currentUserId: string }) {
  const rows = [...users].sort((a, b) => b.sentCount - a.sentCount || a.username.localeCompare(b.username));
  const total = rows.reduce((sum, user) => sum + user.sentCount, 0);
  const max = Math.max(1, ...rows.map((user) => user.sentCount));

  return (
    <section className="panel user-chart" aria-labelledby="user-chart-title">
      <div>
        <h2 id="user-chart-title">Messages sent per user</h2>
        <p className="text-sm text-muted">
          {formatCount(total)} {total === 1 ? "message" : "messages"} delivered across {formatCount(rows.length)}{" "}
          {rows.length === 1 ? "account" : "accounts"}. Sent, submitted and
          manually sent messages count; failed attempts do not.
        </p>
      </div>

      <ol className="user-chart-rows">
        {rows.map((user) => {
          const ratio = user.sentCount / max;
          const name = user.id === currentUserId ? `${user.username} (you)` : user.username;
          const role = user.role === "admin" ? "Administrator" : "User";
          return (
            <li key={user.id}>
              <Link
                href={`/messages?user=${user.id}`}
                className="user-chart-row"
                aria-label={`${name}, ${role}: ${formatCount(user.sentCount)} messages sent`}
              >
                <span className="user-chart-label">
                  <span className="truncate">{name}</span>
                  {user.role === "admin" ? <span className="role-badge">Admin</span> : null}
                </span>
                <span className="user-chart-track">
                  {user.sentCount > 0 ? (
                    <span className="user-chart-bar" style={{ width: `calc((100% - 4rem) * ${ratio})` }} />
                  ) : null}
                  <span className="user-chart-value">{formatCount(user.sentCount)}</span>
                </span>
                <span className="user-chart-tip" aria-hidden="true">
                  <strong>{name}</strong>
                  <span>{role}</span>
                  <span>
                    {formatCount(user.sentCount)} {user.sentCount === 1 ? "message" : "messages"} sent
                  </span>
                  <span>Last: {user.lastSentAt ? dateFormat.format(new Date(user.lastSentAt)) : "–"}</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
