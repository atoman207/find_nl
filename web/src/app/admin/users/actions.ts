"use server";

import { revalidatePath } from "next/cache";
import { recordActivity } from "@/lib/activity";
import { getPool } from "@/lib/db";
import { hashPassword, passwordProblem } from "@/lib/password";
import { forgetUser, getUserById, requireAdmin } from "@/lib/users";

export type AdminState = { ok: string; error: string };

export async function createUser(_state: AdminState, formData: FormData): Promise<AdminState> {
  const admin = await requireAdmin();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const username = String(formData.get("username") ?? "").trim() || email.split("@")[0];
  const password = String(formData.get("password") ?? "");
  const role = formData.get("role") === "admin" ? "admin" : "user";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: "", error: "Enter a valid email address." };
  if (username.length > 60) return { ok: "", error: "The username can have at most 60 characters." };
  const problem = passwordProblem(password);
  if (problem) return { ok: "", error: problem };
  const { rowCount } = await getPool().query(
    `insert into users (email, username, password_hash, role) values ($1, $2, $3, $4) on conflict (email) do nothing`,
    [email, username, hashPassword(password), role],
  );
  if (!rowCount) return { ok: "", error: `An account for ${email} already exists.` };
  await recordActivity(admin, "Added an account", `${email} (${role})`);
  revalidatePath("/admin/users");
  return { ok: `Account ${email} was created.`, error: "" };
}

export async function deleteUser(formData: FormData) {
  const admin = await requireAdmin();
  const id = String(formData.get("id") ?? "");
  if (id === admin.id) return;
  const target = await getUserById(id);
  if (!target) return;
  // Sent-message history keeps the sender's name and email after the account is gone.
  await getPool().query(`delete from users where id = $1`, [id]);
  forgetUser(id);
  await recordActivity(admin, "Deleted an account", target.email);
  revalidatePath("/admin/users");
}

export async function resetPassword(_state: AdminState, formData: FormData): Promise<AdminState> {
  const admin = await requireAdmin();
  const id = String(formData.get("id") ?? "");
  const password = String(formData.get("password") ?? "");
  const target = await getUserById(id);
  if (!target) return { ok: "", error: "That account no longer exists." };
  const problem = passwordProblem(password);
  if (problem) return { ok: "", error: problem };
  await getPool().query(`update users set password_hash = $2, updated_at = now() where id = $1`, [id, hashPassword(password)]);
  await recordActivity(admin, "Reset a password", target.email);
  return { ok: `New password set for ${target.email}.`, error: "" };
}

export async function changeRole(formData: FormData) {
  const admin = await requireAdmin();
  const id = String(formData.get("id") ?? "");
  const role = formData.get("role") === "admin" ? "admin" : "user";
  if (id === admin.id) return;
  const target = await getUserById(id);
  if (!target) return;
  await getPool().query(`update users set role = $2, updated_at = now() where id = $1`, [id, role]);
  forgetUser(id);
  await recordActivity(admin, "Changed a role", `${target.email} → ${role}`);
  revalidatePath("/admin/users");
}
