import type { Metadata } from "next";
import { logout } from "@/app/login/actions";
import { USER_EMAIL, USER_NAME } from "@/lib/auth";
import { listActivities, recordActivity } from "@/lib/activity";

export const metadata: Metadata = { title: "My page · Netherlands companies" };

const timeFormat = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
});

export default async function AccountPage() {
  await recordActivity("Opened My page");
  const activities = await listActivities();

  return (
    <main className="page-shell account-shell">
      <section className="panel account-card">
        <img src="/logo.svg" alt="" width={48} height={48} className="brand-logo account-logo" />
        <div>
          <h1>My page</h1>
          <p className="account-name">{USER_NAME}</p>
          <p className="text-sm text-muted">{USER_EMAIL}</p>
        </div>
        <form action={logout}>
          <button type="submit" className="btn-ghost">
            Log out
          </button>
        </form>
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
