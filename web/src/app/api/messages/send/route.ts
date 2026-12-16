import { NextResponse } from "next/server";
import { recordActivity } from "@/lib/activity";
import { sendContactMessage } from "@/lib/contact-form";
import { getCompany } from "@/lib/data";
import { getSenderProfile, recordSend } from "@/lib/messages";
import { getCurrentUser } from "@/lib/users";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Sends the signed-in user's saved message to one company's contact form. */
export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as { companyId?: string; batchId?: string };
  const batchId = /^[0-9a-f-]{36}$/i.test(body.batchId ?? "") ? body.batchId! : crypto.randomUUID();
  const company = body.companyId ? await getCompany(body.companyId) : null;
  if (!company) return NextResponse.json({ error: "Company not found." }, { status: 404 });

  const sender = await getSenderProfile(user.id);
  const target = company.contact_url ?? company.website_url;
  const outcome = target
    ? await sendContactMessage(target, sender, company.name)
    : { status: "failed" as const, detail: "This company has no contact page or website.", filled: [], formUrl: null, platform: null, httpStatus: null };

  const saved = await recordSend({ batchId, company, user, sender, outcome });
  await recordActivity(
    user,
    outcome.status === "failed" ? "Message failed" : "Sent a message",
    `${company.name}${outcome.status === "failed" ? ` · ${outcome.detail}` : ""}`,
  ).catch(() => {});

  return NextResponse.json({
    id: saved.id,
    createdAt: saved.created_at,
    companyId: company.id,
    status: outcome.status,
    detail: outcome.detail,
    formUrl: outcome.formUrl,
    platform: outcome.platform,
    filled: outcome.filled,
    userName: user.username,
  });
}
