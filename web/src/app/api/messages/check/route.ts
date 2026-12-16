import { NextResponse } from "next/server";
import { getPool } from "@/lib/db";
import { getSendSummaries } from "@/lib/messages";
import { getCurrentUser } from "@/lib/users";

export const dynamic = "force-dynamic";

/** For the given company ids: which were already contacted, by whom and when. */
export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as { companyIds?: unknown };
  const ids = Array.isArray(body.companyIds)
    ? body.companyIds.filter((id): id is string => typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id)).slice(0, 5000)
    : [];
  if (ids.length === 0) return NextResponse.json({ contacted: {} });
  const { rows } = await getPool().query<{ id: string; external_id: string }>(
    `select id::text, external_id from companies where id = any($1::uuid[])`,
    [ids],
  );
  const summaries = await getSendSummaries(rows.map((row) => row.external_id));
  const contacted: Record<string, { userName: string; at: string; count: number }> = {};
  for (const row of rows) {
    const delivered = summaries.get(row.external_id)?.delivered;
    if (delivered) contacted[row.id] = { userName: delivered.userName, at: new Date(delivered.at).toISOString(), count: delivered.count };
  }
  return NextResponse.json({ contacted });
}
