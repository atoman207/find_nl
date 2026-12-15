import Link from "next/link";
import { cookies } from "next/headers";
import { logout } from "@/app/login/actions";
import { SESSION_COOKIE, sessionMatches } from "@/lib/auth";

export async function SiteHeader() {
  const loggedIn = sessionMatches((await cookies()).get(SESSION_COOKIE)?.value);

  return (
    <header className="site-header">
      <div className="site-bar">
        <Link href="/" className="brand">
          <span className="brand-mark" aria-hidden="true">
            NL
          </span>
          Netherlands companies
        </Link>
        {loggedIn ? (
          <div className="header-actions">
            <span className="user-email">legendary@gmail.com</span>
            <form action={logout}>
              <button type="submit" className="btn-ghost">
                Sign out
              </button>
            </form>
          </div>
        ) : null}
      </div>
    </header>
  );
}
