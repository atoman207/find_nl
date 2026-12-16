"use server";

import { revalidatePath } from "next/cache";
import { recordActivity } from "@/lib/activity";
import type { SenderDetails } from "@/lib/contact-form";
import { saveSenderProfile } from "@/lib/messages";
import { getUserById, requireUser } from "@/lib/users";

const LIMITS: Record<keyof SenderDetails, number> = {
  firstName: 80,
  lastName: 80,
  company: 120,
  email: 160,
  phone: 40,
  website: 200,
  jobTitle: 120,
  address: 200,
  postcode: 20,
  city: 80,
  country: 80,
  subject: 200,
  message: 5000,
  additional: 5000,
};

export async function saveTemplate(
  userId: string,
  input: SenderDetails,
): Promise<{ ok: boolean; error: string; template: SenderDetails }> {
  const actor = await requireUser();
  const template = Object.fromEntries(
    (Object.keys(LIMITS) as (keyof SenderDetails)[]).map((key) => [key, String(input?.[key] ?? "").trim().slice(0, LIMITS[key])]),
  ) as SenderDetails;
  const target = await getUserById(userId);
  if (!target || (actor.id !== target.id && actor.role !== "admin")) {
    return { ok: false, error: "You can only edit message details for an account you manage.", template };
  }
  if (template.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(template.email)) {
    return { ok: false, error: "Enter a valid email address.", template };
  }
  await saveSenderProfile(target.id, template);
  await recordActivity(
    actor,
    actor.id === target.id ? "Saved message details" : `Saved message details for ${target.username}`,
  ).catch(() => {});
  revalidatePath("/users");
  revalidatePath("/");
  return { ok: true, error: "", template };
}
