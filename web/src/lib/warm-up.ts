import { getDirectoryCatalog, getDirectoryFacets, listCompanies } from "@/lib/data";
import { getPool } from "@/lib/db";
import { DEFAULT_PAGE_SIZE, parseCompanyQuery } from "@/lib/format";

/**
 * Runs once when the server starts (src/instrumentation.ts), without delaying it: opens database connections
 * (about 1.7 s each from here) and loads the directory's names and counts, so the first visitor does not wait.
 */
export function warmUp() {
  if (!process.env.SUPABASE_DB_PASSWORD) return;
  // Each Vercel instance used to open several pooler clients on startup. Session mode only allows 15.
  if (process.env.VERCEL) return;
  const pool = getPool();
  const connections = Math.min(6, pool.options.max ?? 6);
  Promise.all(Array.from({ length: connections }, () => pool.query("select 1")))
    .then(() => {
      const query = parseCompanyQuery({}, { pageSize: DEFAULT_PAGE_SIZE });
      return Promise.all([getDirectoryCatalog(), getDirectoryFacets(query), listCompanies(query, { withTotal: false })]);
    })
    .catch((error: unknown) => {
      console.warn(`warm-up skipped: ${error instanceof Error ? error.message : String(error)}`);
    });
}
