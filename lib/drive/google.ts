import "server-only";
// Google Drive REST v3 as a service account (no SDK: two signed requests and fetch).
// Works with Shared Drives: every call sets supportsAllDrives.
import { createSign } from "node:crypto";
import { DriveError, FOLDER_MIME, type DriveDriver, type DriveItem } from "./types";

const API = "https://www.googleapis.com/drive/v3";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3";
const SCOPE = "https://www.googleapis.com/auth/drive";
const FIELDS = "id,name,mimeType,size,modifiedTime,webViewLink,parents,trashed";
/** Google Docs, Sheets, Slides and Drawings can't be downloaded as-is; we export them as PDF. */
const EXPORTABLE = new Set([
  "application/vnd.google-apps.document",
  "application/vnd.google-apps.spreadsheet",
  "application/vnd.google-apps.presentation",
  "application/vnd.google-apps.drawing",
]);

export interface ServiceAccountKey {
  client_email: string;
  private_key: string;
  token_uri?: string;
}

/** Accepts the key file's JSON, or the same JSON base64-encoded (easier to paste into Vercel). */
export function parseServiceAccountKey(raw: string): ServiceAccountKey {
  const text = raw.trim().startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8");
  const key = JSON.parse(text) as ServiceAccountKey;
  if (!key.client_email || !key.private_key) throw new Error("GOOGLE_SERVICE_ACCOUNT_KEY is missing client_email or private_key.");
  return key;
}

const b64url = (v: string | Buffer) => Buffer.from(v).toString("base64url");

export function googleDriver(key: ServiceAccountKey): DriveDriver {
  const tokenUri = key.token_uri ?? "https://oauth2.googleapis.com/token";
  let token: { value: string; expiresAt: number } | null = null;

  async function accessToken(): Promise<string> {
    if (token && token.expiresAt > Date.now() + 60_000) return token.value;
    const now = Math.floor(Date.now() / 1000);
    const claims = { iss: key.client_email, scope: SCOPE, aud: tokenUri, iat: now, exp: now + 3600 };
    const unsigned = `${b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }))}.${b64url(JSON.stringify(claims))}`;
    const signature = createSign("RSA-SHA256").update(unsigned).sign(key.private_key);
    const res = await fetch(tokenUri, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion: `${unsigned}.${b64url(signature)}`,
      }),
      cache: "no-store",
    });
    if (!res.ok) throw new DriveError(`Google sign-in for the Drive service account failed (${res.status}).`, res.status);
    const data = (await res.json()) as { access_token: string; expires_in: number };
    token = { value: data.access_token, expiresAt: Date.now() + data.expires_in * 1000 };
    return token.value;
  }

  async function call(url: string, init: RequestInit = {}): Promise<Response> {
    const res = await fetch(url, {
      ...init,
      headers: { authorization: `Bearer ${await accessToken()}`, ...(init.headers ?? {}) },
      cache: "no-store",
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      throw new DriveError(`Google Drive request failed (${res.status}). ${detail.slice(0, 300)}`, res.status);
    }
    return res;
  }

  const toItem = (f: Record<string, unknown>): DriveItem => ({
    id: String(f.id),
    name: String(f.name ?? ""),
    mimeType: String(f.mimeType ?? "application/octet-stream"),
    isFolder: f.mimeType === FOLDER_MIME,
    size: f.size != null ? Number(f.size) : null,
    modifiedTime: (f.modifiedTime as string) ?? null,
    webViewLink: (f.webViewLink as string) ?? null,
    parents: (f.parents as string[]) ?? [],
  });

  const qs = (p: Record<string, string>) => new URLSearchParams({ supportsAllDrives: "true", ...p }).toString();
  const quote = (s: string) => `'${s.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;

  async function list(q: string): Promise<DriveItem[]> {
    const out: DriveItem[] = [];
    let pageToken: string | undefined;
    do {
      const res = await call(
        `${API}/files?${qs({
          q,
          includeItemsFromAllDrives: "true",
          corpora: "allDrives",
          fields: `nextPageToken,files(${FIELDS})`,
          pageSize: "200",
          orderBy: "folder,name_natural",
          ...(pageToken ? { pageToken } : {}),
        })}`
      );
      const data = (await res.json()) as { files?: Record<string, unknown>[]; nextPageToken?: string };
      out.push(...(data.files ?? []).map(toItem));
      pageToken = data.nextPageToken;
    } while (pageToken && out.length < 1000);
    return out;
  }

  return {
    name: "google",
    accountEmail: key.client_email,

    async getItem(id) {
      try {
        const res = await call(`${API}/files/${encodeURIComponent(id)}?${qs({ fields: FIELDS })}`);
        const f = (await res.json()) as Record<string, unknown>;
        return f.trashed ? null : toItem(f);
      } catch (e) {
        if (e instanceof DriveError && (e.status === 404 || e.status === 403)) return null;
        throw e;
      }
    },

    listChildren: (folderId) => list(`${quote(folderId)} in parents and trashed = false`),

    async findChildFolder(parentId, name) {
      const found = await list(`${quote(parentId)} in parents and trashed = false and mimeType = '${FOLDER_MIME}' and name = ${quote(name)}`);
      return found[0] ?? null;
    },

    async createFolder(parentId, name) {
      const res = await call(`${API}/files?${qs({ fields: FIELDS })}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name, mimeType: FOLDER_MIME, parents: [parentId] }),
      });
      return toItem(await res.json());
    },

    async upload(parentId, name, mimeType, body) {
      // Resumable upload: works for any size, unlike the 5 MB multipart endpoint.
      const start = await call(`${UPLOAD}/files?${qs({ uploadType: "resumable", fields: FIELDS })}`, {
        method: "POST",
        headers: {
          "content-type": "application/json; charset=UTF-8",
          "x-upload-content-type": mimeType,
          "x-upload-content-length": String(body.byteLength),
        },
        body: JSON.stringify({ name, parents: [parentId] }),
      });
      const location = start.headers.get("location");
      if (!location) throw new DriveError("Google Drive didn't return an upload address.");
      const res = await call(location, {
        method: "PUT",
        headers: { "content-type": mimeType, "content-length": String(body.byteLength) },
        body: Buffer.from(body),
      });
      return toItem(await res.json());
    },

    async download(id) {
      const meta = await call(`${API}/files/${encodeURIComponent(id)}?${qs({ fields: "id,name,mimeType" })}`);
      const f = (await meta.json()) as { name: string; mimeType: string };
      if (f.mimeType === FOLDER_MIME) throw new DriveError("Folders can't be downloaded.");
      const exportPdf = EXPORTABLE.has(f.mimeType);
      if (f.mimeType.startsWith("application/vnd.google-apps.") && !exportPdf) {
        throw new DriveError("This kind of Google file can't be downloaded. Open it in Drive instead.");
      }
      const res = exportPdf
        ? await call(`${API}/files/${encodeURIComponent(id)}/export?${new URLSearchParams({ mimeType: "application/pdf" })}`)
        : await call(`${API}/files/${encodeURIComponent(id)}?${qs({ alt: "media" })}`);
      return {
        body: new Uint8Array(await res.arrayBuffer()),
        mimeType: exportPdf ? "application/pdf" : f.mimeType,
        name: exportPdf ? `${f.name}.pdf` : f.name,
      };
    },
  };
}
