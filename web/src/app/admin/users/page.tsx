import type { Metadata } from "next";
import Link from "next/link";
import { CreateUserForm, UserActions } from "@/app/admin/users/admin-forms";
import { AdminSendCharts } from "@/components/admin-send-charts";
import { Avatar } from "@/components/avatar";
import { formatCount } from "@/lib/format";
import { listSendDays } from "@/lib/messages";
import { dateTimeFormat } from "@/lib/send-status";
import { listUsers, requireAdmin } from "@/lib/users";

export const metadata: Metadata = { title: "Manage users · Netherlands companies" };

const dateFormat = dateTimeFormat;

export default async function AdminUsersPage() {
  const [admin, users, sendDays] = await Promise.all([requireAdmin(), listUsers(), listSendDays()]);

  return (
    <main className="page-shell">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Manage users</h1>
        <p className="text-sm text-muted">{formatCount(users.length)} accounts. Only administrators can see this page.</p>
      </div>

      <AdminSendCharts users={users} rows={sendDays} currentUserId={admin.id} />

      <CreateUserForm />

      <div className="list-table">
        <table className="w-full min-w-[56rem] text-sm">
          <thead>
            <tr>
              <th>Account</th>
              <th>Role</th>
              <th>Messages sent</th>
              <th>Last message</th>
              <th>Created</th>
              <th className="text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {users.map((user) => (
              <tr key={user.id}>
                <td>
                  <div className="flex items-center gap-3">
                    <Avatar name={user.username} src={user.avatarUrl} size={34} />
                    <div>
                      <p className="font-semibold">
                        {user.username}
                        {user.id === admin.id ? <span className="text-muted font-normal"> (you)</span> : null}
                      </p>
                      <p className="text-xs text-muted">{user.email}</p>
                    </div>
                  </div>
                </td>
                <td>{user.role === "admin" ? <span className="role-badge">Administrator</span> : "User"}</td>
                <td>
                  <Link href={`/messages?user=${user.id}`} className="font-medium text-accent hover:underline">
                    {formatCount(user.sentCount)}
                  </Link>
                </td>
                <td>{user.lastSentAt ? dateFormat.format(new Date(user.lastSentAt)) : "–"}</td>
                <td>{dateFormat.format(new Date(user.createdAt))}</td>
                <td>
                  <UserActions id={user.id} email={user.email} role={user.role} isSelf={user.id === admin.id} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </main>
  );
}
