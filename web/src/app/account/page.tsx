import type { Metadata } from "next";
import Link from "next/link";
import { logout } from "@/app/login/actions";
import { Avatar } from "@/components/avatar";
import { recordAndListActivities } from "@/lib/activity";
import { dateTimeFormat as timeFormat } from "@/lib/send-status";
import { currentUserId, requireUser } from "@/lib/users";

export const metadata: Metadata = { title: "My page · Netherlands companies" };

export default async function AccountPage() {
  // The account check, recording this visit and reading the activity list share one database round trip.
  const userId = await currentUserId();
  const [user, activities] = await Promise.all([
    requireUser(),
    userId ? recordAndListActivities(userId, "Opened My page") : [],
  ]);

  return (
    <main className="page-shell account-shell">
      <section className="panel account-card">
        <Avatar name={user.username} src={user.avatarUrl} size={56} />
        <div>
          <h1>My page</h1>
          <p className="account-name">
            {user.username}
            {user.role === "admin" ? <span className="role-badge">Administrator</span> : null}
          </p>
          <p className="text-sm text-muted">{user.email}</p>
        </div>
        <div className="account-actions">
          <Link href="/account/settings" className="btn-ghost inline-flex items-center">
            Profile settings
          </Link>
          {user.role === "admin" ? (
            <Link href="/admin/users" className="btn-ghost inline-flex items-center">
              Manage users
            </Link>
          ) : null}
          <form action={logout}>
            <button type="submit" className="btn-ghost">
              Log out
            </button>
          </form>
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-semibold">Activity history</h2>
        {activities.length > 0 ? (
          <ol className="activity-list">
            {activities.map((activity) => (
              <li key={activity.id}>
                <time dateTime={new Date(activity.created_at).toISOString()}>
                  {timeFormat.format(new Date(activity.created_at))}
                </time>
                <div>
                  <p className="font-semibold">{activity.action}</p>
                  {activity.detail ? <p className="text-sm text-muted">{activity.detail}</p> : null}
                </div>
              </li>
            ))}
          </ol>
        ) : (
          <p className="panel px-4 py-8 text-center text-muted">No activity yet.</p>
        )}
      </section>
    </main>
  );
}
