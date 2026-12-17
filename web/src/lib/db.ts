import pg from "pg";

const globalForPg = globalThis as unknown as { directoryPool?: pg.Pool };

const PROJECT_REF = "kctelquqpkuzaduinqgy";
/** Direct host is IPv6-only, so Vercel (IPv4) uses the session pooler instead. */
const POOLER_HOST = "aws-1-eu-west-1.pooler.supabase.com";

export function getPool() {
  if (typeof window !== "undefined") {
    throw new Error("Database access is server-only.");
  }
  const password = process.env.SUPABASE_DB_PASSWORD;
  if (!password) throw new Error("SUPABASE_DB_PASSWORD is not set.");
  if (!globalForPg.directoryPool) {
    const serverless = Boolean(process.env.VERCEL);
    const host = process.env.SUPABASE_DB_HOST || (serverless ? POOLER_HOST : `db.${PROJECT_REF}.supabase.co`);
    const pooled = host.includes("pooler.supabase.com");
    globalForPg.directoryPool = watchPool(new pg.Pool({
      host,
      port: Number(process.env.SUPABASE_DB_PORT || 5432),
      user: process.env.SUPABASE_DB_USER || (pooled ? `postgres.${PROJECT_REF}` : "postgres"),
      database: "postgres",
      password,
      ssl: { rejectUnauthorized: false },
      // The directory page runs its queries in parallel, so a few connections save whole round trips.
      max: serverless ? 3 : 10,
      // Opening a TLS connection to the database takes about 1.7 s from here: a long-running server keeps its
      // connections open; a serverless instance lets them go quickly.
      idleTimeoutMillis: serverless ? 10_000 : 0,
      keepAlive: true,
      connectionTimeoutMillis: 10_000,
    }));
  }
  return globalForPg.directoryPool;
}

function watchPool(pool: pg.Pool) {
  // A connection the network drops while idle is replaced on the next query. Without this listener the
  // pool's "error" event would stop the whole server.
  pool.on("error", (error) => {
    console.warn(`database connection closed: ${error.message}`);
  });
  return pool;
}
