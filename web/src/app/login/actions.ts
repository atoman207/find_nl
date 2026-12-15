"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { recordActivity } from "@/lib/activity";
import { credentialsMatch, SESSION_COOKIE, sessionToken } from "@/lib/auth";

export type LoginState = { error: string };

export async function login(_state: LoginState, formData: FormData): Promise<LoginState> {
  const email = String(formData.get("email") ?? "");
  const password = String(formData.get("password") ?? "");

  if (!credentialsMatch(email, password)) {
    return { error: "Incorrect email or password." };
  }

  const jar = await cookies();
  jar.set(SESSION_COOKIE, sessionToken(), {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: process.env.NODE_ENV === "production",
    maxAge: 60 * 60 * 24 * 14,
  });
  await recordActivity("Signed in");
  redirect("/");
}

export async function logout() {
  await recordActivity("Signed out");
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
  redirect("/login");
}
