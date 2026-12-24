// Signed session cookie for email-link (and invite) sign-ins.
// Format: <userId>.<issuedAtMs>.<hmac>. Access is still re-checked against the
// database on every request (lib/auth/access.ts), so deactivating a user or
// removing their memberships takes effect immediately.
import { createHmac, timingSafeEqual } from "node:crypto";

export const SESSION_MAX_AGE_MS = 1000 * 60 * 60 * 24 * 30;

function secret(): string {
  const s = process.env.AUTH_SECRET;
  if (!s || s.length < 32) throw new Error("AUTH_SECRET (32+ characters) must be set for email sign-in.");
  return s;
}

const sign = (v: string) => createHmac("sha256", secret()).update(`session\n${v}`).digest("base64url");

export function createSessionToken(userId: string, now = Date.now()): string {
  const payload = `${userId}.${now}`;
  return `${payload}.${sign(payload)}`;
}

export function verifySessionToken(token: string | undefined, now = Date.now()): string | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [userId, iat, sig] = parts;
  let expected: Buffer;
  try {
    expected = Buffer.from(sign(`${userId}.${iat}`));
  } catch {
    return null;
  }
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  const age = now - Number(iat);
  if (!Number.isFinite(age) || age < 0 || age > SESSION_MAX_AGE_MS) return null;
  return userId;
}
