// Meta Ad Approvals: draft privacy, publish snapshot, per-variant decisions.
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DEMO_IDS } from "@/db/seed/data";
import { DEMO_REVIEW_IDS } from "@/db/seed/meta-ads";
import { withAccess } from "@/lib/db/scoped";
import { rowsOf } from "@/lib/db/types";
import { listNotifications } from "@/lib/notifications";
import { ForbiddenError, type Access } from "@/lib/permissions";
import {
  addVariant,
  createMediaUpload,
  createReview,
  decideVariant,
  deleteVariant,
  getClientView,
  getEditorData,
  listReviews,
  publishReview,
  setVariantMedia,
  updateVariant,
} from "@/modules/meta-ads/service";
import { createTestDb, demoAccess, type TestDb } from "./helpers/db";

const { harbourline, escarpment, northvale } = DEMO_IDS.clients;
const R = DEMO_REVIEW_IDS;
let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(async () => {
  await t.close();
});

const team = () => demoAccess("specialist");
const priya = () => demoAccess("harbourlineClient");

async function raw(access: Access, q: string) {
  return withAccess(t.db, access, async (tx) => rowsOf<Record<string, unknown>>(await tx.execute(sql.raw(q))));
}

describe("visibility", () => {
  it("staff see drafts and published reviews across clients", async () => {
    const ids = (await listReviews(t.db, team())).map((r) => r.id);
    expect(ids).toEqual(expect.arrayContaining([R.harbourline, R.escarpment]));
  });

  it("a client user sees only their client's published reviews", async () => {
    const rows = await listReviews(t.db, priya());
    expect(rows.map((r) => r.id)).toEqual([R.harbourline]);
    expect(rows[0]).toMatchObject({ variantCount: 4, approved: 1, changes: 1 });
    await expect(listReviews(t.db, priya(), { clientId: escarpment })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("clients can never read draft variant rows, even with raw SQL", async () => {
    expect(await raw(priya(), "select * from ad_review_variants")).toHaveLength(0);
    expect((await raw(priya(), "select id from ad_reviews")).map((r) => r.id)).toEqual([R.harbourline]);
    await expect(getEditorData(t.db, priya(), harbourline, R.harbourline)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("unpublished edits stay private until Boldly publishes", async () => {
    const before = await getClientView(t.db, priya(), harbourline, R.harbourline);
    const target = before.variants[1];
    await updateVariant(t.db, team(), harbourline, R.harbourline, target.id, { headline: "SECRET DRAFT" });
    const editor = await getEditorData(t.db, team(), harbourline, R.harbourline);
    expect(editor.unpublished).toBe(true);
    const during = await getClientView(t.db, priya(), harbourline, R.harbourline);
    expect(during.variants[1].headline).toBe(target.headline);

    await publishReview(t.db, team(), harbourline, R.harbourline);
    const after = await getClientView(t.db, priya(), harbourline, R.harbourline);
    expect(after.variants[1].headline).toBe("SECRET DRAFT");
    expect((await getEditorData(t.db, team(), harbourline, R.harbourline)).unpublished).toBe(false);
    // Decisions made before the republish stay reflected via the snapshot status.
    expect(after.variants[0].status).toBe("approved");
  });

  it("a draft review is invisible to the client app and opens as not found", async () => {
    const draft = await createReview(t.db, team(), harbourline, { title: "Round 2", pageName: "Harbourline" });
    await expect(getClientView(t.db, priya(), harbourline, draft.id)).rejects.toThrow(/not found/);
  });
});

describe("decisions", () => {
  it("a client approves a published variant; Boldly is notified; the variant status follows", async () => {
    const view = await getClientView(t.db, priya(), harbourline, R.harbourline);
    const v = view.variants.find((x) => x.status === "draft")!;
    await expect(
      decideVariant(t.db, priya(), harbourline, R.harbourline, v.id, { decision: "changes_requested" })
    ).rejects.toThrow(/what needs to change/);
    await decideVariant(t.db, priya(), harbourline, R.harbourline, v.id, { decision: "approved", note: "Great" });
    const again = await getClientView(t.db, priya(), harbourline, R.harbourline);
    expect(again.variants.find((x) => x.id === v.id)?.status).toBe("approved");
    const editor = await getEditorData(t.db, team(), harbourline, R.harbourline);
    expect(editor.variants.find((x) => x.id === v.id)?.status).toBe("approved");
    expect((await listNotifications(t.db, team()))[0].title).toMatch(/Priya Shah approved/);
  });

  it("clients can't decide on variants that aren't published (app layer and RLS)", async () => {
    const extra = await addVariant(t.db, team(), harbourline, R.harbourline);
    await expect(
      decideVariant(t.db, priya(), harbourline, R.harbourline, extra.id, { decision: "approved" })
    ).rejects.toThrow(/isn't open for review/);
    await expect(
      withAccess(t.db, priya(), (tx) =>
        tx.execute(sql`insert into ad_review_decisions (review_id, variant_id, client_id, user_id, decision)
          values (${R.harbourline}, ${extra.id}, ${harbourline}, ${DEMO_IDS.users.harbourlineClient}, 'approved')`)
      )
    ).rejects.toThrow();
    await deleteVariant(t.db, team(), harbourline, R.harbourline, extra.id);
  });

  it("clients can't decide for another client or change variants directly", async () => {
    await expect(
      decideVariant(t.db, priya(), escarpment, R.escarpment, "60000000-0000-4000-8000-000000000201", { decision: "approved" })
    ).rejects.toBeInstanceOf(ForbiddenError);
    const res = await raw(priya(), `update ad_review_variants set status = 'approved' returning id`);
    expect(res).toHaveLength(0);
  });

  it("staff record decisions only on behalf of a named contact", async () => {
    const view = await getClientView(t.db, team(), harbourline, R.harbourline);
    const v = view.variants[2];
    await expect(
      decideVariant(t.db, team(), harbourline, R.harbourline, v.id, { decision: "approved" })
    ).rejects.toBeInstanceOf(ForbiddenError);
    await decideVariant(t.db, team(), harbourline, R.harbourline, v.id, { decision: "approved", onBehalfOf: "Dr. Marcus Bell" });
    const after = await getClientView(t.db, priya(), harbourline, R.harbourline);
    expect(after.decisions[0]).toMatchObject({ onBehalfOf: "Dr. Marcus Bell", userIsStaff: true });
  });
});

describe("editing", () => {
  it("uploads are bound to their review and variant", async () => {
    const editor = await getEditorData(t.db, team(), escarpment, R.escarpment);
    const v = editor.variants[0];
    const { key } = await createMediaUpload(t.db, team(), escarpment, R.escarpment, v.id, { name: "Story.png", type: "image/png", size: 100 });
    await t.storage.put(key, new Uint8Array(100), "image/png");
    const updated = await setVariantMedia(t.db, team(), escarpment, R.escarpment, v.id, { key, name: "Story.png", type: "image/png", w: 1080, h: 1920 });
    expect(updated).toMatchObject({ mediaW: 1080, mediaH: 1920, mediaSize: 100 });
    // Same key against another variant → refused.
    await expect(
      setVariantMedia(t.db, team(), escarpment, R.escarpment, editor.variants[1].id, { key, name: "Story.png", type: "image/png" })
    ).rejects.toBeInstanceOf(ForbiddenError);
    await expect(
      createMediaUpload(t.db, team(), northvale, R.escarpment, v.id, { name: "a.png", type: "image/png", size: 1 })
    ).rejects.toThrow(/not found/);
  });

  it("publishing needs at least one creative, and clients can't publish", async () => {
    const r = await createReview(t.db, team(), northvale, { title: "Empty", pageName: "Northvale" });
    await expect(publishReview(t.db, team(), northvale, r.id)).rejects.toThrow(/creative/);
    await expect(publishReview(t.db, priya(), harbourline, R.harbourline)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("a review always keeps at least one variant", async () => {
    const r = await createReview(t.db, team(), northvale, { title: "One", pageName: "Northvale" });
    const ed = await getEditorData(t.db, team(), northvale, r.id);
    await expect(deleteVariant(t.db, team(), northvale, r.id, ed.variants[0].id)).rejects.toThrow(/at least one/);
  });
});
