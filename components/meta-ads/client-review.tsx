"use client";

import { Check } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { VariantStatus } from "@/modules/meta-ads/meta";
import { AdPreviews, type PreviewVariant } from "./ad-previews";

export interface DecisionRow {
  id: string;
  variantId: string;
  decision: "approved" | "changes_requested";
  note: string | null;
  onBehalfOf: string | null;
  userName: string | null;
  userIsStaff: boolean;
  createdAt: string;
}

type DecideFn = (
  variantId: string,
  input: { decision: "approved" | "changes_requested"; note?: string; onBehalfOf?: string }
) => Promise<{ ok: boolean; error?: string }>;

export interface ClientReviewProps {
  title: string;
  pageName: string;
  intro: string;
  logoUrl: string | null;
  variants: PreviewVariant[];
  decisions: DecisionRow[];
  updatedAt?: string | null;
  /** client = can decide; staff = can record on behalf; preview = read-only draft preview. */
  mode: "client" | "staff" | "preview";
  approvers?: { name: string; title: string | null }[];
  decide?: DecideFn;
}

export const STATUS_DOT: Record<VariantStatus, string> = {
  draft: "bg-gray-400",
  approved: "bg-emerald-600",
  changes: "bg-red-600",
};

const when = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export function ClientReview(p: ClientReviewProps) {
  const [active, setActive] = useState(0);
  const v = p.variants[Math.min(active, p.variants.length - 1)];
  if (!v) return <p className="text-sm text-muted-foreground">No variants yet.</p>;
  const history = p.decisions.filter((d) => d.variantId === v.id);
  const initials = p.pageName.split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase();

  return (
    <div>
      <div className="mb-1 flex items-center gap-3.5">
        <span className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-full bg-brand-teal text-base font-bold text-white">
          {p.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={p.logoUrl} alt="" className="h-full w-full object-cover" />
          ) : (
            initials
          )}
        </span>
        <div className="min-w-0">
          <h2 className="font-serif text-2xl font-medium leading-tight text-brand-ink">{p.title}</h2>
          <p className="text-sm text-muted-foreground">
            {p.pageName} · {p.variants.length} variant{p.variants.length === 1 ? "" : "s"} for review
          </p>
        </div>
      </div>
      {p.intro.trim() && <div className="mt-4 whitespace-pre-wrap rounded-xl border bg-white px-4 py-3.5 leading-relaxed">{p.intro}</div>}

      <div className="mb-4 mt-6 flex flex-wrap gap-1.5" role="tablist" aria-label="Variants">
        {p.variants.map((x, i) => (
          <button
            key={x.id}
            role="tab"
            aria-selected={x.id === v.id}
            onClick={() => setActive(i)}
            className={cn(
              "flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] font-semibold transition",
              x.id === v.id ? "border-brand-ink bg-brand-ink text-white" : "bg-white hover:border-brand-sage"
            )}
          >
            <span className={cn("h-2 w-2 rounded-full", STATUS_DOT[x.status])} />
            {x.name}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0">
          {v.note.trim() && (
            <div className="mb-4 whitespace-pre-wrap rounded-lg border border-brand-mint bg-brand-mint/25 px-3.5 py-2.5 leading-relaxed">{v.note}</div>
          )}
          <div className="rounded-2xl bg-[#E9E6DC] px-4 py-6">
            <AdPreviews key={v.id} pageName={p.pageName} logoUrl={p.logoUrl} v={v} />
          </div>
          <dl className="mt-6 rounded-xl border bg-white p-4 text-sm">
            <CopyRow label="Primary text" value={v.primaryText} />
            <CopyRow label="Headline" value={v.headline} />
            {v.description && <CopyRow label="Description" value={v.description} />}
            <CopyRow label="Call to action" value={v.cta} />
            {v.displayUrl && <CopyRow label="Link" value={v.displayUrl} />}
          </dl>
        </div>

        <aside className="space-y-4">
          <div className="rounded-xl border bg-white p-4">
            <StatusLine status={v.status} />
            {p.mode !== "preview" && p.decide && (
              <Decide key={v.id} variantId={v.id} status={v.status} decide={p.decide} staff={p.mode === "staff"} approvers={p.approvers ?? []} />
            )}
            {p.mode === "preview" && <p className="mt-2 text-xs text-muted-foreground">Clients approve or request changes here.</p>}
          </div>
          {history.length > 0 && (
            <div className="rounded-xl border bg-white p-4">
              <p className="mb-3 text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground">History</p>
              <ol className="space-y-3">
                {history.map((d) => (
                  <li key={d.id} className="text-sm">
                    <p>
                      <span className="font-medium text-brand-ink">{d.onBehalfOf ?? d.userName ?? "Client"}</span>{" "}
                      {d.decision === "approved" ? "approved" : "requested changes"}
                      {d.onBehalfOf && <span className="text-muted-foreground"> (recorded by {d.userName})</span>}
                    </p>
                    {d.note && <p className="mt-0.5 whitespace-pre-line text-muted-foreground">“{d.note}”</p>}
                    <p className="mt-0.5 text-xs text-muted-foreground">{when.format(new Date(d.createdAt))}</p>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </aside>
      </div>

      <p className="mt-8 text-center text-xs text-muted-foreground">
        {p.updatedAt && <>Updated {new Date(p.updatedAt).toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric" })} · </>}
        Prepared by Boldly Media
      </p>
    </div>
  );
}

function CopyRow({ label, value }: { label: string; value: string }) {
  return (
    <>
      <dt className="mt-3 text-[11px] font-bold uppercase tracking-[0.06em] text-muted-foreground first:mt-0">{label}</dt>
      <dd className="mt-1 whitespace-pre-wrap leading-relaxed">{value || <span className="text-muted-foreground">—</span>}</dd>
    </>
  );
}

function StatusLine({ status }: { status: VariantStatus }) {
  if (status === "approved")
    return <span className="inline-block rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-bold text-emerald-900">✓ Approved</span>;
  if (status === "changes")
    return <span className="inline-block rounded-full bg-red-100 px-2.5 py-1 text-xs font-bold text-red-900">Changes requested</span>;
  return <span className="text-sm font-medium text-brand-ink">Waiting for review</span>;
}

function Decide({
  variantId,
  status,
  decide,
  staff,
  approvers,
}: {
  variantId: string;
  status: VariantStatus;
  decide: DecideFn;
  staff: boolean;
  approvers: { name: string; title: string | null }[];
}) {
  const router = useRouter();
  const [mode, setMode] = useState<"approved" | "changes_requested" | null>(null);
  const [note, setNote] = useState("");
  const [behalf, setBehalf] = useState(approvers[0]?.name ?? "");
  const [other, setOther] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  if (!mode) {
    return (
      <div className="mt-3 space-y-2">
        {staff && <p className="text-xs text-muted-foreground">Heard back by email or phone? Record it here.</p>}
        <div className="grid grid-cols-2 gap-2">
          <Button onClick={() => setMode("approved")} className="gap-1.5" variant={status === "approved" ? "outline" : "default"}>
            <Check className="h-4 w-4" /> Approve
          </Button>
          <Button variant="outline" onClick={() => setMode("changes_requested")}>
            Request changes
          </Button>
        </div>
      </div>
    );
  }
  const changes = mode === "changes_requested";
  return (
    <form
      className="mt-3 space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        start(async () => {
          const res = await decide(variantId, {
            decision: mode,
            note: note || undefined,
            onBehalfOf: staff ? (behalf === "__other" ? other : behalf) || undefined : undefined,
          });
          if (!res.ok) setError(res.error ?? "Couldn't save that.");
          else {
            setMode(null);
            setNote("");
            router.refresh();
          }
        });
      }}
    >
      {staff && (
        <Field label="Decision from" htmlFor={`behalf-${variantId}`}>
          <Select id={`behalf-${variantId}`} value={behalf} onChange={(e) => setBehalf(e.target.value)}>
            {approvers.map((a) => (
              <option key={a.name} value={a.name}>
                {a.name}
                {a.title ? ` — ${a.title}` : ""}
              </option>
            ))}
            <option value="__other">Someone else…</option>
          </Select>
          {behalf === "__other" && <Input value={other} onChange={(e) => setOther(e.target.value)} required placeholder="Name" className="mt-2" />}
        </Field>
      )}
      <Field label={changes ? "What needs to change?" : "Note (optional)"} htmlFor={`note-${variantId}`}>
        <Textarea id={`note-${variantId}`} rows={3} value={note} onChange={(e) => setNote(e.target.value)} required={changes} autoFocus />
      </Field>
      <div className="flex gap-2">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : changes ? "Request changes" : "Approve"}
        </Button>
        <Button type="button" variant="ghost" onClick={() => setMode(null)}>
          Cancel
        </Button>
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
    </form>
  );
}
