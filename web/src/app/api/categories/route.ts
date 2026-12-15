import { NextResponse } from "next/server";
import { listIndustries, listRegionIndustries, listRegions, profileCounts } from "@/lib/data";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const [industries, regions, regionIndustries, counts] = await Promise.all([
      listIndustries(),
      listRegions(),
      listRegionIndustries(),
      profileCounts(),
    ]);
    return NextResponse.json({
      industries,
      regions,
      regionIndustries,
      profileCount: counts.total,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not retrieve categories.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
