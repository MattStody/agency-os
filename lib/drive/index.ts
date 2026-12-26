// Picks the Drive connection from env:
//   GOOGLE_SERVICE_ACCOUNT_KEY  → the real Boldly Shared Drive (service account)
//   DRIVE_DRIVER=memory          → in-memory demo Drive (local dev; never production)
//   neither                      → not connected; the Files module says so.
import { readFileSync } from "node:fs";
import path from "node:path";
import { googleDriver, parseServiceAccountKey } from "./google";
import { memoryDrive } from "./memory";
import { seedDemoDrive } from "./demo";
import { DriveError, type DriveDriver, type DriveItem } from "./types";

export { DriveError, FOLDER_MIME, type DriveDriver, type DriveItem, type DriveDownload } from "./types";

let override: DriveDriver | null | undefined;
let cached: DriveDriver | null | undefined;

export function getDrive(): DriveDriver | null {
  if (override !== undefined) return override;
  if (cached === undefined) {
    const key = process.env.GOOGLE_SERVICE_ACCOUNT_KEY;
    if (key) cached = googleDriver(parseServiceAccountKey(key));
    else if (process.env.DRIVE_DRIVER === "memory" && process.env.VERCEL_ENV !== "production") {
      const mem = memoryDrive();
      seedDemoDrive(mem, (name) => {
        try {
          return new Uint8Array(readFileSync(path.join(process.cwd(), "public", "demo-media", name)));
        } catch {
          return null;
        }
      });
      cached = mem;
    } else cached = null;
  }
  return cached;
}

/** Tests only. Pass undefined to go back to env-based selection. */
export function setDriveForTests(driver: DriveDriver | null | undefined) {
  override = driver;
  cached = undefined;
}

/**
 * Pulls a folder ID out of whatever was pasted: a Drive folder URL
 * (…/drive/folders/<id>, …/drive/u/0/folders/<id>, ?id=<id>) or a bare ID.
 */
export function parseFolderId(input: string): string | null {
  const s = input.trim();
  const m = s.match(/\/folders\/([A-Za-z0-9_-]{10,})/) ?? s.match(/[?&]id=([A-Za-z0-9_-]{10,})/);
  if (m) return m[1];
  return /^[A-Za-z0-9_-]{10,}$/.test(s) ? s : null;
}

/**
 * True if `itemId` sits inside one of `folderIds` (at any depth, up to `maxDepth` levels).
 * This is the gate for every download/import: an ID from the browser is never trusted on its own.
 */
export async function isWithin(drive: DriveDriver, itemId: string, folderIds: string[], maxDepth = 8): Promise<DriveItem | null> {
  const item = await drive.getItem(itemId);
  if (!item) return null;
  const targets = new Set(folderIds);
  let frontier = item.parents;
  for (let depth = 0; depth < maxDepth && frontier.length; depth++) {
    if (frontier.some((p) => targets.has(p))) return item;
    const next: string[] = [];
    for (const p of frontier) {
      const parent = await drive.getItem(p);
      if (parent) next.push(...parent.parents);
    }
    frontier = next;
  }
  return null;
}

export function isDriveError(e: unknown): e is DriveError {
  return e instanceof DriveError;
}
