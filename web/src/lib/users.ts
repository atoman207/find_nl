import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE, sessionUserId } from "@/lib/auth";
import { getPool } from "@/lib/db";

export type Role = "admin" | "user";

export type User = {
  id: string;
  email: string;
  username: string;
  role: Role;
  avatarUrl: string | null;
  createdAt: Date;
};

type UserRow = {
  id: string;
  email: string;
  username: string;
  role: Role;
  has_avatar: boolean;
  avatar_updated_at: Date | null;
  created_at: Date;
};

const USER_COLUMNS = `id::text, email, username, role, avatar is not null as has_avatar, avatar_updated_at, created_at`;

function toUser(row: UserRow): User {
  return {
    id: row.id,
    email: row.email,
    username: row.username,
    role: row.role,
    avatarUrl: row.has_avatar ? `/api/avatar/${row.id}?v=${new Date(row.avatar_updated_at ?? 0).getTime()}` : null,
    createdAt: row.created_at,
  };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Every page needs the signed-in account. The database is a long round trip away, so accounts are kept in memory
// for a short while; any change to an account calls forgetUser() so it shows at once on this server.
const USER_TTL_MS = 30_000;
const userCache = new Map<string, { at: number; user: Promise<User | null> }>();

/** Drops cached accounts (one, or all) after an account was changed, so the next page reads it fresh. */
export function forgetUser(id?: string) {
  if (id) userCache.delete(id);
  else userCache.clear();
}

export async function getUserById(id: string) {
  if (!UUID_RE.test(id)) return null;
  const cached = userCache.get(id);
  if (cached && Date.now() - cached.at < USER_TTL_MS) return cached.user;
  const user = getPool()
    .query<UserRow>(`select ${USER_COLUMNS} from users where id = $1`, [id])
    .then(({ rows }) => (rows[0] ? toUser(rows[0]) : null));
  userCache.set(id, { at: Date.now(), user });
  user.catch(() => userCache.delete(id));
  if (userCache.size > 500) userCache.delete(userCache.keys().next().value!);
  return user;
}

export async function getUserWithPassword(email: string) {
  const { rows } = await getPool().query<UserRow & { password_hash: string }>(
    `select ${USER_COLUMNS}, password_hash from users where email = $1`,
    [email.trim().toLowerCase()],
  );
  return rows[0] ? { user: toUser(rows[0]), passwordHash: rows[0].password_hash } : null;
}

export async function getPasswordHash(id: string) {
  const { rows } = await getPool().query<{ password_hash: string }>(`select password_hash from users where id = $1`, [id]);
  return rows[0]?.password_hash ?? null;
}

/**
 * The signed-in account's id, read from the signed session cookie without a database query, so a page can start
 * its own queries while the account is looked up. requireUser() still decides whether the page may be shown.
 */
export const currentUserId = cache(async (): Promise<string | null> => {
  return sessionUserId((await cookies()).get(SESSION_COOKIE)?.value);
});

/** The signed-in user, or null. Cached for the duration of one request. */
export const getCurrentUser = cache(async (): Promise<User | null> => {
  const id = await currentUserId();
  return id ? getUserById(id) : null;
});

/** The signed-in user; a session whose account was deleted is ended. */
export async function requireUser() {
  const user = await getCurrentUser();
  if (!user) redirect("/logout");
  return user;
}

export async function requireAdmin() {
  const user = await requireUser();
  if (user.role !== "admin") redirect("/");
  return user;
}

export type UserSummary = User & { sentCount: number; lastSentAt: Date | null };

export async function listUsers(): Promise<UserSummary[]> {
  const { rows } = await getPool().query<UserRow & { sent_count: number; last_sent_at: Date | null }>(
    `select u.id::text, u.email, u.username, u.role, u.avatar is not null as has_avatar, u.avatar_updated_at, u.created_at,
            count(m.id) filter (where m.status in ('sent', 'unconfirmed', 'manual'))::int as sent_count,
            max(m.created_at) as last_sent_at
     from users u
     left join message_sends m on m.user_id = u.id
     group by u.id
     order by u.role, u.created_at`,
  );
  return rows.map((row) => ({ ...toUser(row), sentCount: row.sent_count, lastSentAt: row.last_sent_at }));
}
