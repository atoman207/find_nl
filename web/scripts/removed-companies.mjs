// Companies removed by scripts/prune-companies.mjs are listed in public.companies_removed.
// The imports call this inside their transaction so a re-import does not bring those companies back.
export async function dropRemovedCompanies(client) {
  const { rows } = await client.query(`select to_regclass('public.companies_removed') is not null as present`);
  if (!rows[0].present) return;
  const result = await client.query(
    `delete from public.companies c using public.companies_removed r where r.external_id = c.external_id`,
  );
  if (result.rowCount) console.log(`skipped ${result.rowCount} companies that were removed earlier (companies_removed)`);
}
