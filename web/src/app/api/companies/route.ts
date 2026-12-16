import { NextResponse } from "next/server";
import { listAllCompanies, listCompanies } from "@/lib/data";
import { parseCompanyQuery } from "@/lib/format";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const query = parseCompanyQuery(new URL(request.url).searchParams);
  try {
    if (query.all) {
      const result = await listAllCompanies(query);
      return NextResponse.json({
        companies: result.companies,
        total: result.total,
        limit: result.limit,
        page: 1,
        pageSize: result.companies.length,
        pageCount: 1,
      });
    }
    const { summaries, total, ...result } = await listCompanies(query, { withTotal: true });
    const count = total ?? 0;
    return NextResponse.json({
      ...result,
      companies: result.companies.map((company) => ({ ...company, contacted: summaries.get(company.external_id)?.delivered ?? null })),
      total: count,
      pageCount: Math.max(1, Math.ceil(count / result.pageSize)),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not retrieve companies.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
