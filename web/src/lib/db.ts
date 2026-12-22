import pg from "pg";

const globalForPg = globalThis as unknown as { directoryPool?: pg.Pool };

const PROJECT_REF = "kctelquqpkuzaduinqgy";
/** Direct host is IPv6-only, so Vercel (IPv4) uses the pooler instead. */
const POOLER_HOST = "aws-1-eu-west-1.pooler.supabase.com";

export function isDatabaseBusy(error: unknown) {
  const text = error instanceof Error ? error.message : String(error);
  return /EMAXCONNSESSION|EMAXCONN|max clients reached|too many clients|remaining connection slots|timeout exceeded when trying to connect/i.test(
    text,
  );
}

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
    // Session mode (5432) pins one Postgres slot per client and this project is capped at 15.
    // Transaction mode (6543) returns the slot after each query, which is what serverless needs.
    const port = Number(process.env.SUPABASE_DB_PORT || (pooled && serverless ? 6543 : 5432));
    globalForPg.directoryPool = watchPool(
      withRetry(
        new pg.Pool({
          host,
          port,
          user: process.env.SUPABASE_DB_USER || (pooled ? `postgres.${PROJECT_REF}` : "postgres"),
          database: "postgres",
          password,
          ssl: { rejectUnauthorized: false },
          // One connection per serverless instance: a send can hold the function for up to 90 s, and
          // several instances used to fill the session pool. Parallel page queries wait their turn.
          max: serverless ? 1 : 10,
          idleTimeoutMillis: serverless ? 1_000 : 0,
          allowExitOnIdle: serverless,
          keepAlive: true,
          connectionTimeoutMillis: 10_000,
        }),
      ),
    );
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

function withRetry(pool: pg.Pool) {
  const query = pool.query.bind(pool);
  pool.query = ((...args: unknown[]) => {
    if (typeof args[args.length - 1] === "function") return query(...(args as Parameters<typeof query>));
    return retry(() => query(...(args as Parameters<typeof query>)) as unknown as Promise<unknown>);
  }) as typeof pool.query;
  return pool;
}

async function retry<T>(run: () => Promise<T>): Promise<T> {
  let last: unknown;
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      return await run();
    } catch (error) {
      last = error;
      if (!isDatabaseBusy(error) || attempt === 4) throw error;
      await new Promise((resolve) => setTimeout(resolve, 250 * 2 ** attempt));
    }
  }
  throw last;
}
