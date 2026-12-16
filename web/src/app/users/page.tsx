import type { Metadata } from "next";
import Link from "next/link";
import { MessageDetailsForm } from "@/components/message-details";
import { Avatar } from "@/components/avatar";
import { EMPTY_SENDER } from "@/lib/contact-form";
import { messageSummary } from "@/lib/message-template";
import { getSenderProfiles } from "@/lib/messages";
import { listUsers, requireUser, type User } from "@/lib/users";

export const metadata: Metadata = { title: "Users · Netherlands companies" };

export default async function UsersPage() {
  const current = await requireUser();
  const accounts: User[] = current.role === "admin" ? await listUsers() : [current];
  const profiles = await getSenderProfiles(accounts.map((account) => account.id));

  return (
    <main className="page-shell">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Users</h1>
        <p className="text-sm text-muted">
          Each account keeps its own details. Those details are entered into a company&apos;s contact form when that
          user sends a message.
          {current.role === "admin" ? (
            <>
              {" "}
              <Link href="/admin/users" className="font-medium text-accent hover:underline">
                Manage accounts
              </Link>
            </>
          ) : null}
        </p>
      </div>
      <div className="flex flex-col gap-4">
        {accounts.map((account) => {
          const template = profiles.get(account.id) ?? { ...EMPTY_SENDER };
          return (
            <details key={account.id} className="panel template-panel" open={account.id === current.id}>
              <summary>
                <span className="flex items-center gap-3">
                  <Avatar name={account.username} src={account.avatarUrl} size={34} />
                  <span>
                    <span className="text-xl font-semibold">
                      {account.username}
                      {account.id === current.id ? <span className="font-normal text-muted"> (you)</span> : null}
                    </span>
                    <span className="block text-sm text-muted">
                      {account.email} · {messageSummary(template)}
                    </span>
                  </span>
                </span>
                <span className="text-sm font-medium text-accent">Edit</span>
              </summary>
              <MessageDetailsForm userId={account.id} template={template} />
            </details>
          );
        })}
      </div>
    </main>
  );
}
