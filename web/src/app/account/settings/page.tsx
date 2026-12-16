import type { Metadata } from "next";
import Link from "next/link";
import { AvatarForm, PasswordForm, UsernameForm } from "@/app/account/settings/settings-forms";
import { requireUser } from "@/lib/users";

export const metadata: Metadata = { title: "Profile settings · Netherlands companies" };

export default async function SettingsPage() {
  const user = await requireUser();
  return (
    <main className="page-shell account-shell">
      <Link href="/account" className="text-sm font-medium text-accent">
        My page
      </Link>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Profile settings</h1>
        <p className="text-sm text-muted">Signed in as {user.email}</p>
      </div>
      <AvatarForm name={user.username} avatarUrl={user.avatarUrl} />
      <UsernameForm username={user.username} />
      <PasswordForm />
    </main>
  );
}
