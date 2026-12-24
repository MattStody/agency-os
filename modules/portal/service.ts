// Client portal: invite client contacts as users, resend invites, remove access.
// User/membership writes go through withAccess (RLS lets staff grant only
// client_user access to clients they can see). The one-time invite link is
// issued with the owner connection afterwards, like any sign-in token.
import { and, asc, eq, inArray, ne } from "drizzle-orm";
import { z } from "zod";
import { logActivity } from "@/lib/activity";
import { INVITE_TTL_MS, issueToken, magicLinkPath } from "@/lib/auth/magic-link";
import { clients, memberships, users } from "@/lib/db/schema";
import { withAccess } from "@/lib/db/scoped";
import type { Db } from "@/lib/db/types";
import { defaultTransport, renderEmail, type EmailTransport } from "@/lib/email";
import { assertCan, assertClientAccess, type Access } from "@/lib/permissions";

const MODULE = "portal";

export class PortalError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PortalError";
  }
}

export const inviteSchema = z.object({
  email: z.email("Enter a valid email.").transform((v) => v.trim().toLowerCase()),
  name: z.string().trim().max(120).optional(),
  title: z.string().trim().max(120).optional(),
});
export type PortalInviteInput = z.input<typeof inviteSchema>;

export interface PortalUser {
  userId: string;
  email: string;
  name: string | null;
  title: string | null;
  isActive: boolean;
  invitedAt: Date | null;
  lastSignInAt: Date | null;
  clientId: string;
  clientName: string;
  clientSlug: string;
}

export async function listPortalUsers(db: Db, access: Access, opts: { clientId?: string } = {}): Promise<PortalUser[]> {
  assertCan(access, "portal.manage");
  if (opts.clientId) assertClientAccess(access, opts.clientId);
  return withAccess(db, access, (tx) =>
    tx
      .select({
        userId: users.id,
        email: users.email,
        name: users.name,
        title: users.title,
        isActive: users.isActive,
        invitedAt: users.invitedAt,
        lastSignInAt: users.lastSignInAt,
        clientId: clients.id,
        clientName: clients.name,
        clientSlug: clients.slug,
      })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .innerJoin(clients, eq(clients.id, memberships.clientId))
      .where(and(eq(memberships.role, "client_user"), opts.clientId ? eq(memberships.clientId, opts.clientId) : undefined))
      .orderBy(asc(clients.name), asc(users.name), asc(users.email))
  );
}

async function sendInviteEmail(
  db: Db,
  opts: { userId: string; email: string; clientName: string; inviter: string; transport?: EmailTransport }
) {
  const raw = await issueToken(db, { email: opts.email, userId: opts.userId, purpose: "invite", ttlMs: INVITE_TTL_MS });
  const { text, html } = renderEmail({
    title: `You're invited to review ${opts.clientName}'s work with Boldly`,
    body:
      `${opts.inviter} at Boldly Media invited you to Boldly OS, where you can review, comment on and approve ` +
      `ads and videos for ${opts.clientName}.\n\nThis link signs you in and works for 7 days. After that, sign in any ` +
      `time with your email address — no password needed.`,
    link: magicLinkPath(raw),
    cta: "Open Boldly OS",
  });
  await (opts.transport ?? defaultTransport()).send({
    to: opts.email,
    subject: `Boldly Media invited you to review ${opts.clientName}'s work`,
    text,
    html,
  });
}

/** Gives a contact client-portal access to one client and emails them a sign-in link. */
export async function inviteClientUser(
  db: Db,
  access: Access,
  clientId: string,
  input: PortalInviteInput,
  opts: { transport?: EmailTransport } = {}
): Promise<{ userId: string; created: boolean; alreadyHadAccess: boolean }> {
  assertCan(access, "portal.manage");
  assertClientAccess(access, clientId);
  const data = inviteSchema.parse(input);

  const result = await withAccess(db, access, async (tx) => {
    const [client] = await tx.select({ id: clients.id, name: clients.name }).from(clients).where(eq(clients.id, clientId));
    if (!client) throw new PortalError("Client not found.");
    let [user] = await tx.select().from(users).where(eq(users.email, data.email));
    let created = false;
    if (user) {
      const staff = await tx
        .select({ id: memberships.id })
        .from(memberships)
        .where(and(eq(memberships.userId, user.id), ne(memberships.role, "client_user")));
      if (staff.length) throw new PortalError(`${data.email} is a Boldly team account, not a client.`);
      if (!user.isActive) throw new PortalError(`${data.email} has been deactivated. An admin can reactivate them under Team.`);
    } else {
      [user] = await tx
        .insert(users)
        .values({
          email: data.email,
          name: data.name || null,
          title: data.title || null,
          invitedAt: new Date(),
          invitedBy: access.userId,
        })
        .returning();
      created = true;
    }
    const [existing] = await tx
      .select({ id: memberships.id })
      .from(memberships)
      .where(and(eq(memberships.userId, user.id), eq(memberships.clientId, clientId), eq(memberships.role, "client_user")));
    if (!existing) await tx.insert(memberships).values({ userId: user.id, clientId, role: "client_user" });
    await logActivity(tx, access, {
      clientId,
      module: MODULE,
      action: existing ? "portal.reinvited" : "portal.invited",
      entityType: "user",
      entityId: user.id,
      summary: `${existing ? "Re-sent portal invite to" : "Invited"} ${user.name ?? user.email} to the client portal`,
    });
    return { user, clientName: client.name, created, alreadyHadAccess: !!existing };
  });

  await sendInviteEmail(db, {
    userId: result.user.id,
    email: result.user.email,
    clientName: result.clientName,
    inviter: access.name ?? "The Boldly team",
    transport: opts.transport,
  });
  return { userId: result.user.id, created: result.created, alreadyHadAccess: result.alreadyHadAccess };
}

/** Removes one client's portal access from a user (they keep access to any other clients). */
export async function removeClientUser(db: Db, access: Access, clientId: string, userId: string) {
  assertCan(access, "portal.manage");
  assertClientAccess(access, clientId);
  await withAccess(db, access, async (tx) => {
    const removed = await tx
      .delete(memberships)
      .where(and(eq(memberships.userId, userId), eq(memberships.clientId, clientId), eq(memberships.role, "client_user")))
      .returning({ id: memberships.id });
    if (removed.length === 0) throw new PortalError("That person doesn't have portal access to this client.");
    const [u] = await tx.select({ name: users.name, email: users.email }).from(users).where(eq(users.id, userId));
    await logActivity(tx, access, {
      clientId,
      module: MODULE,
      action: "portal.removed",
      entityType: "user",
      entityId: userId,
      summary: `Removed ${u?.name ?? u?.email ?? "a user"}'s client portal access`,
    });
  });
}

/** Emails of people with portal access to a client (to badge contacts in client settings). */
export async function portalEmailsForClient(db: Db, access: Access, clientId: string): Promise<string[]> {
  return (await listPortalUsers(db, access, { clientId })).map((u) => u.email);
}

export async function clientsForInvite(db: Db, access: Access) {
  assertCan(access, "portal.manage");
  return withAccess(db, access, (tx) =>
    tx
      .select({ id: clients.id, name: clients.name })
      .from(clients)
      .where(inArray(clients.status, ["active", "prospect", "paused"]))
      .orderBy(asc(clients.name))
  );
}
