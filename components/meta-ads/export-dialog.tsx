"use client";

// "Export to Meta": Ads Manager bulk-import CSV + a .zip with every creative.
// The zip is built in the browser from signed URLs, so large videos never
// pass through the app server.
import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";
import {
  buildBulkCsv,
  exportFileNames,
  exportProblems,
  exportReadme,
  normUrl,
  previewLink,
  slug,
  type ExportVariant,
  type MetaExportSettings,
} from "@/modules/meta-ads/meta";

type Bundle = { title: string; settings: MetaExportSettings; variants: (ExportVariant & { mediaUrl: string | null })[] };
type R<T> = { ok: true; data: T } | { ok: false; error: string };

export interface ExportDialogProps {
  initial: MetaExportSettings;
  title: string;
  variants: (ExportVariant & { id: string })[];
  onClose: () => void;
  saveSettings: (s: Partial<MetaExportSettings>) => Promise<R<MetaExportSettings>>;
  saveDest: (variantId: string, destUrl: string) => void;
  loadBundle: () => Promise<R<Bundle>>;
}

function download(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function ExportDialog(p: ExportDialogProps) {
  const [s, setS] = useState(p.initial);
  const [dest, setDest] = useState<Record<string, string>>(() => Object.fromEntries(p.variants.map((v) => [v.id, v.destUrl])));
  const [busy, setBusy] = useState<null | "zip" | "csv">(null);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();

  const update = (patch: Partial<MetaExportSettings>) => {
    setS((cur) => ({ ...cur, ...patch }));
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void p.saveSettings(patch), 500);
  };
  useEffect(() => () => clearTimeout(timer.current), []);

  const live = p.variants.map((v) => ({ ...v, destUrl: dest[v.id] ?? v.destUrl }));
  const chosen = live.filter((v) => !s.onlyApproved || v.status === "approved");
  const approvedCount = live.filter((v) => v.status === "approved").length;
  const field = (k: keyof MetaExportSettings, digits = false) => ({
    value: String(s[k] ?? ""),
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => update({ [k]: digits ? e.target.value.replace(/\D/g, "") : e.target.value }),
  });

  async function run(withZip: boolean) {
    setError(null);
    const problems = exportProblems(chosen, s);
    if (problems.length) return setError(problems.join(" "));
    setBusy(withZip ? "zip" : "csv");
    try {
      await p.saveSettings(s);
      const res = await p.loadBundle();
      if (!res.ok) throw new Error(res.error);
      const vs = res.data.variants;
      const files = exportFileNames(vs);
      const csv = buildBulkCsv(vs, files, res.data.settings, res.data.title);
      const base = slug(res.data.title) || "meta-ads";
      if (!withZip) return download(`${base}_meta-bulk-import.csv`, new Blob([csv], { type: "text/csv;charset=utf-8" }));
      const { default: JSZip } = await import("jszip");
      const zip = new JSZip();
      for (const [i, v] of vs.entries()) {
        if (!files[i] || !v.mediaUrl) continue;
        const r = await fetch(v.mediaUrl);
        if (!r.ok) throw new Error(`Couldn't fetch the creative for ${v.name}. Re-upload it and try again.`);
        zip.file(`creatives/${files[i]}`, await r.blob());
      }
      zip.file("meta-bulk-import.csv", csv);
      zip.file("README.txt", exportReadme(res.data.title, vs.length, res.data.settings));
      download(`${base}_meta-export.zip`, await zip.generateAsync({ type: "blob" }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Export failed.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-brand-ink/50 p-4" onClick={(e) => e.target === e.currentTarget && p.onClose()}>
      <div role="dialog" aria-modal aria-labelledby="export-title" className="max-h-[90vh] w-full max-w-[600px] overflow-auto rounded-2xl bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 id="export-title" className="font-serif text-xl font-medium text-brand-ink">Export to Meta</h3>
            <p className="mt-1 text-sm text-muted-foreground">A .zip with every creative plus a bulk-import CSV. One ad per variant, named after the variant.</p>
          </div>
          <button onClick={p.onClose} aria-label="Close" className="rounded p-1 text-muted-foreground hover:text-brand-ink">
            <X className="h-5 w-5" />
          </button>
        </div>

        <Section>Where the ads go</Section>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Campaign name" htmlFor="x-camp"><Input id="x-camp" {...field("campaign")} placeholder="Must match an existing campaign" /></Field>
          <Field label="Campaign ID (optional)" htmlFor="x-campid"><Input id="x-campid" inputMode="numeric" {...field("campaignId", true)} placeholder="1202…" /></Field>
          <Field label="Ad set name" htmlFor="x-set"><Input id="x-set" {...field("adset")} placeholder="Must match an existing ad set" /></Field>
          <Field label="Ad set ID (optional)" htmlFor="x-setid"><Input id="x-setid" inputMode="numeric" {...field("adsetId", true)} placeholder="1202…" /></Field>
          <Field label="Facebook Page ID" htmlFor="x-page"><Input id="x-page" inputMode="numeric" {...field("pageId", true)} placeholder="1000…" /></Field>
          <Field label="Ad status on import" htmlFor="x-status">
            <Select id="x-status" value={s.status} onChange={(e) => update({ status: e.target.value as "PAUSED" | "ACTIVE" })}>
              <option value="PAUSED">Paused</option>
              <option value="ACTIVE">Active</option>
            </Select>
          </Field>
        </div>

        <Section>Links</Section>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Website URL (for variants without their own)" htmlFor="x-site" className="sm:col-span-2"><Input id="x-site" {...field("siteUrl")} placeholder="https://…" /></Field>
          <Field label="Display link (optional)" htmlFor="x-disp" className="sm:col-span-2"><Input id="x-disp" {...field("displayLink")} placeholder="Overrides each variant's" /></Field>
          <Field label="utm_source" htmlFor="x-us"><Input id="x-us" {...field("utmSource")} /></Field>
          <Field label="utm_medium" htmlFor="x-um"><Input id="x-um" {...field("utmMedium")} /></Field>
          <Field label="utm_campaign" htmlFor="x-uc"><Input id="x-uc" {...field("utmCampaign")} placeholder={slug(p.title).toLowerCase()} /></Field>
          <Field label="utm_content" htmlFor="x-uct"><Input id="x-uct" {...field("utmContent")} /></Field>
          <Field label="utm_term (optional)" htmlFor="x-ut" hint="{{ad.name}} is filled in by Meta with each ad's name. Leave a field blank to drop it."><Input id="x-ut" {...field("utmTerm")} /></Field>
        </div>

        <Section>Per-variant destination</Section>
        <div className="space-y-2">
          {live.map((v) => (
            <div key={v.id} className="rounded-lg border px-3 py-2.5">
              <p className="text-[13px] font-semibold">{v.name}</p>
              <Input
                className="mt-1.5"
                value={dest[v.id] ?? ""}
                placeholder={normUrl(s.siteUrl) || normUrl(v.displayUrl) || "https://…"}
                aria-label={`Destination for ${v.name}`}
                onChange={(e) => {
                  setDest((d) => ({ ...d, [v.id]: e.target.value }));
                  p.saveDest(v.id, e.target.value);
                }}
              />
              <p className="mt-1 break-all text-xs text-muted-foreground">{previewLink(v, s, p.title) || "No URL yet"}</p>
            </div>
          ))}
        </div>

        <label className="mt-4 flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" checked={s.onlyApproved} onChange={(e) => update({ onlyApproved: e.target.checked })} className="accent-brand-ink" />
          Only variants marked Approved ({approvedCount} of {live.length})
        </label>
        {error && <p className="mt-3 text-sm text-destructive">{error}</p>}
        <div className="mt-4 flex flex-wrap gap-2">
          <Button onClick={() => run(true)} disabled={!!busy}>{busy === "zip" ? "Preparing…" : "Download .zip"}</Button>
          <Button variant="outline" onClick={() => run(false)} disabled={!!busy}>{busy === "csv" ? "Preparing…" : "CSV only"}</Button>
          <Button variant="ghost" onClick={p.onClose}>Close</Button>
        </div>
        <div className="mt-5 text-sm">
          <p className="font-semibold">Then in Ads Manager:</p>
          <ol className="mt-1 list-decimal space-y-0.5 pl-5 text-muted-foreground">
            <li>Upload everything in the <b>creatives</b> folder to the ad account&rsquo;s Media library, keeping the file names.</li>
            <li>Make sure the campaign and ad set exist (or fill in their IDs above).</li>
            <li>Export &amp; import → Import ads in bulk → choose <b>meta-bulk-import.csv</b>.</li>
            <li>For video ads, pick a thumbnail. Review everything, then publish.</li>
          </ol>
        </div>
      </div>
    </div>
  );
}

function Section({ children }: { children: React.ReactNode }) {
  return <h4 className="mb-2 mt-5 text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground">{children}</h4>;
}
