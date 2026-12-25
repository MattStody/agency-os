/** A file or folder in Google Drive, as Boldly OS needs it. */
export interface DriveItem {
  id: string;
  name: string;
  mimeType: string;
  isFolder: boolean;
  /** Bytes. Missing for folders and Google Docs/Sheets/Slides. */
  size: number | null;
  modifiedTime: string | null;
  /** Opens the item in Drive (staff only; clients never get Drive links). */
  webViewLink: string | null;
  parents: string[];
}

export interface DriveDownload {
  body: Uint8Array;
  mimeType: string;
  /** File name to save as (Google Docs get a .pdf extension, since they're exported). */
  name: string;
}

/**
 * Server-side access to the Boldly Shared Drive. The app reads and writes as one
 * service account, never as an individual: access for staff and clients is decided by
 * Boldly OS (permissions + RLS), not by Drive sharing.
 */
export interface DriveDriver {
  readonly name: "google" | "memory";
  /** The address to add to the Shared Drive (shown in settings). */
  readonly accountEmail: string | null;
  getItem(id: string): Promise<DriveItem | null>;
  listChildren(folderId: string): Promise<DriveItem[]>;
  findChildFolder(parentId: string, name: string): Promise<DriveItem | null>;
  createFolder(parentId: string, name: string): Promise<DriveItem>;
  upload(parentId: string, name: string, mimeType: string, body: Uint8Array): Promise<DriveItem>;
  download(id: string): Promise<DriveDownload>;
}

export const FOLDER_MIME = "application/vnd.google-apps.folder";

export class DriveError extends Error {
  constructor(
    message: string,
    readonly status?: number
  ) {
    super(message);
    this.name = "DriveError";
  }
}
