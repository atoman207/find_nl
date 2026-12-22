import { NextResponse } from "next/server";
import { recordActivity } from "@/lib/activity";
import { sendContactMessage } from "@/lib/contact-form";
import { getCompany, rememberContactPage } from "@/lib/data";
import { isDatabaseBusy } from "@/lib/db";
import { alreadySentError, claimSend, getDelivery, getSenderProfile, recordSend } from "@/lib/messages";
import { getCurrentUser } from "@/lib/users";

export const dynamic = "force-dynamic";
export const maxDuration = 90;

/** Sends the signed-in user's saved message to one company's contact form. */
export async function POST(request: Request) {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
    const body = (await request.json().catch(() => ({}))) as { companyId?: string; batchId?: string };
    const batchId = /^[0-9a-f-]{36}$/i.test(body.batchId ?? "") ? body.batchId! : crypto.randomUUID();
    const company = body.companyId ? await getCompany(body.companyId) : null;
    if (!company) return NextResponse.json({ error: "Company not found." }, { status: 404 });

    // A website receives one message: never send again once anyone has messaged this company or its website.
    const release = claimSend(company);
    if (!release) {
      return NextResponse.json({ error: "A message to this company's website is being sent right now." }, { status: 409 });
    }
    try {
      const delivery = await getDelivery(company);
      if (delivery) return NextResponse.json(alreadySentError(delivery), { status: 409 });
      return await send(company, user, batchId);
    } finally {
      release();
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "The database could not be reached.";
    if (isDatabaseBusy(error)) {
      return NextResponse.json(
        { error: "The database is busy. Wait a few seconds and retry this message." },
        { status: 503 },
      );
    }
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

async function send(
  company: NonNullable<Awaited<ReturnType<typeof getCompany>>>,
  user: NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>,
  batchId: string,
) {
  const sender = await getSenderProfile(user.id);
  const target = company.contact_url ?? company.website_url;
  const outcome = target
    ? await sendContactMessage(target, sender, company.name)
    : { status: "failed" as const, detail: "This company has no contact page or website.", filled: [], formUrl: null, platform: null, httpStatus: null };

  if (outcome.formUrl && outcome.platform) {
    const contactForm = /CAPTCHA/i.test(outcome.detail) ? "captcha" : "form";
    await rememberContactPage(company.id, outcome.formUrl, contactForm).catch(() => {});
  }

  const saved = await saveSend({ batchId, company, user, sender, outcome });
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

async function saveSend(input: Parameters<typeof recordSend>[0]) {
  let last: unknown;
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      return await recordSend(input);
    } catch (error) {
      last = error;
      if (!isDatabaseBusy(error) || attempt === 4) break;
      await new Promise((resolve) => setTimeout(resolve, 250 * 2 ** attempt));
    }
  }
  throw last instanceof Error ? last : new Error("The send result could not be saved.");
}
