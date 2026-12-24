// Pure logic ported from the standalone Ad Review tool.
import { describe, expect, it } from "vitest";
import {
  buildBulkCsv,
  CSV_COLUMNS,
  exportFileNames,
  exportProblems,
  feedAspect,
  finalLink,
  flagsFor,
  placementsFor,
  previewLink,
  ratioLabel,
  specLine,
  truncate,
  urlTags,
  withExportDefaults,
  type ExportVariant,
  type Media,
} from "@/modules/meta-ads/meta";

const img = (w: number, h: number): Media => ({ key: "k", type: "image", name: "a.jpg", w, h, dur: null });
const vid = (w: number, h: number, dur: number): Media => ({ key: "k", type: "video", name: "a.mp4", w, h, dur });

describe("placements & ratios", () => {
  it("routes tall creatives to Stories/Reels and the rest to feeds", () => {
    expect(placementsFor(img(1080, 1920))).toEqual(["story"]);
    expect(placementsFor(img(1080, 1350))).toEqual(["fb", "ig"]);
    expect(placementsFor(img(1920, 1080))).toEqual(["fb", "ig"]);
    expect(placementsFor(null)).toEqual(["fb", "ig", "story"]);
  });

  it("labels common ratios and clamps feed aspect to 4:5…1.91:1", () => {
    expect(ratioLabel(1080 / 1920)).toBe("9:16");
    expect(ratioLabel(1080 / 1350)).toBe("4:5");
    expect(ratioLabel(1.5)).toBe("1.50:1");
    expect(feedAspect(img(1080, 1920))).toBe(0.8);
    expect(feedAspect(img(3000, 1000))).toBe(1.91);
  });

  it("describes the creative", () => {
    expect(specLine(vid(1080, 1920, 27.2))).toBe("1080×1920 · 9:16 · Video · 27s → Stories & Reels");
  });
});

describe("copy", () => {
  it("truncates on a word boundary near 125 chars", () => {
    const t = "word ".repeat(40).trim();
    const r = truncate(t, 125);
    expect(r.cut).toBe(true);
    expect(r.text.length).toBeLessThanOrEqual(125);
    expect(r.text.endsWith(" ")).toBe(false);
    expect(truncate("short", 125)).toEqual({ text: "short", cut: false });
  });

  it("flags length, policy and spec issues", () => {
    const f = flagsFor({
      primaryText: "HARVEST ALE IS BACK!! " + "x".repeat(130),
      headline: "A headline that is far too long for a mobile feed",
      description: "",
      media: img(800, 800),
    });
    expect(f.join("\n")).toMatch(/hides behind "See more"/);
    expect(f.join("\n")).toMatch(/wrap or cut off/);
    expect(f.join("\n")).toMatch(/ALL-CAPS/);
    expect(f.join("\n")).toMatch(/exclamation/);
    expect(f.join("\n")).toMatch(/800px wide/);
  });

  it("flags personal-attribute copy and long Stories video", () => {
    const f = flagsFor({ primaryText: "Are you struggling with debt? We can help.", headline: "Help", description: "", media: vid(1080, 1920, 75) });
    expect(f.join("\n")).toMatch(/personal attributes/);
    expect(f.join("\n")).toMatch(/75s is long for Stories/);
  });

  it("is quiet for clean copy and a proper creative", () => {
    expect(flagsFor({ primaryText: "Book your cleaning.", headline: "Spring smiles", description: "", media: img(1080, 1080) })).toEqual([]);
  });
});

describe("Meta bulk export", () => {
  const s = withExportDefaults({ campaign: "NP Spring", adset: "Prospecting", pageId: "1000", siteUrl: "example.com/np", utmCampaign: "np spring" });
  const v = (o: Partial<ExportVariant>): ExportVariant => ({
    name: "Feed Square", headline: "H", primaryText: 'Say "hi"', description: "", cta: "Book Now",
    displayUrl: "example.com", destUrl: "", status: "approved", mediaType: "image", mediaName: "x.JPG", ...o,
  });

  it("builds UTM tags, keeping {{ad.name}} as a Meta macro", () => {
    expect(urlTags(s, "T")).toBe("utm_source=meta&utm_medium=paid_social&utm_campaign=np%20spring&utm_content={{ad.name}}");
    expect(previewLink(v({}), s, "T")).toBe("https://example.com/np?utm_source=meta&utm_medium=paid_social&utm_campaign=np%20spring&utm_content=Feed%20Square");
  });

  it("prefers the variant destination, then the site URL, then the display link", () => {
    expect(finalLink(v({ destUrl: "https://a.test/x" }), s)).toBe("https://a.test/x");
    expect(finalLink(v({}), s)).toBe("https://example.com/np");
    expect(finalLink(v({}), withExportDefaults({}))).toBe("https://example.com");
  });

  it("gives every creative a unique safe file name", () => {
    expect(exportFileNames([v({}), v({}), v({ mediaType: null }), v({ mediaType: "video", mediaName: "c.mov" })])).toEqual([
      "Feed_Square.jpg", "Feed_Square_2.jpg", null, "Feed_Square_3.mov",
    ]);
  });

  it("writes the Ads Manager CSV with BOM, quoting and CTA enums", () => {
    const vs = [v({}), v({ name: "Reel", mediaType: "video", mediaName: "r.mp4", cta: "Get Tickets" })];
    const csv = buildBulkCsv(vs, exportFileNames(vs), s, "T");
    expect(csv.startsWith("﻿")).toBe(true);
    const [head, row1, row2] = csv.slice(1).trim().split("\r\n");
    expect(head.split(",")).toHaveLength(CSV_COLUMNS.length);
    expect(row1).toContain('"Say ""hi"""');
    expect(row1).toContain('"BOOK_TRAVEL"');
    expect(row1).toContain('"o:1000"');
    expect(row2).toContain('"Video Page Post Ad"');
    expect(row2).toContain('"BUY_TICKETS"');
    expect(row2).toContain('"Reel.mp4"');
  });

  it("lists what's missing before export", () => {
    expect(exportProblems([v({})], withExportDefaults({}))).toEqual([
      "Add the campaign name or ID.", "Add the ad set name or ID.", "Add the Facebook Page ID.",
    ]);
    expect(exportProblems([], s)[0]).toMatch(/No variants/);
  });
});
