import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, sessionUserId } from "@/lib/auth";

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const loggedIn = sessionUserId(request.cookies.get(SESSION_COOKIE)?.value) !== null;

  if (pathname === "/logout") return NextResponse.next();

  if (pathname === "/login") {
    if (loggedIn) return NextResponse.redirect(new URL("/", request.url));
    return NextResponse.next();
  }

  if (!loggedIn) {
    if (pathname.startsWith("/api/")) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
    return NextResponse.redirect(new URL("/login", request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
