"use server";

import { revalidatePath } from "next/cache";
import { recordActivity } from "@/lib/activity";
import type { SenderDetails } from "@/lib/contact-form";
import { saveSenderProfile } from "@/lib/messages";
import { requireUser } from "@/lib/users";

const LIMITS: Record<keyof SenderDetails, number> = {
  firstName: 80,
  lastName: 80,
  company: 120,
  email: 160,
  phone: 40,
  website: 200,
  subject: 200,
  message: 5000,
};

export async function saveTemplate(input: SenderDetails): Promise<{ ok: boolean; error: string; template: SenderDetails }> {
  const user = await requireUser();
  const template = Object.fromEntries(
    (Object.keys(LIMITS) as (keyof SenderDetails)[]).map((key) => [key, String(input?.[key] ?? "").trim().slice(0, LIMITS[key])]),
  ) as SenderDetails;
  if (template.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(template.email)) {
    return { ok: false, error: "Enter a valid email address.", template };
  }
  await saveSenderProfile(user.id, template);
  await recordActivity(user, "Saved message template").catch(() => {});
  revalidatePath("/");
  return { ok: true, error: "", template };
}
