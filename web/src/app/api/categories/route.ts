import { NextResponse } from "next/server";
import { getDirectoryCatalog, listCategories } from "@/lib/data";
import { parseCompanyQuery } from "@/lib/format";

export const dynamic = "force-dynamic";

/** Regions, industries and the categories within the given filters (?region=PV28&industry=354200…). */
export async function GET(request: Request) {
  const query = parseCompanyQuery(new URL(request.url).searchParams);
  try {
    const [catalog, categories] = await Promise.all([getDirectoryCatalog(), listCategories(query)]);
    return NextResponse.json({
      regions: catalog.regions.map(({ cbs_key, name, level }) => ({ key: cbs_key, name, level })),
      industries: catalog.sections.map(({ cbs_key, title, section_letter }) => ({ key: cbs_key, title, letter: section_letter })),
      categories,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not retrieve categories.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
