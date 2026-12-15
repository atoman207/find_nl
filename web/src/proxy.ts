import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, sessionMatches } from "@/lib/auth";

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const loggedIn = sessionMatches(request.cookies.get(SESSION_COOKIE)?.value);

  if (pathname === "/login") {
    if (loggedIn) return NextResponse.redirect(new URL("/", request.url));
    return NextResponse.next();
  }

  if (!loggedIn) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
