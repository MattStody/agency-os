// Copies approved finals into the client's Drive "Approved" folder.
//
// queueDelivery() runs inside the approval transaction (as whoever approved, client or
// staff) and only records what to copy. deliverPendingToDrive() is a system job on the
// owner connection, like notification emails: it reads the files from storage and
// uploads them as the service account. A Drive hiccup never blocks an approval, and the
// daily cron retries anything that failed.
import { and, eq, inArray, sql } from "drizzle-orm";
import { getDrive } from "@/lib/drive";
import { rowsOf, type Db } from "@/lib/db/types";
import type { Access } from "@/lib/permissions";
import { getStorage, DEMO_PREFIX } from "@/lib/storage";
import { approvalAssets, approvalItems, approvalVersions } from "@/modules/approvals/schema";
import { adReviews } from "@/modules/meta-ads/schema";
import { clientDriveFolders, driveDeliveries } from "./schema";

export type DeliverySource =
  | { kind: "approval_version"; versionId: string }
  | { kind: "ad_variant"; reviewId: string; variantId: string; mediaKey: string };

export function sourceKey(s: DeliverySource): string {
  return s.kind === "approval_version" ? `approval_version:${s.versionId}` : `ad_variant:${s.reviewId}:${s.variantId}:${s.mediaKey}`;
}

/** Records an approved final for delivery, if the client has a linked Drive folder. Idempotent per source. */
export async function queueDelivery(tx: Db, access: Access, clientId: string, source: DeliverySource, label: string): Promise<boolean> {
  const [link] = await tx.select({ id: clientDriveFolders.clientId }).from(clientDriveFolders).where(eq(clientDriveFolders.clientId, clientId));
  if (!link) return false;
  // No RETURNING: clients may queue a delivery (by approving) but can't read the queue.
  await tx
    .insert(driveDeliveries)
    .values({ clientId, sourceKey: sourceKey(source), label: label.slice(0, 200), createdBy: access.userId })
    .onConflictDoNothing({ target: driveDeliveries.sourceKey });
  return true;
}

export interface DriveDeliveryResult {
  delivered: number;
  failed: number;
  skipped: number;
}

const safeName = (s: string) => s.replace(/[\\/:*?"<>|]+/g, "-").replace(/\s+/g, " ").trim().slice(0, 150) || "File";
const extOf = (name: string | null, key: string) => (name?.match(/\.([A-Za-z0-9]{1,8})$/)?.[1] ?? key.match(/\.([a-z0-9]+)$/)?.[1] ?? "bin").toLowerCase();

interface FileToCopy {
  key: string;
  name: string;
  mimeType: string;
}

async function resolveFiles(db: Db, row: { sourceKey: string; label: string }): Promise<FileToCopy[] | null> {
  const [kind, ...parts] = row.sourceKey.split(":");
  if (kind === "approval_version") {
    const [versionId] = parts;
    const [v] = await db
      .select({ versionNo: approvalVersions.versionNo, title: approvalItems.title })
      .from(approvalVersions)
      .innerJoin(approvalItems, eq(approvalItems.id, approvalVersions.itemId))
      .where(eq(approvalVersions.id, versionId));
    if (!v) return null;
    const assets = await db.select().from(approvalAssets).where(eq(approvalAssets.versionId, versionId)).orderBy(approvalAssets.sortOrder);
    return assets.map((a, i) => ({
      key: a.storageKey,
      mimeType: a.mimeType,
      name: `${safeName(v.title)} (v${v.versionNo})${assets.length > 1 ? ` ${i + 1}` : ""}.${extOf(a.originalName, a.storageKey)}`,
    }));
  }
  if (kind === "ad_variant") {
    const [reviewId, variantId] = parts;
    const mediaKey = parts.slice(2).join(":");
    const [r] = await db.select().from(adReviews).where(eq(adReviews.id, reviewId));
    const variant = r?.publishedSnapshot?.variants.find((x) => x.id === variantId);
    if (!r || !variant?.media || variant.media.key !== mediaKey) return null;
    const mime = variant.media.type === "video" ? "video/mp4" : `image/${extOf(variant.media.name, mediaKey).replace("jpg", "jpeg")}`;
    return [
      {
        key: mediaKey,
        mimeType: mime,
        name: `${safeName(r.publishedSnapshot!.title)} - ${safeName(variant.name)}.${extOf(variant.media.name, mediaKey)}`,
      },
    ];
  }
  return null;
}

/** System job (owner connection). Safe to run concurrently: rows are claimed with SKIP LOCKED. */
export async function deliverPendingToDrive(db: Db, limit = 10): Promise<DriveDeliveryResult> {
  const result: DriveDeliveryResult = { delivered: 0, failed: 0, skipped: 0 };
  const drive = getDrive();
  if (!drive) return result;
  const claimed = rowsOf<{ id: string }>(
    await db.execute(sql`
      update drive_deliveries set status = 'sending', attempts = attempts + 1
      where id in (
        select id from drive_deliveries where status = 'pending'
        order by created_at limit ${limit}
        for update skip locked
      )
      returning id`)
  ).map((r) => r.id);
  if (claimed.length === 0) return result;

  const rows = await db
    .select({ d: driveDeliveries, approvedFolderId: clientDriveFolders.approvedFolderId })
    .from(driveDeliveries)
    .leftJoin(clientDriveFolders, eq(clientDriveFolders.clientId, driveDeliveries.clientId))
    .where(inArray(driveDeliveries.id, claimed));

  for (const { d, approvedFolderId } of rows) {
    const finish = (status: "done" | "failed" | "skipped", extra: Partial<typeof driveDeliveries.$inferInsert> = {}) =>
      db
        .update(driveDeliveries)
        .set({ status, ...extra })
        .where(and(eq(driveDeliveries.id, d.id), eq(driveDeliveries.status, "sending")));
    try {
      const files = await resolveFiles(db, d);
      if (!approvedFolderId || !files || files.length === 0 || files.every((f) => f.key.startsWith(DEMO_PREFIX))) {
        await finish("skipped", { lastError: !approvedFolderId ? "No linked Drive folder" : "Nothing to copy" });
        result.skipped++;
        continue;
      }
      const ids: string[] = [];
      for (const f of files.filter((x) => !x.key.startsWith(DEMO_PREFIX))) {
        const body = await getStorage().get(f.key);
        ids.push((await drive.upload(approvedFolderId, f.name, f.mimeType, body)).id);
      }
      await finish("done", { driveFileIds: ids, deliveredAt: new Date(), lastError: null });
      result.delivered++;
    } catch (e) {
      await finish("failed", { lastError: e instanceof Error ? e.message.slice(0, 500) : "unknown" });
      result.failed++;
    }
  }
  return result;
}

/** Re-queues stuck and recently failed deliveries (cron). Gives up after 5 attempts. */
export async function requeueDriveDeliveries(db: Db) {
  await db.execute(sql`
    update drive_deliveries set status = 'pending'
    where (status = 'sending' and created_at < now() - interval '15 minutes')
       or (status = 'failed' and attempts < 5)`);
}

/** Best-effort run right after an approval; the cron job retries anything left. */
export async function flushDeliveriesSoon(db: Db, budgetMs = 8000): Promise<void> {
  // Don't hold the user's request for a long upload: after the budget we return and the
  // copy carries on if the server stays up; if it doesn't, the cron job picks the row up.
  const run = deliverPendingToDrive(db).catch((e) => console.error("Drive delivery failed:", e));
  await Promise.race([run, new Promise((r) => setTimeout(r, budgetMs))]);
}
