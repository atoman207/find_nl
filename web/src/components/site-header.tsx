import Link from "next/link";
import { headers } from "next/headers";
import { UserMenu } from "@/components/user-menu";
import { getCurrentUser } from "@/lib/users";

export async function SiteHeader() {
  const user = await getCurrentUser();
  const pathname = (await headers()).get("x-pathname") ?? "";

  return (
    <header className="site-header">
      <div className="site-bar">
        <Link href="/" className="brand">
          <img src="/logo.jpg" alt="" width={36} height={36} className="brand-logo" />
          <span className="brand-text">Netherlands companies</span>
        </Link>
        {user ? (
          <nav className="flex items-center gap-4">
            <Link href="/users" className="header-link" aria-current={pathname.startsWith("/users") ? "page" : undefined}>
              Users
            </Link>
            <Link href="/messages" className="header-link" aria-current={pathname.startsWith("/messages") ? "page" : undefined}>
              Sent messages
            </Link>
            <UserMenu name={user.username} email={user.email} avatarUrl={user.avatarUrl} isAdmin={user.role === "admin"} />
          </nav>
        ) : null}
      </div>
    </header>
  );
}
