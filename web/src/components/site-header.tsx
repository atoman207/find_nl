import Link from "next/link";
import { UserMenu } from "@/components/user-menu";
import { getCurrentUser } from "@/lib/users";

export async function SiteHeader() {
  const user = await getCurrentUser();

  return (
    <header className="site-header">
      <div className="site-bar">
        <Link href="/" className="brand">
          <img src="/logo.svg" alt="" width={32} height={32} className="brand-logo" />
          Netherlands companies
        </Link>
        {user ? (
          <nav className="flex items-center gap-4">
            <Link href="/messages" className="header-link">
              Sent messages
            </Link>
            <UserMenu name={user.username} email={user.email} avatarUrl={user.avatarUrl} isAdmin={user.role === "admin"} />
          </nav>
        ) : null}
      </div>
    </header>
  );
}
