"use client";

// Facebook feed, Instagram feed and Stories/Reels mock-ups of one variant.
// Ported from the standalone Ad Review tool. Approximate, not pixel-exact.
import { useState } from "react";
import { cn } from "@/lib/utils";
import {
  feedAspect,
  igHandle,
  placementsFor,
  ratioValue,
  truncate,
  type Placement,
  type VariantContent,
} from "@/modules/meta-ads/meta";

export interface PreviewVariant extends VariantContent {
  mediaUrl: string | null;
}

interface Common {
  pageName: string;
  logoUrl: string | null;
  v: PreviewVariant;
  expanded: boolean;
  onExpand: () => void;
}

function Avatar({ pageName, logoUrl, className }: { pageName: string; logoUrl: string | null; className?: string }) {
  const initials =
    pageName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0])
      .join("")
      .toUpperCase() || "?";
  return (
    <span className={cn("grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-full bg-brand-teal text-[13px] font-bold text-white", className)}>
      {logoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={logoUrl} alt="" className="h-full w-full object-cover" />
      ) : (
        initials
      )}
    </span>
  );
}

function MediaBox({ v, aspect, story }: { v: PreviewVariant; aspect: number; story?: boolean }) {
  return (
    <div className="relative grid place-items-center overflow-hidden bg-[#e4e6eb] text-xs text-[#8a8d91]" style={{ aspectRatio: String(aspect) }}>
      {!v.media || !v.mediaUrl ? (
        <span>No creative uploaded</span>
      ) : v.media.type === "video" ? (
        <video src={v.mediaUrl} autoPlay muted loop playsInline controls className="h-full w-full object-cover" />
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={v.mediaUrl} alt="" className="h-full w-full object-cover" />
      )}
      {story && (
        <>
          <div data-safe className="pointer-events-none absolute inset-x-0 top-0 hidden h-[14%] border border-dashed border-orange-500/90 bg-orange-500/10" />
          <div data-safe className="pointer-events-none absolute inset-x-0 bottom-0 hidden h-[20%] border border-dashed border-orange-500/90 bg-orange-500/10" />
        </>
      )}
    </div>
  );
}

function Primary({ text, expanded, onExpand }: { text: string; expanded: boolean; onExpand: () => void }) {
  const t = expanded ? { text, cut: false } : truncate(text, 125);
  return (
    <>
      {t.text}
      {t.cut && (
        <>
          …{" "}
          <button type="button" onClick={onExpand} className="font-semibold text-[#65676b]">
            See more
          </button>
        </>
      )}
    </>
  );
}

const metaFont = { fontFamily: '-apple-system, "Segoe UI", Helvetica, Arial, sans-serif' };

function FacebookFeed({ pageName, logoUrl, v, expanded, onExpand }: Common) {
  const aspect = feedAspect(v.media) ?? ratioValue(v.ratio);
  return (
    <div className="w-[340px] max-w-full">
      <PvLabel>Facebook Feed</PvLabel>
      <div className="overflow-hidden rounded-[10px] border border-[#dddfe2] bg-white text-[#050505] shadow-sm" style={metaFont}>
        <div className="flex items-center gap-2 px-3 py-2.5">
          <Avatar pageName={pageName} logoUrl={logoUrl} />
          <div>
            <div className="text-sm font-semibold leading-tight">{pageName}</div>
            <div className="text-xs text-[#65676b]">Sponsored · 🌐</div>
          </div>
          <div className="ml-auto font-bold tracking-wider text-[#65676b]">···</div>
        </div>
        <div className="whitespace-pre-wrap break-words px-3 pb-2.5 text-sm leading-[1.34]">
          <Primary text={v.primaryText} expanded={expanded} onExpand={onExpand} />
        </div>
        <MediaBox v={v} aspect={aspect} />
        <div className="flex items-center gap-2.5 bg-[#f0f2f5] px-3 py-2.5">
          <div className="min-w-0 flex-1">
            {v.displayUrl && <div className="truncate text-xs uppercase text-[#65676b]">{v.displayUrl}</div>}
            <div className="line-clamp-2 text-[15px] font-semibold leading-tight">{v.headline}</div>
            {v.description && <div className="truncate text-[13px] text-[#65676b]">{v.description}</div>}
          </div>
          <div className="whitespace-nowrap rounded-md bg-[#e4e6eb] px-3 py-2 text-sm font-semibold">{v.cta}</div>
        </div>
        <div className="flex justify-around border-t border-[#e4e6eb] px-3 py-2 text-[13px] font-semibold text-[#65676b]">
          <span>👍 Like</span>
          <span>💬 Comment</span>
          <span>↗ Share</span>
        </div>
      </div>
    </div>
  );
}

function InstagramFeed({ pageName, logoUrl, v, expanded, onExpand }: Common) {
  const aspect = feedAspect(v.media) ?? ratioValue(v.ratio === "191x1" ? "1x1" : v.ratio);
  const handle = igHandle(pageName);
  return (
    <div className="w-[340px] max-w-full">
      <PvLabel>Instagram Feed</PvLabel>
      <div className="overflow-hidden rounded-[10px] border border-[#dddfe2] bg-white text-[#050505] shadow-sm" style={metaFont}>
        <div className="flex items-center gap-2 px-3 py-2.5">
          <Avatar pageName={pageName} logoUrl={logoUrl} className="h-8 w-8 shadow-[0_0_0_2px_#fff,0_0_0_3.5px_#d62976]" />
          <div>
            <div className="text-[13px] font-semibold leading-tight">{handle}</div>
            <div className="text-xs text-[#65676b]">Sponsored</div>
          </div>
          <div className="ml-auto font-bold tracking-wider text-[#65676b]">···</div>
        </div>
        <MediaBox v={v} aspect={aspect} />
        <div className="flex items-center justify-between border-b border-[#efefef] px-3 py-3 text-sm font-semibold text-[#0866ff]">
          <span>{v.cta}</span>
          <span>›</span>
        </div>
        <div className="px-3 pb-1 pt-2.5 text-lg tracking-[10px] text-[#262626]">♡ ◯ ➤</div>
        <div className="whitespace-pre-wrap break-words px-3 pb-3 pt-0.5 text-sm leading-[1.4]">
          <b className="font-semibold">{handle}</b> <Primary text={v.primaryText} expanded={expanded} onExpand={onExpand} />
        </div>
      </div>
    </div>
  );
}

function Story({ pageName, logoUrl, v }: Common) {
  return (
    <div className="w-[300px] max-w-full">
      <PvLabel>Stories / Reels (9:16)</PvLabel>
      <div className="relative mx-auto overflow-hidden rounded-[14px] bg-[#111] text-white" style={metaFont}>
        <MediaBox v={v} aspect={9 / 16} story />
        <div className="absolute inset-x-0 top-0 bg-gradient-to-b from-black/55 to-transparent px-3 py-2.5">
          <div className="mb-2 flex gap-[3px]">
            <i className="h-0.5 flex-1 rounded bg-white" />
            <i className="h-0.5 flex-1 rounded bg-white/40" />
            <i className="h-0.5 flex-1 rounded bg-white/40" />
          </div>
          <div className="flex items-center gap-2 text-[13px] font-semibold leading-tight">
            <Avatar pageName={pageName} logoUrl={logoUrl} className="h-7 w-7 text-[11px]" />
            <div>
              {pageName}
              <br />
              <small className="font-normal opacity-80">Sponsored</small>
            </div>
          </div>
        </div>
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-b from-transparent to-black/70 px-3.5 pb-4 pt-10 text-center">
          <div className="mb-3 line-clamp-3 whitespace-pre-wrap text-left text-[13px] leading-snug">{v.primaryText}</div>
          <span className="inline-block rounded-full bg-white px-[18px] py-2 text-[13px] font-bold text-[#111]">{v.cta}</span>
        </div>
      </div>
    </div>
  );
}

function PvLabel({ children }: { children: React.ReactNode }) {
  return <div className="mb-2 text-center text-[11px] font-bold uppercase tracking-[0.06em] text-muted-foreground">{children}</div>;
}

const PLACE_LABELS: Record<"all" | Placement, string> = { all: "All", fb: "FB Feed", ig: "IG Feed", story: "Stories / Reels" };

/** Previews + placement filter + Story safe-zone toggle. */
export function AdPreviews({ pageName, logoUrl, v }: { pageName: string; logoUrl: string | null; v: PreviewVariant }) {
  const [place, setPlace] = useState<"all" | Placement>("all");
  const [expanded, setExpanded] = useState(false);
  const [safe, setSafe] = useState(false);
  const available = placementsFor(v.media);
  const current = place === "all" || !available.includes(place) ? "all" : place;
  const show = (p: Placement) => available.includes(p) && (current === "all" || current === p);
  const common = { pageName, logoUrl, v, expanded, onExpand: () => setExpanded(true) };

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        {available.length > 1 ? (
          <div className="inline-flex overflow-hidden rounded-lg border bg-white" role="group" aria-label="Placement">
            {(["all", ...available] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setPlace(k)}
                className={cn("px-3 py-1.5 text-xs font-semibold", current === k ? "bg-brand-ink text-white" : "text-muted-foreground hover:text-brand-ink")}
              >
                {PLACE_LABELS[k]}
              </button>
            ))}
          </div>
        ) : (
          <span />
        )}
        {available.includes("story") && (
          <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <input type="checkbox" checked={safe} onChange={(e) => setSafe(e.target.checked)} className="accent-brand-ink" /> Story safe zones
          </label>
        )}
      </div>
      <div className={cn("flex flex-wrap items-start justify-center gap-6", safe && "[&_[data-safe]]:block")}>
        {show("fb") && <FacebookFeed {...common} />}
        {show("ig") && <InstagramFeed {...common} />}
        {show("story") && <Story {...common} />}
      </div>
      <p className="mt-4 text-center text-xs text-muted-foreground">Previews approximate how Meta displays ads; exact cut-offs vary by device.</p>
    </div>
  );
}
