import { NextResponse } from "next/server";
import { recordActivity } from "@/lib/activity";
import { personalise } from "@/lib/contact-form";
import { getCompany } from "@/lib/data";
import { alreadySentError, getDelivery, getSenderProfile, recordSend } from "@/lib/messages";
import { getCurrentUser } from "@/lib/users";

export const dynamic = "force-dynamic";

/** Records that the signed-in user sent the message to a company by hand. */
export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as { companyId?: string; batchId?: string; note?: string };
  const batchId = /^[0-9a-f-]{36}$/i.test(body.batchId ?? "") ? body.batchId! : crypto.randomUUID();
  const company = body.companyId ? await getCompany(body.companyId) : null;
  if (!company) return NextResponse.json({ error: "Company not found." }, { status: 404 });
  const delivery = await getDelivery(company.external_id);
  if (delivery) return NextResponse.json(alreadySentError(delivery), { status: 409 });

  const sender = await getSenderProfile(user.id);
  const note = String(body.note ?? "").trim().slice(0, 500);
  const saved = await recordSend({
    batchId,
    company,
    user,
    sender,
    outcome: {
      status: "manual",
      detail: note || "Sent by hand on the company's contact page.",
      filled: [
        { label: "Subject", name: "subject", kind: "subject", value: personalise(sender.subject, company.name) },
        { label: "Message", name: "message", kind: "message", value: personalise(sender.message, company.name) },
      ],
      formUrl: company.contact_url ?? company.website_url,
      platform: null,
      httpStatus: null,
    },
  });
  await recordActivity(user, "Marked a message as sent by hand", company.name).catch(() => {});
  return NextResponse.json({ id: saved.id, createdAt: saved.created_at, status: "manual", userName: user.username });
}
