"use client";

import { Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import type { UploadTarget } from "@/lib/storage/types";
import { cn } from "@/lib/utils";
import { createUploadAction, finishUploadAction } from "@/modules/files/actions";

interface Job {
  name: string;
  progress: number;
  state: "uploading" | "saving" | "done" | "error";
  error?: string;
}

function put(target: UploadTarget, file: File, onProgress: (p: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(target.method, target.url);
    Object.entries(target.headers).forEach(([k, v]) => xhr.setRequestHeader(k, v));
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`Upload failed (${xhr.status})`)));
    xhr.onerror = () => reject(new Error("Network error"));
    xhr.send(file);
  });
}

/** Client (and staff) uploads into the "From client" folder: browser → private storage → Drive. */
export function UploadPanel({ clientId, maxMb }: { clientId: string; maxMb: number }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const [jobs, setJobs] = useState<Job[]>([]);
  const update = (i: number, patch: Partial<Job>) => setJobs((js) => js.map((j, k) => (k === i ? { ...j, ...patch } : j)));

  async function handle(files: FileList | null) {
    if (!files?.length) return;
    const list = Array.from(files);
    const start = jobs.length;
    setJobs((js) => [...js, ...list.map((f) => ({ name: f.name, progress: 0, state: "uploading" as const }))]);
    for (const [n, file] of list.entries()) {
      const i = start + n;
      const meta = { name: file.name, type: file.type || "application/octet-stream", size: file.size };
      const created = await createUploadAction(clientId, meta);
      if (!created.ok) {
        update(i, { state: "error", error: created.error });
        continue;
      }
      try {
        await put(created.data.target, file, (p) => update(i, { progress: p }));
      } catch (e) {
        update(i, { state: "error", error: e instanceof Error ? e.message : "Upload failed" });
        continue;
      }
      update(i, { state: "saving", progress: 1 });
      const done = await finishUploadAction(clientId, { ...meta, key: created.data.key });
      update(i, done.ok ? { state: "done" } : { state: "error", error: done.error });
    }
    router.refresh();
  }

  return (
    <div className="mb-5">
      <button
        type="button"
        onClick={() => input.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          void handle(e.dataTransfer.files);
        }}
        className={cn(
          "flex w-full flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-control bg-surface px-4 py-7 text-sm text-muted-foreground transition hover:border-brand hover:bg-hover/40",
          drag && "border-brand bg-brand-nav"
        )}
      >
        <Upload className="h-5 w-5 text-brand" />
        <span>
          <span className="font-semibold text-ink">Upload files</span> or drag them here
        </span>
        <span className="text-xs">Logos, brand guides, briefs, photos. Up to {maxMb} MB each.</span>
      </button>
      <input ref={input} type="file" multiple className="hidden" onChange={(e) => void handle(e.target.files).then(() => (e.target.value = ""))} />
      {jobs.length > 0 && (
        <ul className="mt-3 space-y-2">
          {jobs.map((j, i) => (
            <li key={i} className="rounded-lg border bg-surface px-3 py-2 text-sm">
              <div className="flex items-center justify-between gap-3">
                <span className="truncate">{j.name}</span>
                <span className={cn("shrink-0 text-xs", j.state === "error" ? "text-destructive" : "text-muted-foreground")}>
                  {j.state === "uploading" ? `${Math.round(j.progress * 100)}%` : j.state === "saving" ? "Saving to Drive…" : j.state === "done" ? "Added" : j.error}
                </span>
              </div>
              {(j.state === "uploading" || j.state === "saving") && (
                <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-chip">
                  <div className="h-full bg-brand transition-all" style={{ width: `${j.progress * 100}%` }} />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
