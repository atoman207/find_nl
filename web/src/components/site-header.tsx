import Link from "next/link";
import { cookies } from "next/headers";
import { UserMenu } from "@/components/user-menu";
import { USER_NAME, SESSION_COOKIE, sessionMatches } from "@/lib/auth";

export async function SiteHeader() {
  const loggedIn = sessionMatches((await cookies()).get(SESSION_COOKIE)?.value);

  return (
    <header className="site-header">
      <div className="site-bar">
        <Link href="/" className="brand">
          <img src="/logo.svg" alt="" width={32} height={32} className="brand-logo" />
          Netherlands companies
        </Link>
        {loggedIn ? <UserMenu name={USER_NAME} /> : null}
      </div>
    </header>
  );
}
