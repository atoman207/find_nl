"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { recordActivity } from "@/lib/activity";
import { SESSION_COOKIE, SESSION_MAX_AGE, sessionToken } from "@/lib/auth";
import { verifyPassword } from "@/lib/password";
import { getCurrentUser, getUserWithPassword } from "@/lib/users";

export type LoginState = { error: string; email?: string };

export async function login(_state: LoginState, formData: FormData): Promise<LoginState> {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");

  const found = email ? await getUserWithPassword(email) : null;
  if (!found || !verifyPassword(password, found.passwordHash)) {
    return { error: "Incorrect email or password.", email };
  }

  const jar = await cookies();
  jar.set(SESSION_COOKIE, sessionToken(found.user.id), {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: process.env.NODE_ENV === "production",
    maxAge: SESSION_MAX_AGE,
  });
  await recordActivity(found.user, "Signed in");
  redirect("/");
}

export async function logout() {
  const user = await getCurrentUser();
  if (user) await recordActivity(user, "Signed out");
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
  redirect("/login");
}
