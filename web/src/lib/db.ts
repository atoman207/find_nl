import pg from "pg";

const globalForPg = globalThis as unknown as { directoryPool?: pg.Pool };

export function getPool() {
  if (typeof window !== "undefined") {
    throw new Error("Database access is server-only.");
  }
  const password = process.env.SUPABASE_DB_PASSWORD;
  if (!password) throw new Error("SUPABASE_DB_PASSWORD is not set.");
  if (!globalForPg.directoryPool) {
    globalForPg.directoryPool = new pg.Pool({
      host: "db.kctelquqpkuzaduinqgy.supabase.co",
      port: 5432,
      user: "postgres",
      database: "postgres",
      password,
      ssl: { rejectUnauthorized: false },
      max: 5,
      idleTimeoutMillis: 20_000,
      connectionTimeoutMillis: 8_000,
    });
  }
  return globalForPg.directoryPool;
}
