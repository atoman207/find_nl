import { NextResponse } from "next/server";
import { createSupabase } from "@/lib/supabase";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const supabase = createSupabase();
    const [companies, industries, regions] = await Promise.all([
      supabase.from("companies").select("id", { count: "exact", head: true }),
      supabase.from("industries").select("cbs_key", { count: "exact", head: true }),
      supabase.from("regions").select("cbs_key", { count: "exact", head: true }),
    ]);
    const error = companies.error || industries.error || regions.error;
    if (error) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    }
    return NextResponse.json({
      ok: true,
      companies: companies.count ?? 0,
      industries: industries.count ?? 0,
      regions: regions.count ?? 0,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Health check failed.";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
