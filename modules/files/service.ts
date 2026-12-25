// Client files: a window onto each client's folder in the Boldly Shared Drive.
// Every function: permission check → withAccess (RLS) for the folder link → Drive call
// as the service account → activity / notifications. File IDs from the browser are
// never trusted: each is checked to sit inside a folder this user may see.
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { logActivity } from "@/lib/activity";
import { clients } from "@/lib/db/schema";
import { withAccess } from "@/lib/db/scoped";
import type { Db } from "@/lib/db/types";
import { getDrive, isWithin, parseFolderId, type DriveDriver, type DriveItem } from "@/lib/drive";
import { SUBFOLDERS } from "@/lib/drive/demo";
import { notify } from "@/lib/notifications";
import { assertCan, assertClientAccess, can, ForbiddenError, type Access } from "@/lib/permissions";
import { getStorage } from "@/lib/storage";
import type { UploadTarget } from "@/lib/storage/types";
import * as approvals from "@/modules/approvals/service";
import { IMAGE_TYPES, VIDEO_TYPES } from "@/modules/approvals/validation";
import * as metaAds from "@/modules/meta-ads/service";
import { MEDIA_TYPES } from "@/modules/meta-ads/validation";
import { clientDriveFolders, type ClientDriveFolders } from "./schema";

const MODULE = "files";
export const MAX_CLIENT_UPLOAD_BYTES = 100 * 1024 * 1024;
/** Files pulled from Drive pass through the server, so keep them to a size it can hold. */
export const MAX_IMPORT_BYTES = 200 * 1024 * 1024;

export class FilesError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FilesError";
  }
}

export type FileArea = "shared" | "inbox" | "approved" | "all";
export const AREA_LABELS: Record<FileArea, { staff: string; client: string }> = {
  shared: { staff: SUBFOLDERS.shared, client: "Shared with you" },
  inbox: { staff: SUBFOLDERS.inbox, client: "Your uploads" },
  approved: { staff: SUBFOLDERS.approved, client: "Approved" },
  all: { staff: "Whole folder", client: "Whole folder" },
};

function requireDrive(): DriveDriver {
  const d = getDrive();
  if (!d) throw new FilesError("Google Drive isn't connected yet. An admin needs to add the Drive service account key.");
  return d;
}

async function loadLink(db: Db, access: Access, clientId: string): Promise<ClientDriveFolders | null> {
  return withAccess(db, access, async (tx) => {
    const [row] = await tx.select().from(clientDriveFolders).where(eq(clientDriveFolders.clientId, clientId));
    return row ?? null;
  });
}

async function requireLink(db: Db, access: Access, clientId: string) {
  const link = await loadLink(db, access, clientId);
  if (!link) throw new FilesError("This client doesn't have a Drive folder linked yet.");
  return link;
}

function areaFolder(link: ClientDriveFolders, area: FileArea): string {
  return { shared: link.sharedFolderId, inbox: link.inboxFolderId, approved: link.approvedFolderId, all: link.rootFolderId }[area];
}

/** The folders this user may browse and download from. Clients never get the whole root. */
function visibleRoots(access: Access, link: ClientDriveFolders): string[] {
  return can(access, "files.manage") ? [link.rootFolderId] : [link.sharedFolderId, link.inboxFolderId, link.approvedFolderId];
}

function areasFor(access: Access): FileArea[] {
  return can(access, "files.manage") ? ["shared", "inbox", "approved", "all"] : ["shared", "approved", "inbox"];
}

// ------------------------------------------------------------------ reads

export interface FileEntry {
  id: string;
  name: string;
  isFolder: boolean;
  mimeType: string;
  size: number | null;
  modifiedTime: string | null;
  /** Staff only: open in Google Drive. */
  driveUrl: string | null;
}

export interface FilesPage {
  connected: boolean;
  accountEmail: string | null;
  link: { rootName: string; rootUrl: string | null; linkedAt: Date } | null;
  areas: FileArea[];
  area: FileArea;
  /** Breadcrumb inside the area, area folder first. */
  path: { id: string; name: string }[];
  entries: FileEntry[];
  canUpload: boolean;
  canManage: boolean;
}

const toEntry = (staff: boolean) => (i: DriveItem): FileEntry => ({
  id: i.id,
  name: i.name,
  isFolder: i.isFolder,
  mimeType: i.mimeType,
  size: i.size,
  modifiedTime: i.modifiedTime,
  driveUrl: staff ? i.webViewLink : null,
});

export async function getFilesPage(
  db: Db,
  access: Access,
  clientId: string,
  opts: { area?: string; folderId?: string } = {}
): Promise<FilesPage> {
  assertCan(access, "files.view");
  assertClientAccess(access, clientId);
  const drive = getDrive();
  const canManage = can(access, "files.manage");
  const areas = areasFor(access);
  const area = (areas as string[]).includes(opts.area ?? "") ? (opts.area as FileArea) : "shared";
  const base = { connected: !!drive, accountEmail: canManage ? (drive?.accountEmail ?? null) : null, areas, area, canManage };
  const link = await loadLink(db, access, clientId);
  if (!drive || !link) return { ...base, link: null, path: [], entries: [], canUpload: false };

  const top = areaFolder(link, area);
  let folderId = top;
  const path = [{ id: top, name: canManage ? AREA_LABELS[area].staff : AREA_LABELS[area].client }];
  if (opts.folderId && opts.folderId !== top) {
    const sub = await isWithin(drive, opts.folderId, [top]);
    if (!sub?.isFolder) throw new ForbiddenError("That folder isn't part of this client's files.");
    folderId = sub.id;
    // Walk back up to the area folder for the breadcrumb.
    const trail: { id: string; name: string }[] = [];
    let cur: DriveItem | null = sub;
    for (let i = 0; cur && cur.id !== top && i < 8; i++) {
      trail.unshift({ id: cur.id, name: cur.name });
      cur = cur.parents[0] ? await drive.getItem(cur.parents[0]) : null;
    }
    path.push(...trail);
  }
  const entries = (await drive.listChildren(folderId)).map(toEntry(access.isInternal));
  const rootUrl = canManage ? ((await drive.getItem(link.rootFolderId))?.webViewLink ?? null) : null;
  return {
    ...base,
    link: { rootName: link.rootName, rootUrl, linkedAt: link.linkedAt },
    path,
    entries,
    canUpload: can(access, "files.upload") && area === "inbox",
  };
}

/** For client settings: connection state and the linked folder. */
export async function getDriveSettings(db: Db, access: Access, clientId: string) {
  assertCan(access, "files.manage");
  assertClientAccess(access, clientId);
  const drive = getDrive();
  const link = await loadLink(db, access, clientId);
  const rootUrl = drive && link ? ((await drive.getItem(link.rootFolderId).catch(() => null))?.webViewLink ?? null) : null;
  return {
    connected: !!drive,
    accountEmail: drive?.accountEmail ?? null,
    link: link ? { rootName: link.rootName, rootUrl, linkedAt: link.linkedAt, missing: !!drive && !rootUrl } : null,
  };
}

/** Whether "Add from Drive" can be offered for this client (staff with a linked folder). */
export async function canImportFromDrive(db: Db, access: Access, clientId: string): Promise<boolean> {
  if (!can(access, "files.manage") || !can(access, "approvals.manage") || !getDrive()) return false;
  return !!(await loadLink(db, access, clientId));
}

/** Folder browser for "Add from Drive" in approvals (staff only; whole client folder). */
export async function browseForImport(db: Db, access: Access, clientId: string, folderId?: string) {
  assertCan(access, "files.manage");
  assertClientAccess(access, clientId);
  const drive = requireDrive();
  const link = await requireLink(db, access, clientId);
  let id = link.rootFolderId;
  let name = link.rootName;
  let parentId: string | null = null;
  if (folderId && folderId !== link.rootFolderId) {
    const f = await isWithin(drive, folderId, [link.rootFolderId]);
    if (!f?.isFolder) throw new ForbiddenError("That folder isn't part of this client's files.");
    ({ id, name } = f);
    parentId = f.parents[0] ?? null;
  }
  const entries = (await drive.listChildren(id)).map(toEntry(true));
  return { folder: { id, name, parentId }, entries };
}

// ------------------------------------------------------------------ link

const ensureFolder = async (drive: DriveDriver, parentId: string, name: string) =>
  (await drive.findChildFolder(parentId, name)) ?? (await drive.createFolder(parentId, name));

/** Links a client's Drive folder (URL or ID) and makes sure the three standard subfolders exist. */
export async function linkFolder(db: Db, access: Access, clientId: string, input: { folder: string }) {
  assertCan(access, "files.manage");
  assertClientAccess(access, clientId);
  const drive = requireDrive();
  const folderId = parseFolderId(input.folder ?? "");
  if (!folderId) throw new FilesError("Paste the folder's Google Drive link (it contains /folders/…).");
  const root = await drive.getItem(folderId);
  if (!root) {
    throw new FilesError(
      `Boldly OS can't see that folder. Check it's in the Boldly Shared Drive, and that ${drive.accountEmail ?? "the service account"} is a member of that Shared Drive.`
    );
  }
  if (!root.isFolder) throw new FilesError("That link is a file, not a folder.");

  const [shared, inbox, approved] = [
    await ensureFolder(drive, root.id, SUBFOLDERS.shared),
    await ensureFolder(drive, root.id, SUBFOLDERS.inbox),
    await ensureFolder(drive, root.id, SUBFOLDERS.approved),
  ];

  await withAccess(db, access, async (tx) => {
    const [client] = await tx.select({ id: clients.id }).from(clients).where(eq(clients.id, clientId));
    if (!client) throw new ForbiddenError();
    const values = {
      rootFolderId: root.id,
      rootName: root.name,
      sharedFolderId: shared.id,
      inboxFolderId: inbox.id,
      approvedFolderId: approved.id,
      linkedBy: access.userId,
      linkedAt: new Date(),
    };
    await tx
      .insert(clientDriveFolders)
      .values({ clientId, ...values })
      .onConflictDoUpdate({ target: clientDriveFolders.clientId, set: values });
    await logActivity(tx, access, {
      clientId,
      module: MODULE,
      action: "folder.linked",
      entityType: "client",
      entityId: clientId,
      summary: `Linked Google Drive folder “${root.name}”`,
    });
  });
  return { rootName: root.name };
}

export async function unlinkFolder(db: Db, access: Access, clientId: string) {
  assertCan(access, "files.manage");
  assertClientAccess(access, clientId);
  await withAccess(db, access, async (tx) => {
    const [row] = await tx.delete(clientDriveFolders).where(eq(clientDriveFolders.clientId, clientId)).returning();
    if (!row) return;
    await logActivity(tx, access, {
      clientId,
      module: MODULE,
      action: "folder.unlinked",
      entityType: "client",
      entityId: clientId,
      summary: `Unlinked Google Drive folder “${row.rootName}” (nothing was deleted in Drive)`,
    });
  });
}

// ------------------------------------------------------------------ download

const safeKeyName = (name: string) =>
  name.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/-+/g, "-").replace(/^[-.]+|-+$/g, "").slice(0, 120) || "file";

/**
 * Returns a short-lived download URL for a Drive file the user may see. The file is copied
 * once into private storage (re-copied when it changes in Drive), so big files never stream
 * through the app and clients never get a Drive link.
 */
export async function getDownloadUrl(db: Db, access: Access, clientId: string, fileId: string): Promise<string> {
  assertCan(access, "files.view");
  assertClientAccess(access, clientId);
  const drive = requireDrive();
  const link = await requireLink(db, access, clientId);
  const item = await isWithin(drive, fileId, visibleRoots(access, link));
  if (!item || item.isFolder) throw new ForbiddenError("That file isn't shared with you.");

  const version = (item.modifiedTime ?? "0").replace(/\D/g, "");
  const exported = item.mimeType.startsWith("application/vnd.google-apps.");
  const key = `clients/${clientId}/drive-cache/${safeKeyName(item.id)}/${version}/${safeKeyName(item.name)}${exported ? ".pdf" : ""}`;
  const storage = getStorage();
  if (!(await storage.stat(key))) {
    const file = await drive.download(item.id);
    await storage.put(key, file.body, file.mimeType);
  }
  if (!access.isInternal) {
    await withAccess(db, access, (tx) =>
      logActivity(tx, access, {
        clientId,
        module: MODULE,
        action: "file.downloaded",
        entityType: "drive_file",
        summary: `Downloaded “${item.name}”`,
        metadata: { driveFileId: item.id },
      })
    );
  }
  return storage.signedUrl(key, 10 * 60);
}

// ------------------------------------------------------------------ client uploads

export interface UploadRequest {
  name: string;
  type: string;
  size: number;
}

function checkUpload(input: UploadRequest) {
  const name = String(input.name ?? "").trim();
  if (!name || name.length > 200) throw new FilesError("That file needs a name.");
  if (!Number.isFinite(input.size) || input.size <= 0) throw new FilesError("That file is empty.");
  if (input.size > MAX_CLIENT_UPLOAD_BYTES) throw new FilesError(`Files can be up to ${MAX_CLIENT_UPLOAD_BYTES / 1048576} MB.`);
  return { name, type: String(input.type || "application/octet-stream").slice(0, 150) };
}

const uploadPrefix = (clientId: string) => `clients/${clientId}/drive-uploads/`;

/** Step 1: a one-off storage URL the browser uploads to (bypasses app body-size limits). */
export async function createUpload(
  db: Db,
  access: Access,
  clientId: string,
  input: UploadRequest
): Promise<{ key: string; target: UploadTarget }> {
  assertCan(access, "files.upload");
  assertClientAccess(access, clientId);
  requireDrive();
  const { name, type } = checkUpload(input);
  await requireLink(db, access, clientId);
  const key = `${uploadPrefix(clientId)}${randomUUID()}/${safeKeyName(name)}`;
  return { key, target: await getStorage().createUploadTarget(key, type, MAX_CLIENT_UPLOAD_BYTES) };
}

/** Step 2: moves the uploaded file into the client's "From client" folder in Drive. */
export async function finishUpload(
  db: Db,
  access: Access,
  clientId: string,
  input: UploadRequest & { key: string }
): Promise<{ name: string }> {
  assertCan(access, "files.upload");
  assertClientAccess(access, clientId);
  const drive = requireDrive();
  const { name, type } = checkUpload(input);
  const prefix = uploadPrefix(clientId);
  const rest = String(input.key ?? "").slice(prefix.length);
  if (!input.key?.startsWith(prefix) || !/^[0-9a-f-]{36}\/[A-Za-z0-9._-]+$/.test(rest)) {
    throw new ForbiddenError("That upload doesn't belong to this client.");
  }
  const link = await requireLink(db, access, clientId);
  const storage = getStorage();
  if (!(await storage.stat(input.key))) throw new FilesError("The upload didn't finish. Try again.");
  const body = await storage.get(input.key);
  if (body.byteLength > MAX_CLIENT_UPLOAD_BYTES) throw new FilesError("That file is too large.");
  const created = await drive.upload(link.inboxFolderId, name, type, body);
  await storage.remove([input.key]).catch((e) => console.error("Staging delete failed", e));

  await withAccess(db, access, async (tx) => {
    const [client] = await tx.select({ slug: clients.slug, name: clients.name }).from(clients).where(eq(clients.id, clientId));
    if (!access.isInternal && link.linkedBy) {
      await notify(tx, access, {
        recipients: [link.linkedBy],
        clientId,
        module: MODULE,
        type: "files.uploaded",
        title: `${access.name ?? access.email} uploaded “${created.name}”`,
        body: `${client?.name ?? "The client"} added a file to ${SUBFOLDERS.inbox}.`,
        link: client ? `/c/${client.slug}/files?area=inbox` : null,
        entityType: "drive_file",
      });
    }
    await logActivity(tx, access, {
      clientId,
      module: MODULE,
      action: "file.uploaded",
      entityType: "drive_file",
      summary: `Uploaded “${created.name}” to ${SUBFOLDERS.inbox}`,
      metadata: { driveFileId: created.id, size: body.byteLength },
    });
  });
  return { name: created.name };
}

// ------------------------------------------------------------------ approvals

async function pullFromDrive(db: Db, access: Access, clientId: string, fileId: string, allowed: (mime: string) => boolean) {
  const drive = requireDrive();
  const link = await requireLink(db, access, clientId);
  const item = await isWithin(drive, fileId, [link.rootFolderId]);
  if (!item || item.isFolder) throw new ForbiddenError("That file isn't in this client's Drive folder.");
  if (!allowed(item.mimeType)) throw new FilesError("Pick an image (JPG, PNG, WebP, GIF) or a video (MP4, MOV, WebM).");
  if (item.size != null && item.size > MAX_IMPORT_BYTES) {
    throw new FilesError(`That file is over ${MAX_IMPORT_BYTES / 1048576} MB. Download it from Drive and upload it directly instead.`);
  }
  const file = await drive.download(item.id);
  return { item, body: file.body, type: item.mimeType };
}

export interface StagedFile {
  key: string;
  name: string;
  type: string;
  size: number;
  /** Short-lived URL so the browser can read dimensions/duration before registering. */
  url: string;
}

/**
 * "Add from Drive" for Clip approvals: copies a Drive file into the item's draft-version
 * storage slot. The browser then registers it with the normal registerAsset action
 * (after reading its dimensions), exactly as if it had been uploaded.
 */
export async function stageForApproval(db: Db, access: Access, clientId: string, itemId: string, fileId: string): Promise<StagedFile> {
  assertCan(access, "approvals.manage");
  assertCan(access, "files.manage");
  assertClientAccess(access, clientId);
  const { item, body, type } = await pullFromDrive(db, access, clientId, fileId, (m) => !!(IMAGE_TYPES[m] ?? VIDEO_TYPES[m]));
  const { key } = await approvals.createAssetUpload(db, access, clientId, itemId, { name: item.name, type, size: body.byteLength });
  await getStorage().put(key, body, type);
  return { key, name: item.name, type, size: body.byteLength, url: await getStorage().signedUrl(key, 600) };
}

/** "Add from Drive" for a Meta ad variant's creative; the editor then calls setVariantMedia. */
export async function stageForAdVariant(
  db: Db,
  access: Access,
  clientId: string,
  reviewId: string,
  variantId: string,
  fileId: string
): Promise<StagedFile> {
  assertCan(access, "approvals.manage");
  assertCan(access, "files.manage");
  assertClientAccess(access, clientId);
  const { item, body, type } = await pullFromDrive(db, access, clientId, fileId, (m) => !!MEDIA_TYPES[m]);
  const { key } = await metaAds.createMediaUpload(db, access, clientId, reviewId, variantId, { name: item.name, type, size: body.byteLength });
  await getStorage().put(key, body, type);
  return { key, name: item.name, type, size: body.byteLength, url: await getStorage().signedUrl(key, 600) };
}
