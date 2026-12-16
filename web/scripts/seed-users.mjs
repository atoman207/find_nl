// Creates the starting accounts if they do not exist yet. Existing accounts (and changed passwords) are left alone.
// Usage: node --env-file=.env.local scripts/seed-users.mjs
import { randomBytes, scryptSync } from "node:crypto";
import pg from "pg";

const ACCOUNTS = [
  { email: "legendary@gmail.com", username: "legendary", role: "admin" },
  { email: "midas@gmail.com", username: "midas", role: "user" },
  { email: "d-fox@gmail.com", username: "d-fox", role: "user" },
  { email: "ryuka@gmail.com", username: "ryuka", role: "user" },
  { email: "simba@gmail.com", username: "simba", role: "user" },
  { email: "biztex@gmail.com", username: "biztex", role: "user" },
];
const STARTING_PASSWORD = "password123";

// Same format as src/lib/password.ts: scrypt$<salt hex>$<hash hex>
function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 64);
  return `scrypt$${salt.toString("hex")}$${hash.toString("hex")}`;
}

const client = new pg.Client({
  host: "db.kctelquqpkuzaduinqgy.supabase.co",
  port: 5432,
  user: "postgres",
  password: process.env.SUPABASE_DB_PASSWORD,
  database: "postgres",
  ssl: { rejectUnauthorized: false },
});
await client.connect();
for (const account of ACCOUNTS) {
  const { rowCount } = await client.query(
    `insert into users (email, username, password_hash, role) values ($1, $2, $3, $4)
     on conflict (email) do nothing`,
    [account.email, account.username, hashPassword(STARTING_PASSWORD), account.role],
  );
  console.log(`${rowCount ? "Created" : "Exists "} ${account.email} (${account.role})`);
}
// Activity recorded before accounts existed belongs to the original administrator.
const { rowCount } = await client.query(
  `update activities set user_id = (select id from users where email = 'legendary@gmail.com')
   where user_id is null and user_name = 'legendary'`,
);
if (rowCount) console.log(`Linked ${rowCount} earlier activities to legendary@gmail.com`);
await client.end();
