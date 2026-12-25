"use client";

import { ChevronLeft, ChevronRight, HardDrive } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { FileEntry, StagedFile } from "@/modules/files/service";
import { FileIcon, formatSize } from "./file-icon";
import { probeMedia } from "./probe";

type R<T> = { ok: true; data: T } | { ok: false; error: string };
type Listing = { folder: { id: string; name: string; parentId: string | null }; entries: FileEntry[] };

const MEDIA = /^(image\/(jpeg|png|webp|gif)|video\/(mp4|quicktime|webm))$/;

/**
 * "Add from Drive": browse the client's Drive folder, pick an image or video. The server
 * copies it into storage (stage), the browser reads its dimensions, then `register`
 * attaches it through the same path as a normal upload.
 */
export function DrivePicker({
  browse,
  stage,
  register,
  label = "Add from Drive",
  className,
}: {
  browse: (folderId?: string) => Promise<R<Listing>>;
  stage: (fileId: string) => Promise<R<StagedFile>>;
  register: (file: StagedFile, meta: { w?: number; h?: number; dur?: number }) => Promise<string | null>;
  label?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [listing, setListing] = useState<Listing | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function load(folderId?: string) {
    setBusy("list");
    setError(null);
    const res = await browse(folderId);
    setBusy(null);
    if (res.ok) setListing(res.data);
    else setError(res.error);
  }

  async function pick(e: FileEntry) {
    setBusy(e.id);
    setError(null);
    const staged = await stage(e.id);
    if (!staged.ok) {
      setBusy(null);
      return setError(staged.error);
    }
    const meta = await probeMedia(staged.data.url, staged.data.type);
    const err = await register(staged.data, meta);
    setBusy(null);
    if (err) return setError(err);
    setOpen(false);
  }

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className={className}
        onClick={() => {
          setOpen(true);
          void load();
        }}
      >
        <HardDrive className="h-4 w-4" />
        {label}
      </Button>
      {open && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-ink/40 p-4" onClick={(e) => e.target === e.currentTarget && !busy && setOpen(false)}>
          <div role="dialog" aria-modal aria-labelledby="drive-picker-title" className="flex max-h-[80vh] w-full max-w-[560px] flex-col rounded-xl border bg-surface">
            <div className="flex items-center gap-2 border-b px-5 py-4">
              {listing?.folder.parentId && (
                <Button type="button" variant="ghost" size="icon" aria-label="Up a folder" disabled={!!busy} onClick={() => void load(listing.folder.parentId!)}>
                  <ChevronLeft className="h-4 w-4" />
                </Button>
              )}
              <div className="min-w-0 flex-1">
                <h2 id="drive-picker-title" className="text-base font-semibold text-ink">
                  {label}
                </h2>
                <p className="truncate text-xs text-muted-foreground">{listing?.folder.name ?? "Loading…"}</p>
              </div>
              <Button type="button" variant="ghost" size="sm" disabled={!!busy && busy !== "list"} onClick={() => setOpen(false)}>
                Close
              </Button>
            </div>
            {error && <p className="mx-5 mt-3 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
            <ul className="min-h-[200px] flex-1 divide-y divide-divider overflow-auto">
              {busy === "list" && !listing && <li className="px-5 py-6 text-sm text-muted-foreground">Loading…</li>}
              {listing?.entries.length === 0 && <li className="px-5 py-6 text-sm text-muted-foreground">This folder is empty.</li>}
              {listing?.entries.map((e) => {
                const usable = e.isFolder || MEDIA.test(e.mimeType);
                return (
                  <li key={e.id}>
                    <button
                      type="button"
                      disabled={!usable || !!busy}
                      onClick={() => (e.isFolder ? void load(e.id) : void pick(e))}
                      className={cn(
                        "flex w-full items-center gap-3 px-5 py-2.5 text-left text-sm transition",
                        usable ? "hover:bg-hover" : "cursor-not-allowed opacity-45"
                      )}
                    >
                      <span className={e.isFolder ? "text-muted-foreground" : "text-brand"}>
                        <FileIcon mimeType={e.mimeType} isFolder={e.isFolder} />
                      </span>
                      <span className="min-w-0 flex-1 truncate text-ink">{e.name}</span>
                      <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                        {busy === e.id ? "Copying…" : e.isFolder ? <ChevronRight className="h-4 w-4" /> : formatSize(e.size)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            <p className="border-t px-5 py-3 text-xs text-muted-foreground">Images (JPG, PNG, WebP, GIF) and videos (MP4, MOV, WebM) from this client&rsquo;s Drive folder.</p>
          </div>
        </div>
      )}
    </>
  );
}
