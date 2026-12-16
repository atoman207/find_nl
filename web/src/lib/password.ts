import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

/** Format: scrypt$<salt hex>$<hash hex> (also written by scripts/seed-users.mjs). */
export function hashPassword(password: string) {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 64);
  return `scrypt$${salt.toString("hex")}$${hash.toString("hex")}`;
}

export function verifyPassword(password: string, stored: string) {
  const [scheme, saltHex, hashHex] = stored.split("$");
  if (scheme !== "scrypt" || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, "hex");
  const actual = scryptSync(password, Buffer.from(saltHex, "hex"), expected.length);
  return timingSafeEqual(actual, expected);
}

export const MIN_PASSWORD_LENGTH = 8;

export function passwordProblem(password: string, confirm?: string) {
  if (password.length < MIN_PASSWORD_LENGTH) return `The password needs at least ${MIN_PASSWORD_LENGTH} characters.`;
  if (password.length > 200) return "The password is too long.";
  if (confirm !== undefined && password !== confirm) return "The two passwords do not match.";
  return null;
}
