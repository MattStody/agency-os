// Pure Meta-ad helpers ported from the standalone Ad Review tool: placements,
// aspect ratios, copy/policy flags and the Ads Manager bulk-import CSV.
// No DB or Next imports, so they run in the browser, on the server and in tests.

export const CTAS = [
  "Learn More", "Shop Now", "Sign Up", "Book Now", "Contact Us", "Get Quote", "Get Offer", "Download",
  "Apply Now", "Subscribe", "Donate Now", "Get Tickets", "Watch More", "Send Message", "Call Now", "Order Now",
] as const;
export type Cta = (typeof CTAS)[number];

/** Ads Manager bulk-import enum for each CTA label. */
export const CTA_ENUM: Record<Cta, string> = {
  "Learn More": "LEARN_MORE", "Shop Now": "SHOP_NOW", "Sign Up": "SIGN_UP", "Book Now": "BOOK_TRAVEL",
  "Contact Us": "CONTACT_US", "Get Quote": "GET_QUOTE", "Get Offer": "GET_OFFER", "Download": "DOWNLOAD",
  "Apply Now": "APPLY_NOW", "Subscribe": "SUBSCRIBE", "Donate Now": "DONATE_NOW", "Get Tickets": "BUY_TICKETS",
  "Watch More": "WATCH_MORE", "Send Message": "MESSAGE_PAGE", "Call Now": "CALL_NOW", "Order Now": "ORDER_NOW",
};

export type Ratio = "1x1" | "4x5" | "191x1";
export const RATIOS: [Ratio, string][] = [["1x1", "1:1"], ["4x5", "4:5"], ["191x1", "1.91:1"]];
export type Placement = "fb" | "ig" | "story";
export type VariantStatus = "draft" | "approved" | "changes";

export interface Media {
  key: string;
  type: "image" | "video";
  name: string;
  w: number | null;
  h: number | null;
  dur: number | null;
}

/** The client-facing fields of a variant (also what's frozen into a published snapshot). */
export interface VariantContent {
  id: string;
  name: string;
  primaryText: string;
  headline: string;
  description: string;
  cta: string;
  displayUrl: string;
  note: string;
  status: VariantStatus;
  ratio: Ratio;
  media: Media | null;
}

export interface ReviewContent {
  title: string;
  pageName: string;
  logoKey: string | null;
  intro: string;
  variants: VariantContent[];
}

export function aspectOf(m: Media | null): number | null {
  return m?.w && m?.h ? m.w / m.h : null;
}

/** Which placements a creative suits: tall (< 0.7) → Stories/Reels only, else feeds. Unknown → all. */
export function placementsFor(m: Media | null): Placement[] {
  const a = aspectOf(m);
  if (!a) return ["fb", "ig", "story"];
  return a < 0.7 ? ["story"] : ["fb", "ig"];
}

const KNOWN: [number, string][] = [[9 / 16, "9:16"], [4 / 5, "4:5"], [1, "1:1"], [16 / 9, "16:9"], [1.91, "1.91:1"], [2 / 3, "2:3"], [4 / 3, "4:3"]];
export function ratioLabel(a: number): string {
  let best = KNOWN[0];
  for (const k of KNOWN) if (Math.abs(k[0] - a) < Math.abs(best[0] - a)) best = k;
  return Math.abs(best[0] - a) < 0.02 ? best[1] : `${a.toFixed(2)}:1`;
}

/** Feeds show between 4:5 and 1.91:1; anything outside is cropped to the nearest bound. */
export function feedAspect(m: Media | null): number | null {
  const a = aspectOf(m);
  return a ? Math.min(1.91, Math.max(0.8, a)) : null;
}

export function ratioValue(r: Ratio): number {
  return r === "1x1" ? 1 : r === "4x5" ? 0.8 : 1.91;
}

export function specLine(m: Media | null): string {
  const a = aspectOf(m);
  if (!m || !a) return "";
  const where = placementsFor(m).includes("story") ? "Stories & Reels" : "Facebook & Instagram feeds";
  const kind = m.type === "video" ? `Video${m.dur ? ` · ${Math.round(m.dur)}s` : ""}` : "Image";
  return `${m.w}×${m.h} · ${ratioLabel(a)} · ${kind} → ${where}`;
}

/** Cuts text at ~n chars on a word boundary, as the feed does before "See more". */
export function truncate(t: string, n: number): { text: string; cut: boolean } {
  if (t.length <= n) return { text: t, cut: false };
  let cut = t.slice(0, n);
  const sp = cut.lastIndexOf(" ");
  if (sp > n * 0.7) cut = cut.slice(0, sp);
  return { text: cut, cut: true };
}

export const LIMITS = {
  primary: { soft: 125, hard: 500 },
  headline: { soft: 40, hard: 60 },
  description: { soft: 27, hard: 40 },
} as const;

export function lengthTone(len: number, l: { soft: number; hard: number }): "ok" | "warn" | "bad" {
  return len > l.hard ? "bad" : len > l.soft ? "warn" : "ok";
}

/** Copy, policy and spec warnings shown while editing. Empty array = all clear. */
export function flagsFor(v: Pick<VariantContent, "primaryText" | "headline" | "description" | "media">): string[] {
  const f: string[] = [];
  const p = v.primaryText;
  if (p.length > 125) f.push(`Primary text is ${p.length} chars — anything after ~125 hides behind "See more". Make sure the hook is up front.`);
  if (v.headline.length > 40) f.push(`Headline is ${v.headline.length} chars — likely to wrap or cut off on mobile.`);
  if (v.description.length > 30) f.push(`Description is ${v.description.length} chars — often cut off, and hidden on most placements.`);
  if (!v.headline.trim()) f.push("No headline set.");
  if (/[A-Z]{6,}/.test(p)) f.push("Long ALL-CAPS run in primary text — Meta review may flag it.");
  if (/!{2,}/.test(p + v.headline)) f.push("Repeated exclamation marks can get flagged in Meta review.");
  if (/\byou\b[^.]{0,40}\b(are|have|struggling)\b[^.]{0,30}\b(overweight|debt|depress|anxi|divorc|diabet|bald|acne)/i.test(p)) {
    f.push('Copy may imply personal attributes ("you are/have…") — a common Meta policy rejection.');
  }
  const m = v.media;
  if (!m) {
    f.push("No creative uploaded for this variant.");
    return f;
  }
  const a = aspectOf(m);
  if (a && m.w && m.h) {
    const story = placementsFor(m).includes("story");
    if (story && Math.abs(a - 9 / 16) > 0.03) f.push(`This is ${ratioLabel(a)}. Stories and Reels are 9:16, so the edges will be cropped.`);
    if (!story && a < 0.8) f.push(`This is ${ratioLabel(a)}, taller than 4:5. Feeds will crop the top and bottom to 4:5.`);
    if (a > 1.91) f.push("This is wider than 1.91:1. Feeds will crop the sides.");
    if (story && (m.w < 1080 || m.h < 1920)) f.push(`${m.w}×${m.h} is below the 1080×1920 Meta recommends for Stories and Reels.`);
    if (!story && m.w < 1080) f.push(`${m.w}px wide is below the 1080px Meta recommends for feeds.`);
    if (m.type === "video" && story && m.dur && m.dur > 60) f.push(`${Math.round(m.dur)}s is long for Stories. Each story card shows up to 60 seconds.`);
  }
  return f;
}

export function igHandle(page: string): string {
  return page.toLowerCase().replace(/[^a-z0-9._]/g, "") || "yourbrand";
}

// ---------------------------------------------------------------- export

export interface MetaExportSettings {
  campaign: string;
  campaignId: string;
  adset: string;
  adsetId: string;
  pageId: string;
  status: "PAUSED" | "ACTIVE";
  siteUrl: string;
  displayLink: string;
  utmSource: string;
  utmMedium: string;
  utmCampaign: string;
  utmContent: string;
  utmTerm: string;
  onlyApproved: boolean;
}

export const DEFAULT_EXPORT: MetaExportSettings = {
  campaign: "", campaignId: "", adset: "", adsetId: "", pageId: "", status: "PAUSED",
  siteUrl: "", displayLink: "", utmSource: "meta", utmMedium: "paid_social", utmCampaign: "",
  utmContent: "{{ad.name}}", utmTerm: "", onlyApproved: false,
};

export function withExportDefaults(s: Partial<MetaExportSettings> | null | undefined): MetaExportSettings {
  return { ...DEFAULT_EXPORT, ...(s ?? {}) };
}

export function slug(t: string): string {
  return (t || "ad").replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "_").slice(0, 60) || "ad";
}

export function normUrl(u: string | null | undefined): string {
  const s = (u ?? "").trim();
  if (!s) return "";
  return /^https?:\/\//i.test(s) ? s : `https://${s}`;
}

export function urlTags(s: MetaExportSettings, title: string): string {
  const camp = s.utmCampaign || slug(title).toLowerCase();
  return (
    [
      ["utm_source", s.utmSource],
      ["utm_medium", s.utmMedium],
      ["utm_campaign", camp],
      ["utm_content", s.utmContent],
      ["utm_term", s.utmTerm],
    ] as const
  )
    .filter(([, v]) => (v ?? "").trim())
    .map(([k, v]) => `${k}=${/\{\{.*\}\}/.test(v) ? v.trim() : encodeURIComponent(v.trim())}`)
    .join("&");
}

export interface ExportVariant {
  name: string;
  headline: string;
  primaryText: string;
  description: string;
  cta: string;
  displayUrl: string;
  destUrl: string;
  status: VariantStatus;
  mediaType: "image" | "video" | null;
  mediaName: string | null;
}

export function finalLink(v: Pick<ExportVariant, "destUrl" | "displayUrl">, s: MetaExportSettings): string {
  return normUrl(v.destUrl) || normUrl(s.siteUrl) || normUrl(v.displayUrl);
}

export function previewLink(v: ExportVariant, s: MetaExportSettings, title: string): string {
  const l = finalLink(v, s);
  if (!l) return "";
  const t = urlTags(s, title).replace(/\{\{ad\.name\}\}/g, encodeURIComponent(v.name));
  return t ? `${l}${l.includes("?") ? "&" : "?"}${t}` : l;
}

/** What's missing before an export can run (empty = ready). */
export function exportProblems(variants: ExportVariant[], s: MetaExportSettings): string[] {
  const p: string[] = [];
  if (variants.length === 0) p.push('No variants to export. Untick "Only approved" or approve some first.');
  if (!s.campaign && !s.campaignId) p.push("Add the campaign name or ID.");
  if (!s.adset && !s.adsetId) p.push("Add the ad set name or ID.");
  if (!s.pageId) p.push("Add the Facebook Page ID.");
  const noLink = variants.filter((v) => !finalLink(v, s)).map((v) => v.name);
  if (noLink.length) p.push(`Add a website URL (or a destination for ${noLink.join(", ")}).`);
  return p;
}

const EXT_OK = /^(mp4|mov|webm|m4v|jpg|jpeg|png|webp|gif)$/;

/** Unique, Ads-Manager-safe creative file names, one per variant with media. */
export function exportFileNames(variants: ExportVariant[]): (string | null)[] {
  const used = new Set<string>();
  return variants.map((v) => {
    if (!v.mediaType) return null;
    const ext0 = (v.mediaName?.split(".").pop() ?? "").toLowerCase();
    const ext = EXT_OK.test(ext0) ? ext0 : v.mediaType === "video" ? "mp4" : "jpg";
    const base = slug(v.name);
    let k = base;
    let i = 2;
    while (used.has(k)) k = `${base}_${i++}`;
    used.add(k);
    return `${k}.${ext}`;
  });
}

const csvCell = (x: unknown) => `"${String(x ?? "").replace(/"/g, '""')}"`;

export const CSV_COLUMNS = [
  "Campaign ID", "Campaign Name", "Ad Set ID", "Ad Set Name", "Ad Name", "Ad Status", "Creative Type",
  "Link Object ID", "Title", "Body", "Link Description", "Display Link", "Link", "Call to Action",
  "Image File Name", "Video File Name", "URL Tags",
] as const;

/** Ads Manager "Import ads in bulk" CSV (UTF-8 with BOM, CRLF). */
export function buildBulkCsv(variants: ExportVariant[], files: (string | null)[], s: MetaExportSettings, title: string): string {
  const tags = urlTags(s, title);
  const lines = [CSV_COLUMNS.map(csvCell).join(",")];
  variants.forEach((v, i) => {
    const file = files[i];
    const vid = v.mediaType === "video";
    const row: Record<(typeof CSV_COLUMNS)[number], string> = {
      "Campaign ID": s.campaignId ? `cg:${s.campaignId}` : "",
      "Campaign Name": s.campaign,
      "Ad Set ID": s.adsetId ? `c:${s.adsetId}` : "",
      "Ad Set Name": s.adset,
      "Ad Name": v.name,
      "Ad Status": s.status === "ACTIVE" ? "ACTIVE" : "PAUSED",
      "Creative Type": vid ? "Video Page Post Ad" : "Link Page Post Ad",
      "Link Object ID": s.pageId ? `o:${s.pageId}` : "",
      Title: v.headline,
      Body: v.primaryText,
      "Link Description": v.description,
      "Display Link": s.displayLink || v.displayUrl,
      Link: finalLink(v, s),
      "Call to Action": CTA_ENUM[v.cta as Cta] ?? "LEARN_MORE",
      "Image File Name": file && !vid ? file : "",
      "Video File Name": file && vid ? file : "",
      "URL Tags": tags,
    };
    lines.push(CSV_COLUMNS.map((c) => csvCell(row[c])).join(","));
  });
  return `﻿${lines.join("\r\n")}\r\n`;
}

export function exportReadme(title: string, count: number, s: MetaExportSettings): string {
  return `Meta export: ${title}
Ads: ${count} (created ${s.status === "ACTIVE" ? "ACTIVE" : "PAUSED"})

1. Ads Manager > Media library (this ad account): upload every file in /creatives without renaming.
2. Make sure the campaign "${s.campaign || s.campaignId}" and ad set "${s.adset || s.adsetId}" exist.
3. Ads Manager > Export & import > Import ads in bulk > choose meta-bulk-import.csv.
4. Video ads: choose a thumbnail after import.
5. Check targeting, ad count and statuses, then publish.

If the import rejects a column, export one existing ad from this ad account and compare its columns.
`;
}
