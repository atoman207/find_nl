import { NextResponse } from "next/server";
import { SESSION_COOKIE } from "@/lib/auth";

/** Ends the session, e.g. when the signed-in account was deleted. */
export async function GET(request: Request) {
  const response = NextResponse.redirect(new URL("/login", request.url));
  response.cookies.delete(SESSION_COOKIE);
  return response;
}
