// Meta Ad Approvals business logic. Pattern: permission check → withAccess()
// (RLS) → state checks → write → activity + notifications.
import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, inArray, ne, sql, type SQL } from "drizzle-orm";
import { logActivity } from "@/lib/activity";
import { queueDelivery } from "@/modules/files/delivery";
import { clientContacts, clients, memberships, users } from "@/lib/db/schema";
import { withAccess } from "@/lib/db/scoped";
import type { Db } from "@/lib/db/types";
import { notify } from "@/lib/notifications";
import { assertCan, assertClientAccess, ForbiddenError, type Access } from "@/lib/permissions";
import { getStorage } from "@/lib/storage";
import type { UploadTarget } from "@/lib/storage/types";
import {
  withExportDefaults,
  type ExportVariant,
  type Media,
  type MetaExportSettings,
  type ReviewContent,
  type VariantContent,
  type VariantStatus,
} from "./meta";
import {
  adReviewDecisions,
  adReviews,
  adReviewVariants,
  type AdReview,
  type AdReviewVariant,
  type ReviewStatus,
} from "./schema";
import {
  decisionSchema,
  exportSettingsSchema,
  MEDIA_TYPES,
  registerMediaSchema,
  reviewInputSchema,
  uploadSchema,
  variantPatchSchema,
  type DecisionInput,
  type RegisterMediaInput,
  type ReviewInput,
  type UploadInput,
  type VariantPatch,
} from "./validation";

const MODULE = "meta-ads";

export class ReviewStateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ReviewStateError";
  }
}
class NotFoundError extends Error {
  constructor(what = "Ad review") {
    super(`${what} not found.`);
    this.name = "NotFoundError";
  }
}

export const reviewLink = (slug: string, id: string) => `/c/${slug}/meta-ads/${id}`;
const displayName = (col: unknown) => sql<string | null>`app.display_name(${col})`;
const isStaff = (col: unknown) => sql<boolean>`app.is_staff(${col})`;

function mediaOf(v: AdReviewVariant): Media | null {
  return v.mediaKey && v.mediaType
    ? { key: v.mediaKey, type: v.mediaType, name: v.mediaName ?? "", w: v.mediaW, h: v.mediaH, dur: v.mediaDur }
    : null;
}

export function variantContent(v: AdReviewVariant): VariantContent {
  return {
    id: v.id,
    name: v.name,
    primaryText: v.primaryText,
    headline: v.headline,
    description: v.description,
    cta: v.cta,
    displayUrl: v.displayUrl,
    note: v.note,
    status: v.status,
    ratio: v.ratio,
    media: mediaOf(v),
  };
}

export function buildSnapshot(r: AdReview, variants: AdReviewVariant[]): ReviewContent {
  return {
    title: r.title,
    pageName: r.pageName,
    logoKey: r.logoKey,
    intro: r.intro ?? "",
    variants: variants.map(variantContent),
  };
}

/** Stable JSON (sorted keys) — jsonb doesn't preserve key order. */
function canonical(x: unknown): string {
  if (Array.isArray(x)) return `[${x.map(canonical).join(",")}]`;
  if (x && typeof x === "object") {
    return `{${Object.keys(x)
      .sort()
      .filter((k) => (x as Record<string, unknown>)[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${canonical((x as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(x ?? null);
}

/**
 * True when the draft differs from what the client currently sees. Status is
 * compared against the client's effective status (snapshot + later decisions),
 * so a client's own decision never shows up as an "unpublished change".
 */
export function hasUnpublishedChanges(
  r: AdReview,
  variants: AdReviewVariant[],
  decisions: { variantId: string; decision: "approved" | "changes_requested"; createdAt: Date }[] = []
): boolean {
  if (!r.publishedSnapshot) return true;
  const strip = (c: ReviewContent) => ({ ...c, variants: c.variants.map(({ status: _s, ...v }) => v) });
  if (canonical(strip(buildSnapshot(r, variants))) !== canonical(strip(r.publishedSnapshot))) return true;
  const seen = new Map(effectiveVariants(r, decisions).map((v) => [v.id, v.status]));
  return variants.some((v) => seen.get(v.id) !== v.status);
}

async function loadReview(tx: Db, clientId: string, reviewId: string) {
  const [row] = await tx
    .select({ review: adReviews, clientSlug: clients.slug, clientName: clients.name })
    .from(adReviews)
    .innerJoin(clients, eq(clients.id, adReviews.clientId))
    .where(and(eq(adReviews.id, reviewId), eq(adReviews.clientId, clientId)));
  if (!row) throw new NotFoundError();
  return row;
}

async function loadVariants(tx: Db, reviewId: string) {
  return tx
    .select()
    .from(adReviewVariants)
    .where(eq(adReviewVariants.reviewId, reviewId))
    .orderBy(asc(adReviewVariants.sortOrder), asc(adReviewVariants.createdAt));
}

async function clientUserIds(tx: Db, clientId: string): Promise<string[]> {
  const rows = await tx
    .select({ id: users.id })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(and(eq(memberships.clientId, clientId), eq(memberships.role, "client_user"), eq(users.isActive, true)));
  return rows.map((r) => r.id);
}

const sign = (key: string | null | undefined) => (key ? getStorage().signedUrl(key) : Promise.resolve(null));

// ------------------------------------------------------------------ reads

export interface ReviewListRow {
  id: string;
  clientId: string;
  clientName: string;
  clientSlug: string;
  title: string;
  status: ReviewStatus;
  publishedAt: Date | null;
  updatedAt: Date;
  variantCount: number;
  approved: number;
  changes: number;
  thumb: { type: "image" | "video"; url: string } | null;
}

export async function listReviews(
  db: Db,
  access: Access,
  opts: { clientId?: string; includeArchived?: boolean } = {}
): Promise<ReviewListRow[]> {
  assertCan(access, "approvals.view");
  if (opts.clientId) assertClientAccess(access, opts.clientId);

  const { reviews, variants, decisions } = await withAccess(db, access, async (tx) => {
    const where: SQL[] = [];
    if (opts.clientId) where.push(eq(adReviews.clientId, opts.clientId));
    if (!opts.includeArchived) where.push(ne(adReviews.status, "archived"));
    const reviews = await tx
      .select({ review: adReviews, clientName: clients.name, clientSlug: clients.slug })
      .from(adReviews)
      .innerJoin(clients, eq(clients.id, adReviews.clientId))
      .where(and(...where))
      .orderBy(desc(adReviews.updatedAt))
      .limit(200);
    const ids = reviews.map((r) => r.review.id);
    const variants =
      access.isInternal && ids.length
        ? await tx.select().from(adReviewVariants).where(inArray(adReviewVariants.reviewId, ids)).orderBy(asc(adReviewVariants.sortOrder))
        : [];
    const decisions = ids.length
      ? await tx
          .select({ variantId: adReviewDecisions.variantId, reviewId: adReviewDecisions.reviewId, decision: adReviewDecisions.decision, createdAt: adReviewDecisions.createdAt })
          .from(adReviewDecisions)
          .where(inArray(adReviewDecisions.reviewId, ids))
          .orderBy(desc(adReviewDecisions.createdAt))
      : [];
    return { reviews, variants, decisions };
  });

  return Promise.all(
    reviews.map(async ({ review: r, clientName, clientSlug }) => {
      // Staff see the live draft; clients see the published snapshot with live decisions.
      const content: VariantContent[] = access.isInternal
        ? variants.filter((v) => v.reviewId === r.id).map(variantContent)
        : effectiveVariants(r, decisions.filter((d) => d.reviewId === r.id));
      const first = content.find((v) => v.media)?.media;
      return {
        id: r.id,
        clientId: r.clientId,
        clientName,
        clientSlug,
        title: access.isInternal ? r.title : (r.publishedSnapshot?.title ?? r.title),
        status: r.status,
        publishedAt: r.publishedAt,
        updatedAt: r.updatedAt,
        variantCount: content.length,
        approved: content.filter((v) => v.status === "approved").length,
        changes: content.filter((v) => v.status === "changes").length,
        thumb: first ? { type: first.type, url: (await sign(first.key))! } : null,
      };
    })
  );
}

/** Snapshot variants with any decision made after publishing applied on top. */
function effectiveVariants(
  r: AdReview,
  decisions: { variantId: string; decision: "approved" | "changes_requested"; createdAt: Date }[]
): VariantContent[] {
  const snap = r.publishedSnapshot?.variants ?? [];
  return snap.map((v) => {
    const latest = decisions.find((d) => d.variantId === v.id); // decisions are newest-first
    const status: VariantStatus =
      latest && r.publishedAt && latest.createdAt > r.publishedAt
        ? latest.decision === "approved"
          ? "approved"
          : "changes"
        : v.status;
    return { ...v, status };
  });
}

export interface DecisionView {
  id: string;
  variantId: string;
  decision: "approved" | "changes_requested";
  note: string | null;
  onBehalfOf: string | null;
  userName: string | null;
  userIsStaff: boolean;
  createdAt: Date;
}

export interface SignedVariant extends VariantContent {
  mediaUrl: string | null;
}

export interface EditorData {
  review: AdReview;
  client: { id: string; name: string; slug: string };
  variants: (SignedVariant & { destUrl: string; autoName: boolean; mediaSize: number | null })[];
  logoUrl: string | null;
  decisions: DecisionView[];
  unpublished: boolean;
  approvers: { name: string; title: string | null }[];
  exportSettings: MetaExportSettings;
}

async function decisionsFor(tx: Db, reviewId: string): Promise<DecisionView[]> {
  const rows = await tx
    .select({
      d: adReviewDecisions,
      userName: displayName(adReviewDecisions.userId),
      userIsStaff: isStaff(adReviewDecisions.userId),
    })
    .from(adReviewDecisions)
    .where(eq(adReviewDecisions.reviewId, reviewId))
    .orderBy(desc(adReviewDecisions.createdAt));
  return rows.map(({ d, userName, userIsStaff }) => ({
    id: d.id,
    variantId: d.variantId,
    decision: d.decision,
    note: d.note,
    onBehalfOf: d.onBehalfOf,
    userName,
    userIsStaff,
    createdAt: d.createdAt,
  }));
}

/** Everything the Boldly editor needs (internal only). */
export async function getEditorData(db: Db, access: Access, clientId: string, reviewId: string): Promise<EditorData> {
  assertCan(access, "approvals.manage");
  assertClientAccess(access, clientId);
  const data = await withAccess(db, access, async (tx) => {
    const { review, clientSlug, clientName } = await loadReview(tx, clientId, reviewId);
    const variants = await loadVariants(tx, reviewId);
    const decisions = await decisionsFor(tx, reviewId);
    const approvers = await tx
      .select({ name: clientContacts.name, title: clientContacts.title })
      .from(clientContacts)
      .where(and(eq(clientContacts.clientId, clientId), eq(clientContacts.isApprover, true)))
      .orderBy(asc(clientContacts.name));
    return { review, clientSlug, clientName, variants, decisions, approvers };
  });
  return {
    review: data.review,
    client: { id: clientId, name: data.clientName, slug: data.clientSlug },
    variants: await Promise.all(
      data.variants.map(async (v) => ({
        ...variantContent(v),
        destUrl: v.destUrl,
        autoName: v.autoName,
        mediaSize: v.mediaSize,
        mediaUrl: await sign(v.mediaKey),
      }))
    ),
    logoUrl: await sign(data.review.logoKey),
    decisions: data.decisions,
    unpublished: hasUnpublishedChanges(data.review, data.variants, data.decisions),
    approvers: data.approvers,
    exportSettings: withExportDefaults(data.review.metaExport),
  };
}

export interface ClientViewData {
  reviewId: string;
  client: { id: string; name: string; slug: string };
  title: string;
  pageName: string;
  intro: string;
  logoUrl: string | null;
  publishedAt: Date;
  variants: SignedVariant[];
  decisions: DecisionView[];
  approvers: { name: string; title: string | null }[];
}

/** The published, client-facing version (what clients see; staff can open it too). */
export async function getClientView(db: Db, access: Access, clientId: string, reviewId: string): Promise<ClientViewData> {
  assertCan(access, "approvals.view");
  assertClientAccess(access, clientId);
  const data = await withAccess(db, access, async (tx) => {
    const { review, clientSlug, clientName } = await loadReview(tx, clientId, reviewId);
    if (review.status !== "published" || !review.publishedSnapshot || !review.publishedAt) {
      throw new NotFoundError();
    }
    const decisions = await decisionsFor(tx, reviewId);
    const approvers = access.isInternal
      ? await tx
          .select({ name: clientContacts.name, title: clientContacts.title })
          .from(clientContacts)
          .where(and(eq(clientContacts.clientId, clientId), eq(clientContacts.isApprover, true)))
      : [];
    return { review, clientSlug, clientName, decisions, approvers };
  });
  const { review } = data;
  const snap = review.publishedSnapshot!;
  const variants = effectiveVariants(review, data.decisions);
  return {
    reviewId,
    client: { id: clientId, name: data.clientName, slug: data.clientSlug },
    title: snap.title,
    pageName: snap.pageName,
    intro: snap.intro,
    logoUrl: await sign(snap.logoKey),
    publishedAt: review.publishedAt!,
    variants: await Promise.all(variants.map(async (v) => ({ ...v, mediaUrl: await sign(v.media?.key) }))),
    decisions: data.decisions.filter((d) => snap.variants.some((v) => v.id === d.variantId)),
    approvers: data.approvers,
  };
}

// ---------------------------------------------------------------- writes

export async function createReview(db: Db, access: Access, clientId: string, input: ReviewInput): Promise<AdReview> {
  assertCan(access, "approvals.manage");
  assertClientAccess(access, clientId);
  const data = reviewInputSchema.parse(input);
  return withAccess(db, access, async (tx) => {
    const [review] = await tx
      .insert(adReviews)
      .values({ clientId, title: data.title, pageName: data.pageName, intro: data.intro ?? "", createdBy: access.userId })
      .returning();
    await tx.insert(adReviewVariants).values({ reviewId: review.id, clientId, name: "Untitled" });
    await logActivity(tx, access, {
      clientId,
      module: MODULE,
      action: "review.created",
      entityType: "ad_review",
      entityId: review.id,
      summary: `Created Meta ad review “${review.title}”`,
    });
    return review;
  });
}

export async function updateReview(db: Db, access: Access, clientId: string, reviewId: string, input: ReviewInput) {
  assertCan(access, "approvals.manage");
  assertClientAccess(access, clientId);
  const data = reviewInputSchema.parse(input);
  await withAccess(db, access, async (tx) => {
    await loadReview(tx, clientId, reviewId);
    await tx
      .update(adReviews)
      .set({ title: data.title, pageName: data.pageName, intro: data.intro ?? "" })
      .where(eq(adReviews.id, reviewId));
  });
}

export async function updateExportSettings(
  db: Db,
  access: Access,
  clientId: string,
  reviewId: string,
  input: Partial<MetaExportSettings>
): Promise<MetaExportSettings> {
  assertCan(access, "approvals.manage");
  assertClientAccess(access, clientId);
  const data = exportSettingsSchema.parse(input);
  return withAccess(db, access, async (tx) => {
    const { review } = await loadReview(tx, clientId, reviewId);
    const merged = withExportDefaults({ ...review.metaExport, ...data });
    await tx.update(adReviews).set({ metaExport: merged }).where(eq(adReviews.id, reviewId));
    return merged;
  });
}

export async function addVariant(
  db: Db,
  access: Access,
  clientId: string,
  reviewId: string,
  opts: { duplicateOf?: string } = {}
): Promise<AdReviewVariant> {
  assertCan(access, "approvals.manage");
  assertClientAccess(access, clientId);
  return withAccess(db, access, async (tx) => {
    await loadReview(tx, clientId, reviewId);
    const variants = await loadVariants(tx, reviewId);
    const sortOrder = Math.max(-1, ...variants.map((v) => v.sortOrder)) + 1;
    const src = opts.duplicateOf ? variants.find((v) => v.id === opts.duplicateOf) : undefined;
    if (opts.duplicateOf && !src) throw new NotFoundError("Variant");
    const base = src ?? variants[variants.length - 1];
    const [created] = await tx
      .insert(adReviewVariants)
      .values(
        src
          ? {
              ...src,
              id: undefined,
              createdAt: undefined,
              updatedAt: undefined,
              name: `${src.name} (copy)`.slice(0, 80),
              autoName: true,
              status: "draft",
              note: "",
              sortOrder,
            }
          : {
              reviewId,
              clientId,
              sortOrder,
              name: "Untitled",
              // Carry the copy forward so a new size/version starts from the last one.
              primaryText: base?.primaryText ?? "",
              headline: base?.headline ?? "",
              description: base?.description ?? "",
              cta: base?.cta ?? "Learn More",
              displayUrl: base?.displayUrl ?? "",
              destUrl: base?.destUrl ?? "",
              ratio: base?.ratio ?? "4x5",
            }
      )
      .returning();
    await tx.update(adReviews).set({ updatedAt: new Date() }).where(eq(adReviews.id, reviewId));
    return created;
  });
}

export async function updateVariant(
  db: Db,
  access: Access,
  clientId: string,
  reviewId: string,
  variantId: string,
  patch: VariantPatch
): Promise<AdReviewVariant> {
  assertCan(access, "approvals.manage");
  assertClientAccess(access, clientId);
  const data = variantPatchSchema.parse(patch);
  if (data.name !== undefined && !data.name) {
    data.name = "Untitled";
    data.autoName = true;
  }
  return withAccess(db, access, async (tx) => {
    await loadReview(tx, clientId, reviewId);
    const [v] = await tx
      .update(adReviewVariants)
      .set(data)
      .where(and(eq(adReviewVariants.id, variantId), eq(adReviewVariants.reviewId, reviewId)))
      .returning();
    if (!v) throw new NotFoundError("Variant");
    return v;
  });
}

export async function deleteVariant(db: Db, access: Access, clientId: string, reviewId: string, variantId: string) {
  assertCan(access, "approvals.manage");
  assertClientAccess(access, clientId);
  await withAccess(db, access, async (tx) => {
    await loadReview(tx, clientId, reviewId);
    const variants = await loadVariants(tx, reviewId);
    if (variants.length < 2) throw new ReviewStateError("A review needs at least one variant.");
    const deleted = await tx
      .delete(adReviewVariants)
      .where(and(eq(adReviewVariants.id, variantId), eq(adReviewVariants.reviewId, reviewId)))
      .returning({ id: adReviewVariants.id });
    if (deleted.length === 0) throw new NotFoundError("Variant");
  });
  // Files stay in storage: a published snapshot may still point at them.
}

const keyPrefix = (clientId: string, reviewId: string, slot: string) => `clients/${clientId}/meta-ads/${reviewId}/${slot}/`;

/** Direct-to-storage upload URL for a variant's creative, or the review logo (slot "logo"). */
export async function createMediaUpload(
  db: Db,
  access: Access,
  clientId: string,
  reviewId: string,
  slot: string,
  input: UploadInput
): Promise<{ key: string; target: UploadTarget }> {
  assertCan(access, "approvals.manage");
  assertClientAccess(access, clientId);
  const file = uploadSchema.parse(input);
  const spec = MEDIA_TYPES[file.type];
  if (slot === "logo" && spec.kind !== "image") throw new ReviewStateError("The logo must be an image.");
  if (file.size > spec.max) throw new ReviewStateError(`That file is too large (max ${Math.round(spec.max / 1048576)} MB).`);
  await withAccess(db, access, async (tx) => {
    await loadReview(tx, clientId, reviewId);
    if (slot !== "logo") {
      const [v] = await tx
        .select({ id: adReviewVariants.id })
        .from(adReviewVariants)
        .where(and(eq(adReviewVariants.id, slot), eq(adReviewVariants.reviewId, reviewId)));
      if (!v) throw new NotFoundError("Variant");
    }
  });
  const key = `${keyPrefix(clientId, reviewId, slot)}${randomUUID()}.${spec.ext}`;
  return { key, target: await getStorage().createUploadTarget(key, file.type, spec.max) };
}

async function verifyUpload(clientId: string, reviewId: string, slot: string, key: string, type: string) {
  const spec = MEDIA_TYPES[type];
  if (!spec) throw new ReviewStateError("Unsupported file type.");
  const prefix = keyPrefix(clientId, reviewId, slot);
  const rest = key.slice(prefix.length);
  if (!key.startsWith(prefix) || !/^[0-9a-f-]{36}\.[a-z0-9]+$/.test(rest) || !rest.endsWith(`.${spec.ext}`)) {
    throw new ForbiddenError("That upload doesn't belong to this review.");
  }
  const stored = await getStorage().stat(key);
  if (!stored) throw new ReviewStateError("The upload didn't finish. Try again.");
  return { spec, size: stored.size };
}

export async function setVariantMedia(
  db: Db,
  access: Access,
  clientId: string,
  reviewId: string,
  variantId: string,
  input: RegisterMediaInput
): Promise<AdReviewVariant> {
  assertCan(access, "approvals.manage");
  assertClientAccess(access, clientId);
  const data = registerMediaSchema.parse(input);
  const { spec, size } = await verifyUpload(clientId, reviewId, variantId, data.key, data.type);
  return withAccess(db, access, async (tx) => {
    await loadReview(tx, clientId, reviewId);
    const [cur] = await tx
      .select()
      .from(adReviewVariants)
      .where(and(eq(adReviewVariants.id, variantId), eq(adReviewVariants.reviewId, reviewId)));
    if (!cur) throw new NotFoundError("Variant");
    const autoNamed = cur.autoName || cur.name === "Untitled" || /^[A-Z]$/.test(cur.name);
    const [v] = await tx
      .update(adReviewVariants)
      .set({
        mediaKey: data.key,
        mediaType: spec.kind,
        mediaName: data.name,
        mediaW: data.w ?? null,
        mediaH: data.h ?? null,
        mediaDur: data.dur ?? null,
        mediaSize: size,
        ...(autoNamed ? { name: data.name.replace(/\.[^.]+$/, "").slice(0, 60) || "Untitled", autoName: true } : {}),
      })
      .where(eq(adReviewVariants.id, variantId))
      .returning();
    return v;
  });
}

export async function setLogo(db: Db, access: Access, clientId: string, reviewId: string, input: RegisterMediaInput) {
  assertCan(access, "approvals.manage");
  assertClientAccess(access, clientId);
  const data = registerMediaSchema.parse(input);
  const { spec } = await verifyUpload(clientId, reviewId, "logo", data.key, data.type);
  if (spec.kind !== "image") throw new ReviewStateError("The logo must be an image.");
  await withAccess(db, access, async (tx) => {
    await loadReview(tx, clientId, reviewId);
    await tx.update(adReviews).set({ logoKey: data.key }).where(eq(adReviews.id, reviewId));
  });
}

/** Freezes the current draft as what the client sees, and tells the client's reviewers. */
export async function publishReview(
  db: Db,
  access: Access,
  clientId: string,
  reviewId: string
): Promise<{ notified: number; firstPublish: boolean }> {
  assertCan(access, "approvals.manage");
  assertClientAccess(access, clientId);
  return withAccess(db, access, async (tx) => {
    const { review, clientSlug } = await loadReview(tx, clientId, reviewId);
    if (review.status === "archived") throw new ReviewStateError("Restore this review before publishing.");
    const variants = await loadVariants(tx, reviewId);
    if (!variants.some((v) => v.mediaKey)) throw new ReviewStateError("Add a creative to at least one variant first.");
    const snapshot = buildSnapshot(review, variants);
    const firstPublish = !review.publishedAt;
    await tx
      .update(adReviews)
      .set({ status: "published", publishedSnapshot: snapshot, publishedAt: new Date(), publishedBy: access.userId })
      .where(eq(adReviews.id, reviewId));
    const notified = await notify(tx, access, {
      recipients: await clientUserIds(tx, clientId),
      clientId,
      module: MODULE,
      type: firstPublish ? "meta_ads.published" : "meta_ads.updated",
      title: `${firstPublish ? "New ads to review" : "Updated ads to review"}: ${snapshot.title}`,
      body: `${snapshot.variants.length} variant${snapshot.variants.length === 1 ? "" : "s"} from Boldly.${snapshot.intro ? `\n\n${snapshot.intro}` : ""}`,
      link: reviewLink(clientSlug, reviewId),
      entityType: "ad_review",
      entityId: reviewId,
    });
    await logActivity(tx, access, {
      clientId,
      module: MODULE,
      action: firstPublish ? "review.published" : "review.republished",
      entityType: "ad_review",
      entityId: reviewId,
      summary: `${firstPublish ? "Published" : "Published changes to"} Meta ad review “${snapshot.title}” (${snapshot.variants.length} variants)`,
      metadata: { notified },
    });
    return { notified, firstPublish };
  });
}

export async function setReviewArchived(db: Db, access: Access, clientId: string, reviewId: string, archived: boolean) {
  assertCan(access, "approvals.manage");
  assertClientAccess(access, clientId);
  await withAccess(db, access, async (tx) => {
    const { review } = await loadReview(tx, clientId, reviewId);
    const status: ReviewStatus = archived ? "archived" : review.publishedSnapshot ? "published" : "draft";
    await tx.update(adReviews).set({ status }).where(eq(adReviews.id, reviewId));
    await logActivity(tx, access, {
      clientId,
      module: MODULE,
      action: archived ? "review.archived" : "review.restored",
      entityType: "ad_review",
      entityId: reviewId,
      summary: `${archived ? "Archived" : "Restored"} Meta ad review “${review.title}”`,
    });
  });
}

/** Client approves / requests changes on one published variant (staff: on a contact's behalf). */
export async function decideVariant(
  db: Db,
  access: Access,
  clientId: string,
  reviewId: string,
  variantId: string,
  input: DecisionInput
) {
  assertCan(access, "approvals.decide");
  assertClientAccess(access, clientId);
  const data = decisionSchema.parse(input);
  if (access.isInternal && !data.onBehalfOf) throw new ForbiddenError("Choose which client contact this decision is from.");
  const onBehalfOf = access.isInternal ? data.onBehalfOf! : null;

  await withAccess(db, access, async (tx) => {
    const { review, clientSlug } = await loadReview(tx, clientId, reviewId);
    const variant = review.status === "published" ? review.publishedSnapshot?.variants.find((v) => v.id === variantId) : undefined;
    if (!variant) throw new ReviewStateError("That variant isn't open for review.");
    await tx.insert(adReviewDecisions).values({
      reviewId,
      variantId,
      clientId,
      userId: access.userId,
      decision: data.decision,
      note: data.note || null,
      onBehalfOf,
    });
    if (data.decision === "approved" && variant.media) {
      await queueDelivery(
        tx,
        access,
        clientId,
        { kind: "ad_variant", reviewId, variantId, mediaKey: variant.media.key },
        `${review.publishedSnapshot!.title} - ${variant.name}`
      );
    }
    const who = onBehalfOf ?? access.name ?? access.email;
    const verb = data.decision === "approved" ? "approved" : "requested changes to";
    await notify(tx, access, {
      recipients: [review.createdBy, review.publishedBy].filter((x): x is string => !!x),
      clientId,
      module: MODULE,
      type: `meta_ads.${data.decision}`,
      title: `${who} ${verb} “${variant.name}” in ${review.publishedSnapshot!.title}`,
      body: data.note || null,
      link: reviewLink(clientSlug, reviewId),
      entityType: "ad_review",
      entityId: reviewId,
    });
    await logActivity(tx, access, {
      clientId,
      module: MODULE,
      action: `variant.${data.decision}`,
      entityType: "ad_review",
      entityId: reviewId,
      summary: onBehalfOf
        ? `Recorded ${onBehalfOf}’s decision on “${variant.name}”: ${data.decision === "approved" ? "approved" : "changes requested"}`
        : `${data.decision === "approved" ? "Approved" : "Requested changes to"} “${variant.name}” (${review.publishedSnapshot!.title})`,
    });
  });
}

/** Variants + signed original-media URLs for the Ads Manager bulk export (built in the browser). */
export async function getExportBundle(db: Db, access: Access, clientId: string, reviewId: string) {
  assertCan(access, "approvals.manage");
  assertClientAccess(access, clientId);
  const { review, variants } = await withAccess(db, access, async (tx) => {
    const { review } = await loadReview(tx, clientId, reviewId);
    return { review, variants: await loadVariants(tx, reviewId) };
  });
  const settings = withExportDefaults(review.metaExport);
  const chosen = variants.filter((v) => !settings.onlyApproved || v.status === "approved");
  return {
    title: review.title,
    settings,
    variants: await Promise.all(
      chosen.map(async (v) => ({
        name: v.name,
        headline: v.headline,
        primaryText: v.primaryText,
        description: v.description,
        cta: v.cta,
        displayUrl: v.displayUrl,
        destUrl: v.destUrl,
        status: v.status,
        mediaType: v.mediaType,
        mediaName: v.mediaName,
        mediaUrl: await sign(v.mediaKey),
      }))
    ) as (ExportVariant & { mediaUrl: string | null })[],
  };
}
