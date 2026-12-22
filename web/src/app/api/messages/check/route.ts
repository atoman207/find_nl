import { NextResponse } from "next/server";
import { getPool } from "@/lib/db";
import { DELIVERED } from "@/lib/messages";
import { getCurrentUser } from "@/lib/users";

export const dynamic = "force-dynamic";

type Contacted = { userName: string; at: string; count: number; via: string | null };

/**
 * For the given company ids: which were already contacted (the company itself, or another company on the same
 * website), by whom and when; and each company's website, so a selection sends one message per site.
 */
export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as { companyIds?: unknown };
  const ids = Array.isArray(body.companyIds)
    ? body.companyIds.filter((id): id is string => typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id)).slice(0, 5000)
    : [];
  if (ids.length === 0) return NextResponse.json({ contacted: {}, sites: {} });
  const { rows } = await getPool().query<{
    id: string;
    site_key: string | null;
    user_name: string | null;
    created_at: Date | null;
    total: number | null;
    via: string | null;
  }>(
    `select c.id::text, c.site_key, d.user_name, d.created_at, d.total::int,
            case when d.company_external_id <> c.external_id then d.company_name end as via
     from companies c
     left join lateral (
       select m.user_name, m.created_at, m.company_external_id, m.company_name, count(*) over () as total
       from message_sends m
       where (m.company_external_id = c.external_id or m.site_key = c.site_key) and m.status = any($2)
       order by m.created_at desc
       limit 1
     ) d on true
     where c.id = any($1::uuid[])`,
    [ids, DELIVERED],
  );
  const contacted: Record<string, Contacted> = {};
  const sites: Record<string, string> = {};
  for (const row of rows) {
    if (row.site_key) sites[row.id] = row.site_key;
    if (row.created_at) {
      contacted[row.id] = { userName: row.user_name ?? "", at: new Date(row.created_at).toISOString(), count: row.total ?? 1, via: row.via };
    }
  }
  return NextResponse.json({ contacted, sites });
}
