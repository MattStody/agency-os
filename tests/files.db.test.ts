// Client files (Google Drive): what each role can see and do, file-ID checks against
// the client's linked folders, RLS on the new tables, and delivery of approved finals.
// Runs against an in-memory Drive seeded with the demo tree.
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { DEMO_IDS } from "@/db/seed/data";
import { DEMO_REVIEW_IDS } from "@/db/seed/meta-ads";
import { setDriveForTests } from "@/lib/drive";
import { DEMO_DRIVE, seedDemoDrive } from "@/lib/drive/demo";
import { memoryDrive } from "@/lib/drive/memory";
import { withAccess } from "@/lib/db/scoped";
import { rowsOf } from "@/lib/db/types";
import { listNotifications } from "@/lib/notifications";
import { ForbiddenError, type Access } from "@/lib/permissions";
import { createAssetUpload, createItem, decide, registerAsset, sendForApproval } from "@/modules/approvals/service";
import { deliverPendingToDrive } from "@/modules/files/delivery";
import {
  createUpload,
  finishUpload,
  getDownloadUrl,
  getFilesPage,
  linkFolder,
  stageForApproval,
  unlinkFolder,
} from "@/modules/files/service";
import { decideVariant } from "@/modules/meta-ads/service";
import { createTestDb, demoAccess, restrictedTeamAccess, type TestDb } from "./helpers/db";

const { harbourline, northvale, escarpment } = DEMO_IDS.clients;
const H = DEMO_DRIVE.harbourline;
let t: TestDb;
let drive: ReturnType<typeof memoryDrive>;

const admin = () => demoAccess("admin");
const team = () => demoAccess("specialist");
const priya = () => demoAccess("harbourlineClient");

/** Finds a demo Drive item by name (the demo tree has unique names). */
const byName = (name: string) => {
  const it = Array.from(drive.items.values()).find((i) => i.name === name);
  if (!it) throw new Error(`no demo item ${name}`);
  return it.id;
};

async function rawCount(access: Access, table: string) {
  return withAccess(t.db, access, async (tx) => rowsOf<{ n: number }>(await tx.execute(sql.raw(`select count(*)::int as n from ${table}`)))[0].n);
}

beforeAll(async () => {
  t = await createTestDb();
});
beforeEach(() => {
  drive = memoryDrive();
  seedDemoDrive(drive);
  setDriveForTests(drive);
});
afterAll(async () => {
  setDriveForTests(undefined);
  await t.close();
});

describe("what clients see", () => {
  it("shows a client only the shared, approved and upload folders, never Drive links", async () => {
    const page = await getFilesPage(t.db, priya(), harbourline);
    expect(page.areas).toEqual(["shared", "approved", "inbox"]);
    expect(page.entries.map((e) => e.name)).toEqual(expect.arrayContaining(["Q1 campaign plan.pdf", "Reports"]));
    expect(page.entries.every((e) => e.driveUrl === null)).toBe(true);
    expect(page.link?.rootUrl).toBeNull();
    expect(page.accountEmail).toBeNull();
    // Asking for the whole folder falls back to the shared area.
    expect((await getFilesPage(t.db, priya(), harbourline, { area: "all" })).area).toBe("shared");
  });

  it("lets a client open subfolders of a shared area but not internal folders", async () => {
    const reports = await getFilesPage(t.db, priya(), harbourline, { area: "shared", folderId: byName("Reports") });
    expect(reports.path.map((p) => p.name)).toEqual(["Shared with you", "Reports"]);
    await expect(getFilesPage(t.db, priya(), harbourline, { area: "shared", folderId: byName("Internal working files") })).rejects.toBeInstanceOf(
      ForbiddenError
    );
  });

  it("downloads shared files but refuses internal and other clients' files", async () => {
    const url = await getDownloadUrl(t.db, priya(), harbourline, byName("Q1 campaign plan.pdf"));
    expect(url).toContain("drive-cache");
    const cached = Array.from(t.storage.objects.keys()).find((k) => k.startsWith(`clients/${harbourline}/drive-cache/`));
    expect(cached).toBeDefined();

    await expect(getDownloadUrl(t.db, priya(), harbourline, byName("Media plan draft (internal).pdf"))).rejects.toBeInstanceOf(ForbiddenError);
    await expect(getDownloadUrl(t.db, priya(), harbourline, byName("Content calendar - January.pdf"))).rejects.toBeInstanceOf(ForbiddenError);
    await expect(getDownloadUrl(t.db, priya(), escarpment, byName("Content calendar - January.pdf"))).rejects.toBeInstanceOf(ForbiddenError);
    await expect(getFilesPage(t.db, priya(), escarpment)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("refuses file IDs that aren't in Drive at all", async () => {
    await expect(getDownloadUrl(t.db, priya(), harbourline, "made-up-file-id")).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("what staff see", () => {
  it("staff can browse the whole client folder, with Drive links", async () => {
    const page = await getFilesPage(t.db, team(), harbourline, { area: "all" });
    expect(page.entries.map((e) => e.name)).toEqual(expect.arrayContaining(["Internal working files", "Shared with client", "From client", "Approved"]));
    expect(page.entries.every((e) => e.driveUrl)).toBe(true);
    expect(await getDownloadUrl(t.db, team(), harbourline, byName("Media plan draft (internal).pdf"))).toBeTruthy();
  });

  it("restricted staff can't reach clients they aren't assigned to", async () => {
    const restricted = restrictedTeamAccess([escarpment]);
    await expect(getFilesPage(t.db, restricted, harbourline)).rejects.toBeInstanceOf(ForbiddenError);
    expect((await getFilesPage(t.db, restricted, escarpment)).link?.rootName).toBe("Escarpment Brewing Co.");
  });

  it("can't use another client's file IDs through this client", async () => {
    await expect(getDownloadUrl(t.db, team(), harbourline, byName("Taproom shoot notes.pdf"))).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("linking folders", () => {
  it("only staff can link; linking creates the three subfolders", async () => {
    await expect(linkFolder(t.db, priya(), harbourline, { folder: H.root })).rejects.toBeInstanceOf(ForbiddenError);
    const res = await linkFolder(t.db, admin(), northvale, { folder: "https://drive.google.com/drive/folders/demo-northvale-root?usp=sharing" });
    expect(res.rootName).toBe("Northvale Credit Union");
    const kids = await drive.listChildren("demo-northvale-root");
    expect(kids.map((k) => k.name).sort()).toEqual(["Approved", "From client", "Shared with client"]);
    // Linking again reuses the folders rather than duplicating them.
    await linkFolder(t.db, admin(), northvale, { folder: "demo-northvale-root" });
    expect(await drive.listChildren("demo-northvale-root")).toHaveLength(3);
    await unlinkFolder(t.db, admin(), northvale);
    expect((await getFilesPage(t.db, admin(), northvale)).link).toBeNull();
  });

  it("rejects links the service account can't see, and files", async () => {
    await expect(linkFolder(t.db, admin(), northvale, { folder: "not-a-real-folder-id" })).rejects.toThrow(/can't see that folder/);
    await expect(linkFolder(t.db, admin(), northvale, { folder: byName("Logo pack.pdf") })).rejects.toThrow(/file, not a folder/);
    await expect(linkFolder(t.db, admin(), northvale, { folder: "hi" })).rejects.toThrow(/Paste the folder/);
  });

  it("RLS: clients read only their own link and can't write links", async () => {
    expect(await rawCount(priya(), "client_drive_folders")).toBe(1);
    expect(await rawCount(team(), "client_drive_folders")).toBeGreaterThanOrEqual(2);
    const err = await withAccess(t.db, priya(), (tx) =>
      tx.execute(sql`update client_drive_folders set root_name = 'x' where client_id = ${harbourline} returning client_id`)
    ).then(
      (r) => rowsOf(r).length,
      () => -1
    );
    expect(err).toBeLessThanOrEqual(0);
    const forge = (clientId: string, createdBy: string) =>
      withAccess(t.db, priya(), (tx) =>
        tx.execute(sql`insert into drive_deliveries (client_id, source_key, label, created_by) values (${clientId}, ${`forged:${clientId}:${createdBy}`}, 'x', ${createdBy})`)
      ).then(
        () => "ok",
        () => "denied"
      );
    expect(await forge(escarpment, DEMO_IDS.users.harbourlineClient)).toBe("denied");
    expect(await forge(harbourline, DEMO_IDS.users.admin)).toBe("denied");
    // Clients see only deliveries their own approvals queued.
    const others = await withAccess(t.db, priya(), async (tx) =>
      rowsOf<{ n: number }>(await tx.execute(sql`select count(*)::int as n from drive_deliveries where created_by is distinct from ${DEMO_IDS.users.harbourlineClient}`))
    );
    expect(others[0].n).toBe(0);
  });
});

describe("client uploads", () => {
  it("puts a client's upload in From client and tells the staff who linked the folder", async () => {
    const file = { name: "Brand guide.pdf", type: "application/pdf", size: 9 };
    const { key } = await createUpload(t.db, priya(), harbourline, file);
    expect(key.startsWith(`clients/${harbourline}/drive-uploads/`)).toBe(true);
    await t.storage.put(key, new TextEncoder().encode("%PDF-demo"), file.type);
    await finishUpload(t.db, priya(), harbourline, { ...file, key });

    const inbox = await drive.listChildren(H.inbox);
    expect(inbox.map((i) => i.name)).toContain("Brand guide.pdf");
    expect(t.storage.objects.has(key)).toBe(false);
    const adminInbox = await listNotifications(t.db, admin());
    expect(adminInbox[0].title).toMatch(/Priya Shah uploaded “Brand guide.pdf”/);
  });

  it("won't finish an upload staged for a different client", async () => {
    const file = { name: "x.pdf", type: "application/pdf", size: 3 };
    const { key } = await createUpload(t.db, team(), escarpment, file);
    await t.storage.put(key, new Uint8Array(3), file.type);
    await expect(finishUpload(t.db, priya(), harbourline, { ...file, key })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(createUpload(t.db, priya(), harbourline, { ...file, size: 500 * 1024 * 1024 })).rejects.toThrow(/up to 100 MB/);
  });
});

describe("approvals and Drive", () => {
  it("imports a Drive file into a clip and delivers the approved final to Approved", async () => {
    const video = drive.addFile(byName("Internal working files"), "Cut v1.mp4", "video/mp4", "fake-mp4-bytes");
    const item = await createItem(t.db, team(), harbourline, { type: "clip", title: "Drive import test" });

    await expect(stageForApproval(t.db, priya(), harbourline, item.id, video.id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(stageForApproval(t.db, team(), harbourline, item.id, byName("Logo pack.pdf"))).rejects.toThrow(/Pick an image/);
    await expect(stageForApproval(t.db, team(), harbourline, item.id, byName("Taproom shoot notes.pdf"))).rejects.toBeInstanceOf(ForbiddenError);

    const staged = await stageForApproval(t.db, team(), harbourline, item.id, video.id);
    await registerAsset(t.db, team(), harbourline, item.id, { key: staged.key, type: staged.type, size: staged.size, name: staged.name });
    await sendForApproval(t.db, team(), harbourline, item.id);
    await decide(t.db, priya(), harbourline, item.id, { decision: "approved" });

    const queued = rowsOf<{ status: string; created_by: string }>(
      await t.db.execute(sql`select status, created_by from drive_deliveries where source_key like 'approval_version:%' and label = 'Drive import test'`)
    );
    expect(queued).toEqual([{ status: "pending", created_by: DEMO_IDS.users.harbourlineClient }]);

    const res = await deliverPendingToDrive(t.db);
    expect(res.delivered).toBeGreaterThanOrEqual(1);
    const approved = await drive.listChildren(H.approved);
    expect(approved.map((a) => a.name)).toContain("Drive import test (v1).mp4");
    // Visible to the client in their Approved area.
    const page = await getFilesPage(t.db, priya(), harbourline, { area: "approved" });
    expect(page.entries.map((e) => e.name)).toContain("Drive import test (v1).mp4");
  });

  it("queues nothing for clients without a linked folder", async () => {
    const item = await createItem(t.db, team(), northvale, { type: "clip", title: "No folder" });
    const { key } = await createAssetUpload(t.db, team(), northvale, item.id, { name: "a.mp4", type: "video/mp4", size: 4 });
    await t.storage.put(key, new Uint8Array(4), "video/mp4");
    await registerAsset(t.db, team(), northvale, item.id, { key, type: "video/mp4", size: 4, name: "a.mp4" });
    await sendForApproval(t.db, team(), northvale, item.id);
    await decide(t.db, team(), northvale, item.id, { decision: "approved", onBehalfOf: "Sam Rivera" });
    const n = rowsOf<{ n: number }>(await t.db.execute(sql`select count(*)::int as n from drive_deliveries where label = 'No folder'`))[0].n;
    expect(n).toBe(0);
  });

  it("queues approved Meta ad variants; demo media is skipped, not failed", async () => {
    const v = rowsOf<{ id: string }>(
      await t.db.execute(sql`select id from ad_review_variants where review_id = ${DEMO_REVIEW_IDS.harbourline} and status <> 'approved' order by sort_order limit 1`)
    )[0];
    await decideVariant(t.db, priya(), harbourline, DEMO_REVIEW_IDS.harbourline, v.id, { decision: "approved" });
    await deliverPendingToDrive(t.db);
    const row = rowsOf<{ status: string }>(await t.db.execute(sql`select status from drive_deliveries where source_key like ${`ad_variant:%:${v.id}:%`}`))[0];
    expect(row.status).toBe("skipped");
  });

  it("without Drive connected, the page says so and nothing breaks", async () => {
    setDriveForTests(null);
    const page = await getFilesPage(t.db, priya(), harbourline);
    expect(page).toMatchObject({ connected: false, entries: [] });
    expect(await deliverPendingToDrive(t.db)).toEqual({ delivered: 0, failed: 0, skipped: 0 });
  });
});
