// Client portal: email sign-in links, invitations and access removal.
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DEMO_IDS } from "@/db/seed/data";
import { loadAccess } from "@/lib/auth/access";
import { consumeToken, magicLinkPath, requestSignInLink } from "@/lib/auth/magic-link";
import { createSessionToken, verifySessionToken } from "@/lib/auth/session-token";
import { withAccess } from "@/lib/db/scoped";
import { rowsOf } from "@/lib/db/types";
import type { EmailMessage, EmailTransport } from "@/lib/email";
import { ForbiddenError } from "@/lib/permissions";
import { listQueue } from "@/modules/approvals/service";
import { inviteClientUser, listPortalUsers, removeClientUser } from "@/modules/portal/service";
import { createTestDb, demoAccess, restrictedTeamAccess, type TestDb } from "./helpers/db";

const { harbourline, northvale, escarpment } = DEMO_IDS.clients;
const config = { allowedDomains: ["boldlymedia.test"], bootstrapAdmins: [] as string[] };
let t: TestDb;
const inbox: EmailMessage[] = [];
const transport: EmailTransport = { name: "test", send: async (m) => void inbox.push(m) };
const lastToken = () => {
  const m = inbox.at(-1)!.text.match(/\/auth\/magic\?token=([A-Za-z0-9_-]+)/);
  return m![1];
};

beforeAll(async () => {
  process.env.AUTH_SECRET = "p".repeat(40);
  process.env.APP_URL = "https://os.example.test";
  t = await createTestDb();
});
afterAll(async () => {
  await t.close();
});

describe("email sign-in links", () => {
  it("sends a one-time link to a known user and signs them in once", async () => {
    expect(await requestSignInLink(t.db, "Priya.Shah@demo.harbourline.test", { config, transport, next: "/c/harbourline-dental" })).toBe("sent");
    const msg = inbox.at(-1)!;
    expect(msg.to).toBe("priya.shah@demo.harbourline.test");
    expect(msg.text).toContain("https://os.example.test/auth/magic?token=");
    expect(msg.text).toContain("next=%2Fc%2Fharbourline-dental");
    const token = lastToken();
    const first = await consumeToken(t.db, token, config);
    expect(first).toMatchObject({ ok: true, userId: DEMO_IDS.users.harbourlineClient });
    expect(await consumeToken(t.db, token, config)).toMatchObject({ ok: false });
  });

  it("never emails unknown outsiders, and stays silent about it", async () => {
    const before = inbox.length;
    expect(await requestSignInLink(t.db, "stranger@gmail.com", { config, transport })).toBe("skipped");
    expect(inbox.length).toBe(before);
  });

  it("provisions staff-domain emails as team members on first use", async () => {
    await requestSignInLink(t.db, "new.hire@boldlymedia.test", { config, transport });
    const res = await consumeToken(t.db, lastToken(), config);
    expect(res).toMatchObject({ ok: true, created: true });
    const access = await loadAccess(t.db, (res as { userId: string }).userId);
    expect(access).toMatchObject({ role: "team", clientIds: "all" });
  });

  it("rejects expired and made-up tokens", async () => {
    const past = new Date(Date.now() - 2 * 60 * 60_000);
    await requestSignInLink(t.db, "jordan.lee@demo.boldlyos.test", { config, transport, now: past });
    expect(await consumeToken(t.db, lastToken(), config)).toMatchObject({ ok: false });
    expect(await consumeToken(t.db, "not-a-real-token", config)).toMatchObject({ ok: false });
  });

  it("rate-limits requests per address", async () => {
    const results = [];
    for (let i = 0; i < 7; i++) results.push(await requestSignInLink(t.db, "alex.morgan@demo.boldlyos.test", { config, transport }));
    expect(results.filter((r) => r === "sent").length).toBe(5);
  });

  it("only stores token hashes", async () => {
    const rows = rowsOf<{ token_hash: string }>(await t.db.execute(sql`select token_hash from login_tokens limit 1`));
    expect(rows[0].token_hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("session cookies verify, and expire", () => {
    const tok = createSessionToken("u1");
    expect(verifySessionToken(tok)).toBe("u1");
    expect(verifySessionToken(tok.replace("u1", "u2"))).toBeNull();
    expect(verifySessionToken(createSessionToken("u1", Date.now() - 31 * 24 * 3600_000))).toBeNull();
  });

  it("builds safe links", () => {
    expect(magicLinkPath("abc", "//evil.com")).toBe("/auth/magic?token=abc");
  });
});

describe("client invitations", () => {
  it("a team member invites a contact; the contact sees only that client", async () => {
    const res = await inviteClientUser(t.db, demoAccess("specialist"), northvale, { email: "Elena.Fischer@demo.northvale.test", name: "Elena Fischer" }, { transport });
    expect(res).toMatchObject({ created: true, alreadyHadAccess: false });
    expect(inbox.at(-1)!.subject).toContain("Northvale Credit Union");
    const signIn = await consumeToken(t.db, lastToken(), config);
    expect(signIn.ok).toBe(true);
    const access = (await loadAccess(t.db, res.userId))!;
    expect(access).toMatchObject({ role: "client_user", clientIds: [northvale] });
    const queue = await listQueue(t.db, access);
    expect(queue.every((r) => r.clientId === northvale)).toBe(true);
  });

  it("re-inviting resends without duplicating access; a second client can be added", async () => {
    const again = await inviteClientUser(t.db, demoAccess("specialist"), northvale, { email: "elena.fischer@demo.northvale.test" }, { transport });
    expect(again).toMatchObject({ created: false, alreadyHadAccess: true });
    await inviteClientUser(t.db, demoAccess("admin"), escarpment, { email: "elena.fischer@demo.northvale.test" }, { transport });
    expect((await loadAccess(t.db, again.userId))!.clientIds).toEqual(expect.arrayContaining([northvale, escarpment]));
  });

  it("refuses staff emails, clients outside your scope, and client users", async () => {
    await expect(
      inviteClientUser(t.db, demoAccess("specialist"), harbourline, { email: "alex.morgan@demo.boldlyos.test" }, { transport })
    ).rejects.toThrow(/Boldly team account/);
    await expect(
      inviteClientUser(t.db, restrictedTeamAccess([northvale]), harbourline, { email: "x@demo.harbourline.test" }, { transport })
    ).rejects.toBeInstanceOf(ForbiddenError);
    await expect(
      inviteClientUser(t.db, demoAccess("harbourlineClient"), harbourline, { email: "friend@demo.harbourline.test" }, { transport })
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("RLS stops staff from granting staff roles or reaching other clients via the portal policies", async () => {
    await expect(
      withAccess(t.db, demoAccess("specialist"), (tx) =>
        tx.execute(sql`insert into memberships (user_id, client_id, role) values (${DEMO_IDS.users.harbourlineClient}, null, 'admin')`)
      )
    ).rejects.toThrow();
    await expect(
      withAccess(t.db, restrictedTeamAccess([northvale]), (tx) =>
        tx.execute(sql`insert into memberships (user_id, client_id, role) values (${DEMO_IDS.users.harbourlineClient}, ${escarpment}, 'client_user')`)
      )
    ).rejects.toThrow();
  });

  it("removing access takes effect immediately", async () => {
    const users = await listPortalUsers(t.db, demoAccess("admin"), { clientId: northvale });
    const elena = users.find((u) => u.email === "elena.fischer@demo.northvale.test")!;
    await removeClientUser(t.db, demoAccess("specialist"), northvale, elena.userId);
    expect((await loadAccess(t.db, elena.userId))!.clientIds).toEqual([escarpment]);
    await removeClientUser(t.db, demoAccess("admin"), escarpment, elena.userId);
    expect(await loadAccess(t.db, elena.userId)).toBeNull();
    // ...and a link requested now is refused.
    expect(await requestSignInLink(t.db, "elena.fischer@demo.northvale.test", { config, transport })).toBe("skipped");
  });
});
