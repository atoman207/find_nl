"use server";

import { revalidatePath } from "next/cache";
import { recordActivity } from "@/lib/activity";
import { getPool } from "@/lib/db";
import { hashPassword, passwordProblem, verifyPassword } from "@/lib/password";
import { forgetUser, getPasswordHash, requireUser } from "@/lib/users";

export type FormState = { ok: string; error: string };

const AVATAR_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];
const AVATAR_MAX_BYTES = 2 * 1024 * 1024;

export async function updateAvatar(_state: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (formData.get("remove") === "1") {
    await getPool().query(`update users set avatar = null, avatar_type = null, avatar_updated_at = now() where id = $1`, [user.id]);
    forgetUser(user.id);
    await recordActivity(user, "Removed avatar");
    revalidatePath("/", "layout");
    return { ok: "Your picture was removed.", error: "" };
  }
  const file = formData.get("avatar");
  if (!(file instanceof File) || file.size === 0) return { ok: "", error: "Choose a picture first." };
  if (!AVATAR_TYPES.includes(file.type)) return { ok: "", error: "Use a PNG, JPEG, WebP or GIF picture." };
  if (file.size > AVATAR_MAX_BYTES) return { ok: "", error: "The picture must be 2 MB or smaller." };
  const bytes = Buffer.from(await file.arrayBuffer());
  await getPool().query(
    `update users set avatar = $2, avatar_type = $3, avatar_updated_at = now(), updated_at = now() where id = $1`,
    [user.id, bytes, file.type],
  );
  forgetUser(user.id);
  await recordActivity(user, "Changed avatar");
  revalidatePath("/", "layout");
  return { ok: "Your picture was updated.", error: "" };
}

export async function updateUsername(_state: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const username = String(formData.get("username") ?? "").trim();
  if (!username) return { ok: "", error: "Enter a username." };
  if (username.length > 60) return { ok: "", error: "The username can have at most 60 characters." };
  await getPool().query(`update users set username = $2, updated_at = now() where id = $1`, [user.id, username]);
  forgetUser(user.id);
  await recordActivity({ ...user, username }, "Changed username", `${user.username} → ${username}`);
  revalidatePath("/", "layout");
  return { ok: "Your username was saved.", error: "" };
}

export async function updatePassword(_state: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const current = String(formData.get("current") ?? "");
  const next = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirm") ?? "");
  const stored = await getPasswordHash(user.id);
  if (!stored || !verifyPassword(current, stored)) return { ok: "", error: "Your current password is not correct." };
  const problem = passwordProblem(next, confirm);
  if (problem) return { ok: "", error: problem };
  await getPool().query(`update users set password_hash = $2, updated_at = now() where id = $1`, [user.id, hashPassword(next)]);
  await recordActivity(user, "Changed password");
  return { ok: "Your password was changed.", error: "" };
}
