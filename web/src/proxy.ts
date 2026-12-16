import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, sessionUserId } from "@/lib/auth";

function continueWithPath(request: NextRequest) {
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-pathname", request.nextUrl.pathname);
  return NextResponse.next({ request: { headers: requestHeaders } });
}

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const loggedIn = sessionUserId(request.cookies.get(SESSION_COOKIE)?.value) !== null;

  if (pathname === "/logout") return continueWithPath(request);

  if (pathname === "/login") {
    if (loggedIn) return NextResponse.redirect(new URL("/", request.url));
    return continueWithPath(request);
  }

  if (!loggedIn) {
    if (pathname.startsWith("/api/")) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
    return NextResponse.redirect(new URL("/login", request.url));
  }

  return continueWithPath(request);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
