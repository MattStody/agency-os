import { z } from "zod";
import { CTAS } from "./meta";

export const reviewInputSchema = z.object({
  title: z.string().trim().min(1, "Give the review a title.").max(160),
  pageName: z.string().trim().min(1, "Add the Page / account name.").max(120),
  intro: z.string().max(2000).optional(),
});
export type ReviewInput = z.input<typeof reviewInputSchema>;

/** Partial update of a variant's editable fields (autosaved from the editor). */
export const variantPatchSchema = z
  .object({
    name: z.string().trim().max(80),
    autoName: z.boolean(),
    primaryText: z.string().max(3000),
    headline: z.string().max(255),
    description: z.string().max(255),
    cta: z.enum(CTAS),
    displayUrl: z.string().trim().max(255),
    destUrl: z.string().trim().max(2000),
    note: z.string().max(2000),
    status: z.enum(["draft", "approved", "changes"]),
    ratio: z.enum(["1x1", "4x5", "191x1"]),
  })
  .partial()
  .strict();
export type VariantPatch = z.input<typeof variantPatchSchema>;

export const exportSettingsSchema = z
  .object({
    campaign: z.string().trim().max(200),
    campaignId: z.string().regex(/^\d*$/, "IDs are numbers only.").max(30),
    adset: z.string().trim().max(200),
    adsetId: z.string().regex(/^\d*$/, "IDs are numbers only.").max(30),
    pageId: z.string().regex(/^\d*$/, "IDs are numbers only.").max(30),
    status: z.enum(["PAUSED", "ACTIVE"]),
    siteUrl: z.string().trim().max(2000),
    displayLink: z.string().trim().max(255),
    utmSource: z.string().max(100),
    utmMedium: z.string().max(100),
    utmCampaign: z.string().trim().max(200),
    utmContent: z.string().max(200),
    utmTerm: z.string().max(200),
    onlyApproved: z.boolean(),
  })
  .partial();

export const decisionSchema = z
  .object({
    decision: z.enum(["approved", "changes_requested"]),
    note: z.string().trim().max(5000).optional(),
    onBehalfOf: z.string().trim().max(160).optional(),
  })
  .refine((d) => d.decision !== "changes_requested" || !!d.note, {
    message: "Say what needs to change.",
    path: ["note"],
  });
export type DecisionInput = z.input<typeof decisionSchema>;

export const MEDIA_TYPES: Record<string, { kind: "image" | "video"; ext: string; max: number }> = {
  "image/jpeg": { kind: "image", ext: "jpg", max: 30 * 1024 * 1024 },
  "image/png": { kind: "image", ext: "png", max: 30 * 1024 * 1024 },
  "image/webp": { kind: "image", ext: "webp", max: 30 * 1024 * 1024 },
  "image/gif": { kind: "image", ext: "gif", max: 30 * 1024 * 1024 },
  "video/mp4": { kind: "video", ext: "mp4", max: 1024 * 1024 * 1024 },
  "video/quicktime": { kind: "video", ext: "mov", max: 1024 * 1024 * 1024 },
  "video/webm": { kind: "video", ext: "webm", max: 1024 * 1024 * 1024 },
};

export const uploadSchema = z.object({
  name: z.string().trim().min(1).max(255),
  type: z.string().refine((t) => t in MEDIA_TYPES, "Use JPG, PNG, WebP, GIF, MP4, MOV or WebM."),
  size: z.number().int().positive(),
});
export type UploadInput = z.input<typeof uploadSchema>;

export const registerMediaSchema = z.object({
  key: z.string().min(1).max(512),
  name: z.string().trim().max(255),
  type: z.string(),
  w: z.number().int().positive().max(20000).nullable().optional(),
  h: z.number().int().positive().max(20000).nullable().optional(),
  dur: z.number().min(0).max(60 * 60 * 6).nullable().optional(),
});
export type RegisterMediaInput = z.input<typeof registerMediaSchema>;
