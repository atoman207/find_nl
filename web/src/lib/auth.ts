import { createHmac, timingSafeEqual } from "node:crypto";

// Session cookies are signed, so the proxy can check them without the database.
// Whether the account still exists is checked on the server by getCurrentUser().
const SECRET = process.env.SESSION_SECRET || "nl-find-company-session-v2";
export const SESSION_COOKIE = "nl_session";
export const SESSION_MAX_AGE = 60 * 60 * 24 * 14;

function sign(value: string) {
  return createHmac("sha256", SECRET).update(value).digest("base64url");
}

export function sessionToken(userId: string) {
  const expires = Math.floor(Date.now() / 1000) + SESSION_MAX_AGE;
  const body = `${userId}.${expires}`;
  return `${body}.${sign(body)}`;
}

/** The user id in a valid, unexpired session cookie, or null. */
export function sessionUserId(value: string | undefined) {
  if (!value) return null;
  const parts = value.split(".");
  if (parts.length !== 3) return null;
  const [userId, expires, signature] = parts;
  const expected = Buffer.from(sign(`${userId}.${expires}`));
  const actual = Buffer.from(signature);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
  if (Number(expires) * 1000 < Date.now()) return null;
  return userId;
}
