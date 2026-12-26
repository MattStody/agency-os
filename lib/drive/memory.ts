import { randomUUID } from "node:crypto";
import { DriveError, FOLDER_MIME, type DriveDriver, type DriveItem } from "./types";

type Entry = DriveItem & { body?: Uint8Array };

/**
 * In-memory Drive for tests and local demo (DRIVE_DRIVER=memory). State lives in the
 * process, so it resets on restart. Never used in production.
 */
export function memoryDrive(): DriveDriver & {
  items: Map<string, Entry>;
  addFolder(parentId: string | null, name: string, id?: string): DriveItem;
  addFile(parentId: string, name: string, mimeType: string, content: string | Uint8Array, id?: string): DriveItem;
} {
  const items = new Map<string, Entry>();
  let clock = Date.parse("2026-12-01T15:00:00Z");
  const stamp = () => new Date((clock += 60_000)).toISOString();

  function put(entry: Omit<Entry, "modifiedTime" | "webViewLink" | "id"> & { id?: string }): Entry {
    const id = entry.id ?? `mem_${randomUUID().replace(/-/g, "")}`;
    const full: Entry = {
      ...entry,
      id,
      modifiedTime: stamp(),
      webViewLink: `https://drive.google.com/${entry.isFolder ? "drive/folders" : "file/d"}/${id}`,
    };
    items.set(id, full);
    return full;
  }
  const strip = ({ body: _body, ...item }: Entry): DriveItem => item;

  const api = {
    name: "memory" as const,
    accountEmail: "boldly-os@demo-project.iam.gserviceaccount.com",
    items,
    addFolder(parentId: string | null, name: string, id?: string) {
      return strip(put({ id, name, mimeType: FOLDER_MIME, isFolder: true, size: null, parents: parentId ? [parentId] : [] }));
    },
    addFile(parentId: string, name: string, mimeType: string, content: string | Uint8Array, id?: string) {
      const body = typeof content === "string" ? new TextEncoder().encode(content) : content;
      return strip(put({ id, name, mimeType, isFolder: false, size: body.byteLength, parents: [parentId], body }));
    },
    async getItem(id: string) {
      const e = items.get(id);
      return e ? strip(e) : null;
    },
    async listChildren(folderId: string) {
      return [...items.values()]
        .filter((e) => e.parents.includes(folderId))
        .sort((a, b) => Number(b.isFolder) - Number(a.isFolder) || a.name.localeCompare(b.name, undefined, { numeric: true }))
        .map(strip);
    },
    async findChildFolder(parentId: string, name: string) {
      const e = [...items.values()].find((x) => x.isFolder && x.name === name && x.parents.includes(parentId));
      return e ? strip(e) : null;
    },
    async createFolder(parentId: string, name: string) {
      if (!items.get(parentId)?.isFolder) throw new DriveError("Parent folder not found.", 404);
      return api.addFolder(parentId, name);
    },
    async upload(parentId: string, name: string, mimeType: string, body: Uint8Array) {
      if (!items.get(parentId)?.isFolder) throw new DriveError("Parent folder not found.", 404);
      return strip(put({ name, mimeType, isFolder: false, size: body.byteLength, parents: [parentId], body }));
    },
    async download(id: string) {
      const e = items.get(id);
      if (!e) throw new DriveError("File not found.", 404);
      if (e.isFolder) throw new DriveError("Folders can't be downloaded.");
      return { body: e.body ?? new Uint8Array(), mimeType: e.mimeType, name: e.name };
    },
  };
  return api;
}
