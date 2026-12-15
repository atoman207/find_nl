import { createHmac, timingSafeEqual } from "node:crypto";

export const USER_NAME = "legendary";
export const USER_EMAIL = "legendary@gmail.com";
const EMAIL = USER_EMAIL;
const PASSWORD = "password123";
const SECRET = "nl-find-company-session-v1";

export const SESSION_COOKIE = "nl_session";

function mac(value: string) {
  return createHmac("sha256", SECRET).update(value).digest();
}

export function sessionToken() {
  return createHmac("sha256", SECRET).update("session:v1").digest("hex");
}

export function credentialsMatch(email: string, password: string) {
  const emailOk = timingSafeEqual(mac(`email:${email.trim().toLowerCase()}`), mac(`email:${EMAIL}`));
  const passwordOk = timingSafeEqual(mac(`password:${password}`), mac(`password:${PASSWORD}`));
  return emailOk && passwordOk;
}

export function sessionMatches(value: string | undefined) {
  if (!value) return false;
  const expected = Buffer.from(sessionToken());
  const actual = Buffer.from(value);
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}
