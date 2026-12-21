// Passwordless sign-in: one-time links sent by email (sign-in requests and
// client invitations). Uses the owner connection on purpose — it runs before
// anyone is signed in. Only token hashes are stored.
import { createHash, randomBytes } from "node:crypto";
import { and, count, eq, gt, sql } from "drizzle-orm";
import { appUrl, defaultTransport, renderEmail, type EmailTransport } from "@/lib/email";
import { loginTokens, memberships, users } from "@/lib/db/schema";
import { rowsOf, type Db } from "@/lib/db/types";
import { provisionOnSignIn, type ProvisionConfig, type ProvisionResult } from "./access";

export const LOGIN_TTL_MS = 30 * 60_000;
export const INVITE_TTL_MS = 7 * 24 * 60 * 60_000;
const MAX_LINKS_PER_HOUR = 5;

export const hashToken = (raw: string) => createHash("sha256").update(raw).digest("hex");

const safeNext = (next?: string | null) => (next && next.startsWith("/") && !next.startsWith("//") ? next : "/");

/** App-relative URL of the confirm page for a raw token. */
export function magicLinkPath(raw: string, next?: string | null): string {
  const q = new URLSearchParams({ token: raw });
  const n = safeNext(next);
  if (n !== "/") q.set("next", n);
  return `/auth/magic?${q}`;
}

export async function issueToken(
  db: Db,
  opts: { email: string; userId: string | null; purpose: "login" | "invite"; ttlMs: number; now?: Date }
): Promise<string> {
  const raw = randomBytes(32).toString("base64url");
  const now = opts.now ?? new Date();
  await db.insert(loginTokens).values({
    tokenHash: hashToken(raw),
    email: opts.email.toLowerCase(),
    userId: opts.userId,
    purpose: opts.purpose,
    expiresAt: new Date(now.getTime() + opts.ttlMs),
    createdAt: now,
  });
  return raw;
}

/**
 * Emails a sign-in link if the address belongs to an active user with access,
 * or to the staff domain (they're provisioned on first use). Callers always
 * show the same "check your inbox" message, so this never reveals who has an
 * account. Rate-limited per address.
 */
export async function requestSignInLink(
  db: Db,
  rawEmail: string,
  opts: { next?: string | null; config: ProvisionConfig; transport?: EmailTransport; now?: Date }
): Promise<"sent" | "skipped"> {
  const email = rawEmail.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return "skipped";
  const now = opts.now ?? new Date();

  const [recent] = await db
    .select({ n: count() })
    .from(loginTokens)
    .where(and(eq(loginTokens.email, email), gt(loginTokens.createdAt, new Date(now.getTime() - 60 * 60_000))));
  if (Number(recent?.n ?? 0) >= MAX_LINKS_PER_HOUR) return "skipped";

  const [user] = await db.select().from(users).where(eq(users.email, email));
  let userId: string | null = null;
  if (user) {
    if (!user.isActive) return "skipped";
    const [m] = await db.select({ id: memberships.id }).from(memberships).where(eq(memberships.userId, user.id)).limit(1);
    if (!m) return "skipped";
    userId = user.id;
  } else if (!opts.config.allowedDomains.includes(email.split("@")[1] ?? "")) {
    return "skipped";
  }

  const raw = await issueToken(db, { email, userId, purpose: "login", ttlMs: LOGIN_TTL_MS, now });
  const { text, html } = renderEmail({
    title: "Your Boldly OS sign-in link",
    body: "Use this link to sign in. It works once and expires in 30 minutes.\n\nIf you didn't ask for it, you can ignore this email.",
    link: magicLinkPath(raw, opts.next),
    cta: "Sign in to Boldly OS",
  });
  await (opts.transport ?? defaultTransport()).send({ to: email, subject: "Your Boldly OS sign-in link", text, html });
  return "sent";
}

/** Redeems a link exactly once. On success the caller sets the session cookie. */
export async function consumeToken(
  db: Db,
  raw: string,
  config: ProvisionConfig,
  now: Date = new Date()
): Promise<ProvisionResult> {
  if (!raw || raw.length > 200) return { ok: false, reason: "That sign-in link isn't valid." };
  const claimed = rowsOf<{ email: string }>(
    await db.execute(sql`
      update login_tokens set used_at = ${now}
      where token_hash = ${hashToken(raw)} and used_at is null and expires_at > ${now}
      returning email`)
  );
  if (claimed.length === 0) {
    return { ok: false, reason: "That sign-in link has expired or was already used. Request a new one below." };
  }
  return provisionOnSignIn(db, { email: claimed[0].email }, config);
}

export { appUrl };
