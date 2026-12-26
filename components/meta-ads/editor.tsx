"use client";

// Boldly-side editor for a Meta ad review (port of the standalone tool's editor).
// Edits autosave; "Publish for client" freezes what the client sees.
import { Copy, Eye, FileDown, Plus, Send, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import type { UploadTarget } from "@/lib/storage/types";
import { cn } from "@/lib/utils";
import {
  aspectOf,
  CTAS,
  flagsFor,
  LIMITS,
  lengthTone,
  RATIOS,
  specLine,
  type ExportVariant,
  type MetaExportSettings,
  type Ratio,
  type VariantStatus,
} from "@/modules/meta-ads/meta";
import type { VariantPatch } from "@/modules/meta-ads/validation";
import type { PreviewVariant } from "./ad-previews";
import { AdPreviews } from "./ad-previews";
import { ClientReview, STATUS_DOT, type DecisionRow } from "./client-review";
import { ExportDialog } from "./export-dialog";
import { DrivePicker } from "@/components/files/drive-picker";
import type { FileEntry, StagedFile } from "@/modules/files/service";

type R<T = unknown> = { ok: true; data: T } | { ok: false; error: string };

export interface EditorVariant extends PreviewVariant {
  destUrl: string;
  autoName: boolean;
  mediaSize: number | null;
}

export interface EditorProps {
  clientName: string;
  reviewId: string;
  /** Set when the client has a linked Drive folder: enables "Add from Drive" for creatives. */
  drive?: {
    browse: (folderId?: string) => Promise<R<{ folder: { id: string; name: string; parentId: string | null }; entries: FileEntry[] }>>;
    stage: (variantId: string, fileId: string) => Promise<R<StagedFile>>;
  } | null;
  initial: {
    title: string;
    pageName: string;
    intro: string;
    logoUrl: string | null;
    status: "draft" | "published" | "archived";
    publishedAt: string | null;
    unpublished: boolean;
    variants: EditorVariant[];
    decisions: DecisionRow[];
    exportSettings: MetaExportSettings;
  };
  publishedHref: string | null;
  actions: {
    saveReview: (input: { title: string; pageName: string; intro: string }) => Promise<R>;
    saveVariant: (variantId: string, patch: VariantPatch) => Promise<R>;
    addVariant: (duplicateOf?: string) => Promise<R<string>>;
    deleteVariant: (variantId: string) => Promise<R>;
    createUpload: (slot: string, file: { name: string; type: string; size: number }) => Promise<R<{ key: string; target: UploadTarget }>>;
    setVariantMedia: (variantId: string, input: { key: string; name: string; type: string; w?: number | null; h?: number | null; dur?: number | null }) => Promise<R>;
    setLogo: (input: { key: string; name: string; type: string }) => Promise<R>;
    publish: () => Promise<R<{ notified: number; firstPublish: boolean }>>;
    saveExportSettings: (s: Partial<MetaExportSettings>) => Promise<R<MetaExportSettings>>;
    exportBundle: () => Promise<R<{ title: string; settings: MetaExportSettings; variants: (ExportVariant & { mediaUrl: string | null })[] }>>;
  };
}

type SaveState = "idle" | "saving" | "saved" | "error";

function putWithProgress(target: UploadTarget, file: File, onProgress: (p: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(target.method, target.url);
    Object.entries(target.headers).forEach(([k, v]) => xhr.setRequestHeader(k, v));
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => (xhr.status < 300 ? resolve() : reject(new Error(xhr.responseText || `Upload failed (${xhr.status})`)));
    xhr.onerror = () => reject(new Error("Network error during upload."));
    xhr.send(file);
  });
}

function probe(file: File): Promise<{ w?: number; h?: number; dur?: number }> {
  const url = URL.createObjectURL(file);
  return new Promise((resolve) => {
    const done = (r: { w?: number; h?: number; dur?: number }) => resolve(r);
    if (file.type.startsWith("video/")) {
      const v = document.createElement("video");
      v.preload = "metadata";
      v.muted = true;
      const t = setTimeout(() => done({}), 8000);
      v.onloadedmetadata = () => {
        clearTimeout(t);
        done({ w: v.videoWidth || undefined, h: v.videoHeight || undefined, dur: Number.isFinite(v.duration) ? v.duration : undefined });
      };
      v.onerror = () => done({});
      v.src = url;
    } else {
      const img = new Image();
      img.onload = () => done({ w: img.naturalWidth, h: img.naturalHeight });
      img.onerror = () => done({});
      img.src = url;
    }
  });
}

/** Keep local edits for variants that still exist; take new ones from the server. */
function mergeVariants(local: EditorVariant[], server: EditorVariant[], dirtyIds: Set<string>): EditorVariant[] {
  return server.map((s) => {
    const l = local.find((x) => x.id === s.id);
    return l && dirtyIds.has(s.id) ? { ...s, ...l, mediaUrl: l.mediaUrl ?? s.mediaUrl } : s;
  });
}

export function MetaAdEditor({ clientName, reviewId, drive, initial, publishedHref, actions }: EditorProps) {
  const router = useRouter();
  const [review, setReview] = useState({ title: initial.title, pageName: initial.pageName, intro: initial.intro });
  const [logoUrl, setLogoUrl] = useState(initial.logoUrl);
  const [variants, setVariants] = useState(initial.variants);
  const [activeId, setActiveId] = useState(initial.variants[0]?.id);
  const [unpublished, setUnpublished] = useState(initial.unpublished);
  const [save, setSave] = useState<SaveState>("idle");
  const [mode, setMode] = useState<"edit" | "preview">("edit");
  const [showExport, setShowExport] = useState(false);
  const [upload, setUpload] = useState<{ progress: number; error?: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, startBusy] = useTransition();

  const pending = useRef(new Map<string, VariantPatch>());
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const dirtyIds = useRef(new Set<string>());
  const reviewTimer = useRef<ReturnType<typeof setTimeout>>();
  const inflight = useRef(new Set<Promise<unknown>>());

  // When the server sends a new variant list (add/delete/refresh), merge it in.
  const serverKey = initial.variants.map((v) => `${v.id}:${v.mediaUrl ?? ""}:${v.status}`).join("|");
  useEffect(() => {
    setVariants((local) => mergeVariants(local, initial.variants, dirtyIds.current));
    setUnpublished(initial.unpublished);
    if (!initial.variants.some((v) => v.id === activeId)) setActiveId(initial.variants[0]?.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverKey, initial.unpublished]);

  const track = useCallback(<T,>(p: Promise<T>) => {
    inflight.current.add(p);
    setSave("saving");
    p.finally(() => {
      inflight.current.delete(p);
      if (inflight.current.size === 0) setSave((s) => (s === "error" ? s : "saved"));
    });
    return p;
  }, []);

  const flushVariant = useCallback(
    (id: string) => {
      clearTimeout(timers.current.get(id));
      const patch = pending.current.get(id);
      if (!patch) return Promise.resolve();
      pending.current.delete(id);
      return track(
        actions.saveVariant(id, patch).then((r) => {
          if (!r.ok) {
            setSave("error");
            setNotice(r.error);
          } else if (!pending.current.has(id)) dirtyIds.current.delete(id);
        })
      );
    },
    [actions, track]
  );

  const flushAll = useCallback(async () => {
    clearTimeout(reviewTimer.current);
    await Promise.all([...pending.current.keys()].map(flushVariant));
    await Promise.all([...inflight.current]);
  }, [flushVariant]);

  const patchVariant = (id: string, patch: VariantPatch, immediate = false) => {
    setVariants((vs) => vs.map((v) => (v.id === id ? ({ ...v, ...patch } as EditorVariant) : v)));
    pending.current.set(id, { ...(pending.current.get(id) ?? {}), ...patch });
    dirtyIds.current.add(id);
    setUnpublished(true);
    setSave("saving");
    clearTimeout(timers.current.get(id));
    if (immediate) void flushVariant(id);
    else timers.current.set(id, setTimeout(() => void flushVariant(id), 600));
  };

  const patchReview = (patch: Partial<typeof review>) => {
    const next = { ...review, ...patch };
    setReview(next);
    setUnpublished(true);
    setSave("saving");
    clearTimeout(reviewTimer.current);
    reviewTimer.current = setTimeout(() => {
      if (!next.title.trim() || !next.pageName.trim()) return setSave("idle");
      void track(actions.saveReview(next).then((r) => !r.ok && (setSave("error"), setNotice(r.error))));
    }, 700);
  };

  // Save before leaving.
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (pending.current.size || inflight.current.size) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  const v = variants.find((x) => x.id === activeId) ?? variants[0];
  const flags = useMemo(() => (v ? flagsFor(v) : []), [v]);

  function applyMedia(variantId: string, f: StagedFile, meta: { w?: number; h?: number; dur?: number }) {
    setVariants((vs) =>
      vs.map((x) =>
        x.id === variantId
          ? {
              ...x,
              mediaUrl: f.url,
              mediaSize: f.size,
              media: { key: f.key, type: f.type.startsWith("video/") ? "video" : "image", name: f.name, w: meta.w ?? null, h: meta.h ?? null, dur: meta.dur ?? null },
              name: x.autoName || x.name === "Untitled" ? f.name.replace(/\.[^.]+$/, "").slice(0, 60) || "Untitled" : x.name,
            }
          : x
      )
    );
  }

  async function handleFile(file: File | undefined, slot: "variant" | "logo") {
    if (!file || !v) return;
    const isVideo = file.type.startsWith("video/");
    if (slot === "logo" && isVideo) return setNotice("The logo must be an image.");
    setUpload({ progress: 0 });
    try {
      const up = await actions.createUpload(slot === "logo" ? "logo" : v.id, { name: file.name, type: file.type, size: file.size });
      if (!up.ok) throw new Error(up.error);
      const meta = await probe(file);
      await putWithProgress(up.data.target, file, (p) => setUpload({ progress: p }));
      const reg =
        slot === "logo"
          ? await actions.setLogo({ key: up.data.key, name: file.name, type: file.type })
          : await actions.setVariantMedia(v.id, {
              key: up.data.key,
              name: file.name,
              type: file.type,
              w: meta.w ? Math.round(meta.w) : null,
              h: meta.h ? Math.round(meta.h) : null,
              dur: meta.dur ?? null,
            });
      if (!reg.ok) throw new Error(reg.error);
      const local = URL.createObjectURL(file);
      if (slot === "logo") setLogoUrl(local);
      else applyMedia(v.id, { key: up.data.key, name: file.name, type: file.type, size: file.size, url: local }, meta);
      setUnpublished(true);
      setUpload(null);
    } catch (e) {
      setUpload({ progress: 0, error: e instanceof Error ? e.message : "Upload failed." });
    }
  }

  function publish() {
    setNotice(null);
    startBusy(async () => {
      await flushAll();
      const r = await actions.publish();
      if (!r.ok) return setNotice(r.error);
      setUnpublished(false);
      setNotice(
        r.data.notified
          ? `Published. ${r.data.notified} client reviewer${r.data.notified === 1 ? "" : "s"} notified.`
          : "Published. No client portal users yet — share it with the client or record their decisions."
      );
      router.refresh();
    });
  }

  function addVariant(duplicate: boolean) {
    startBusy(async () => {
      await flushAll();
      const r = await actions.addVariant(duplicate ? v?.id : undefined);
      if (!r.ok) return setNotice(r.error);
      setActiveId(r.data);
      setUnpublished(true);
      router.refresh();
    });
  }

  function removeVariant() {
    if (!v) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      setTimeout(() => setConfirmDelete(false), 3000);
      return;
    }
    setConfirmDelete(false);
    startBusy(async () => {
      pending.current.delete(v.id);
      const r = await actions.deleteVariant(v.id);
      if (!r.ok) return setNotice(r.error);
      setUnpublished(true);
      router.refresh();
    });
  }

  const saveLabel =
    save === "saving"
      ? "Saving…"
      : save === "error"
        ? "Couldn't save"
        : !initial.publishedAt
          ? "Saved · not published yet"
          : unpublished
            ? "Saved · unpublished changes"
            : "Client sees the latest version";

  if (!v) return null;

  return (
    <div>
      {/* Toolbar */}
      <div className="sticky top-0 z-20 -mx-4 mb-6 flex flex-wrap items-center justify-between gap-3 border-b bg-background/95 px-4 py-3 backdrop-blur sm:-mx-8 sm:px-8">
        <span className={cn("text-sm", save === "error" ? "text-destructive" : unpublished ? "font-medium text-warn-ink" : "text-muted-foreground")}>
          {saveLabel}
        </span>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" className="gap-1.5" onClick={() => setMode(mode === "edit" ? "preview" : "edit")}>
            <Eye className="h-4 w-4" /> {mode === "edit" ? "Preview client view" : "Back to editing"}
          </Button>
          {publishedHref && (
            <Button asChild variant="ghost" size="sm">
              <Link href={publishedHref}>Published version</Link>
            </Button>
          )}
          <Button variant="outline" size="sm" className="gap-1.5" onClick={async () => { await flushAll(); setShowExport(true); }}>
            <FileDown className="h-4 w-4" /> Export to Meta
          </Button>
          <Button size="sm" className="gap-1.5" onClick={publish} disabled={busy || initial.status === "archived"}>
            <Send className="h-4 w-4" /> {busy ? "Working…" : initial.publishedAt ? "Publish changes" : "Publish for client"}
          </Button>
        </div>
      </div>
      {notice && (
        <p role="status" className="mb-5 rounded-md bg-accent px-4 py-2.5 text-sm text-foreground">
          {notice}
        </p>
      )}

      {mode === "preview" ? (
        <div>
          <p className="mb-5 rounded-lg bg-warn-bg px-4 py-2 text-center text-sm font-medium text-warn-ink">
            Previewing what {clientName} will see after you publish
          </p>
          <ClientReview
            title={review.title}
            pageName={review.pageName}
            intro={review.intro}
            logoUrl={logoUrl}
            variants={variants}
            decisions={initial.decisions}
            mode="preview"
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-[380px_minmax(0,1fr)]">
          <div className="space-y-5">
            {/* Review */}
            <Panel title="Review">
              <Field label="Review title (client sees this)" htmlFor="r-title">
                <Input id="r-title" value={review.title} onChange={(e) => patchReview({ title: e.target.value })} />
              </Field>
              <div className="mt-3 flex gap-3">
                <Field label="Page / account name" htmlFor="r-page" className="flex-1">
                  <Input id="r-page" value={review.pageName} onChange={(e) => patchReview({ pageName: e.target.value })} />
                </Field>
                <Field label="Logo" className="w-[110px]">
                  <label className="flex h-9 cursor-pointer items-center justify-center rounded-md border bg-surface text-sm font-medium hover:bg-accent">
                    {logoUrl ? "Replace" : "Upload"}
                    <input type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => void handleFile(e.target.files?.[0], "logo")} />
                  </label>
                </Field>
              </div>
              <Field label="Message to client (optional)" htmlFor="r-intro" className="mt-3">
                <Textarea
                  id="r-intro"
                  rows={3}
                  value={review.intro}
                  onChange={(e) => patchReview({ intro: e.target.value })}
                  placeholder="Hi! Here are the ads for the November campaign."
                />
              </Field>
            </Panel>

            {/* Variants */}
            <Panel title="Variants">
              <div className="mb-2 flex flex-wrap gap-1.5">
                {variants.map((x) => (
                  <button
                    key={x.id}
                    onClick={() => {
                      void flushVariant(v.id);
                      setActiveId(x.id);
                      setUpload(null);
                    }}
                    className={cn(
                      "flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] font-semibold transition",
                      x.id === v.id ? "border-primary bg-primary text-white" : "bg-surface hover:border-input"
                    )}
                  >
                    <span className={cn("h-2 w-2 rounded-full", STATUS_DOT[x.status])} />
                    {x.name || "Untitled"}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap gap-1.5">
                <Button size="sm" variant="outline" className="h-7 gap-1 text-xs" onClick={() => addVariant(false)} disabled={busy}>
                  <Plus className="h-3.5 w-3.5" /> New
                </Button>
                <Button size="sm" variant="outline" className="h-7 gap-1 text-xs" onClick={() => addVariant(true)} disabled={busy}>
                  <Copy className="h-3.5 w-3.5" /> Duplicate
                </Button>
                <Button size="sm" variant="outline" className="h-7 gap-1 text-xs" onClick={removeVariant} disabled={busy || variants.length < 2}>
                  <Trash2 className="h-3.5 w-3.5" /> {confirmDelete ? "Confirm delete" : "Delete"}
                </Button>
              </div>

              <Field label="Variant name" htmlFor="v-name" className="mt-4">
                <Input
                  id="v-name"
                  value={v.name}
                  placeholder="Set automatically from the file name"
                  onChange={(e) => patchVariant(v.id, { name: e.target.value, autoName: !e.target.value.trim() })}
                />
              </Field>

              <p className="mb-1.5 mt-4 text-[13px] font-medium">Creative</p>
              <label
                className="block cursor-pointer rounded-lg border-2 border-dashed border-control px-4 py-4 text-center text-sm text-muted-foreground transition hover:border-brand"
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  void handleFile(e.dataTransfer.files[0], "variant");
                }}
              >
                <strong className="text-foreground">{v.media ? "Replace creative" : "Drop an image or video"}</strong>
                <br />
                {upload && !upload.error ? `Uploading… ${Math.round(upload.progress * 100)}%` : v.media ? v.media.name : "or click to upload · images up to 30 MB, video MP4/MOV/WebM"}
                <input type="file" accept="image/*,video/mp4,video/quicktime,video/webm" hidden onChange={(e) => void handleFile(e.target.files?.[0], "variant")} />
              </label>
              {upload?.error && <p className="mt-1.5 text-xs text-destructive">{upload.error}</p>}
              {drive && (
                <DrivePicker
                  className="mt-2"
                  browse={drive.browse}
                  stage={(fileId) => drive.stage(v.id, fileId)}
                  register={async (f, meta) => {
                    const reg = await actions.setVariantMedia(v.id, {
                      key: f.key,
                      name: f.name,
                      type: f.type,
                      w: meta.w ? Math.round(meta.w) : null,
                      h: meta.h ? Math.round(meta.h) : null,
                      dur: meta.dur ?? null,
                    });
                    if (!reg.ok) return reg.error;
                    applyMedia(v.id, f, meta);
                    setUnpublished(true);
                    return null;
                  }}
                />
              )}
              {aspectOf(v.media) ? (
                <p className="mt-2.5 rounded-lg bg-accent px-2.5 py-2 text-xs font-semibold text-primary">{specLine(v.media)}</p>
              ) : (
                <div className="mt-3">
                  <p className="mb-1.5 text-[13px] font-medium">Feed crop</p>
                  <div className="inline-flex overflow-hidden rounded-lg border bg-surface">
                    {RATIOS.map(([k, l]) => (
                      <button
                        key={k}
                        onClick={() => patchVariant(v.id, { ratio: k as Ratio }, true)}
                        className={cn("px-3 py-1.5 text-xs font-semibold", v.ratio === k ? "bg-primary text-white" : "text-muted-foreground")}
                      >
                        {l}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <Field label="Primary text" htmlFor="v-primary" className="mt-4">
                <Textarea id="v-primary" rows={5} value={v.primaryText} onChange={(e) => patchVariant(v.id, { primaryText: e.target.value })} />
              </Field>
              <Count len={v.primaryText.length} limit={LIMITS.primary} hint="Cuts off ~125 chars in feed" />
              <Field label="Headline" htmlFor="v-headline" className="mt-3">
                <Input id="v-headline" value={v.headline} onChange={(e) => patchVariant(v.id, { headline: e.target.value })} />
              </Field>
              <Count len={v.headline.length} limit={LIMITS.headline} hint="Aim for 27–40" />
              <Field label="Description" htmlFor="v-desc" className="mt-3">
                <Input id="v-desc" value={v.description} onChange={(e) => patchVariant(v.id, { description: e.target.value })} />
              </Field>
              <Count len={v.description.length} limit={LIMITS.description} hint="FB feed only · ~27" />
              <div className="mt-3 grid grid-cols-2 gap-3">
                <Field label="Call to action" htmlFor="v-cta">
                  <Select id="v-cta" value={v.cta} onChange={(e) => patchVariant(v.id, { cta: e.target.value as (typeof CTAS)[number] }, true)}>
                    {CTAS.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </Select>
                </Field>
                <Field label="Display link" htmlFor="v-url">
                  <Input id="v-url" value={v.displayUrl} onChange={(e) => patchVariant(v.id, { displayUrl: e.target.value })} />
                </Field>
              </div>
              <Field label="Destination URL (export only; client doesn't see it)" htmlFor="v-dest" className="mt-3">
                <Input id="v-dest" value={v.destUrl} placeholder="https://yourbrand.com/landing-page" onChange={(e) => patchVariant(v.id, { destUrl: e.target.value })} />
              </Field>
              <Field label="Note to client on this variant (optional)" htmlFor="v-note" className="mt-3">
                <Textarea id="v-note" rows={2} value={v.note} onChange={(e) => patchVariant(v.id, { note: e.target.value })} />
              </Field>

              <p className="mb-1.5 mt-4 text-[13px] font-medium">Status (shown to client when set)</p>
              <div className="flex gap-1.5">
                {(
                  [
                    ["draft", "None", "border-control bg-chip"],
                    ["approved", "Approved", "border-brand bg-brand-tint text-brand"],
                    ["changes", "Changes", "border-danger-ink bg-danger-dot/15 text-danger-ink"],
                  ] as [VariantStatus, string, string][]
                ).map(([k, l, on]) => (
                  <button
                    key={k}
                    onClick={() => patchVariant(v.id, { status: k }, true)}
                    className={cn("flex-1 rounded-lg border bg-surface py-2 text-xs font-semibold", v.status === k && on)}
                  >
                    {l}
                  </button>
                ))}
              </div>

              <div className="mt-4 space-y-1.5">
                {flags.length ? (
                  flags.map((f) => (
                    <p key={f} className="rounded-lg bg-warn-bg px-2.5 py-2 text-xs text-warn-ink">
                      ⚠ {f}
                    </p>
                  ))
                ) : (
                  <p className="rounded-lg bg-brand-tint px-2.5 py-2 text-xs text-brand">✓ No length or common policy issues spotted.</p>
                )}
              </div>
            </Panel>

            <VariantHistory decisions={initial.decisions.filter((d) => d.variantId === v.id)} />
          </div>

          {/* Previews */}
          <div className="min-w-0">
            <div className="sticky top-20 rounded-xl border bg-surface p-4">
              <AdPreviews key={v.id} pageName={review.pageName} logoUrl={logoUrl} v={v} />
            </div>
          </div>
        </div>
      )}

      {showExport && (
        <ExportDialog
          initial={initial.exportSettings}
          title={review.title}
          variants={variants.map((x) => ({
            id: x.id,
            name: x.name,
            headline: x.headline,
            primaryText: x.primaryText,
            description: x.description,
            cta: x.cta,
            displayUrl: x.displayUrl,
            destUrl: x.destUrl,
            status: x.status,
            mediaType: x.media?.type ?? null,
            mediaName: x.media?.name ?? null,
          }))}
          onClose={() => {
            setShowExport(false);
            router.refresh();
          }}
          saveSettings={actions.saveExportSettings}
          saveDest={(id, destUrl) => patchVariant(id, { destUrl })}
          loadBundle={async () => {
            await flushAll();
            return actions.exportBundle();
          }}
        />
      )}
      <span className="sr-only" aria-live="polite">{saveLabel}</span>
      <input type="hidden" value={reviewId} readOnly />
    </div>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border bg-surface p-4">
      <h2 className="mb-3 text-[15px] font-semibold text-foreground">{title}</h2>
      {children}
    </section>
  );
}

function Count({ len, limit, hint }: { len: number; limit: { soft: number; hard: number }; hint: string }) {
  const tone = lengthTone(len, limit);
  return (
    <div className="mt-1 flex justify-between text-xs text-muted-foreground">
      <span className={cn(tone === "bad" && "font-semibold text-danger-ink", tone === "warn" && "font-semibold text-warn-ink")}>{len} chars</span>
      <span>{hint}</span>
    </div>
  );
}

const when = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

function VariantHistory({ decisions }: { decisions: DecisionRow[] }) {
  if (decisions.length === 0) return null;
  return (
    <Panel title="Client feedback on this variant">
      <ol className="space-y-3">
        {decisions.map((d) => (
          <li key={d.id} className="text-sm">
            <p>
              <span className={cn("mr-1.5 inline-block h-2 w-2 rounded-full", d.decision === "approved" ? "bg-success" : "bg-danger-dot")} />
              <span className="font-medium text-foreground">{d.onBehalfOf ?? d.userName ?? "Client"}</span>{" "}
              {d.decision === "approved" ? "approved" : "requested changes"}
            </p>
            {d.note && <p className="mt-0.5 whitespace-pre-line text-muted-foreground">“{d.note}”</p>}
            <p className="mt-0.5 text-xs text-muted-foreground">
              {when.format(new Date(d.createdAt))}
              {d.onBehalfOf && d.userName ? ` · recorded by ${d.userName}` : ""}
            </p>
          </li>
        ))}
      </ol>
    </Panel>
  );
}
