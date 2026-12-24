// Demo Meta ad reviews: a published Harbourline review (Priya can approve it)
// and an unpublished Escarpment draft. Owner connection; media from public/demo-media.
import { sql } from "drizzle-orm";
import { activityLog, notifications } from "@/lib/db/schema";
import { rowsOf, type Db } from "@/lib/db/types";
import { DEMO_PREFIX } from "@/lib/storage";
import { adReviewDecisions, adReviews, adReviewVariants, type AdReviewVariant } from "@/modules/meta-ads/schema";
import { buildSnapshot } from "@/modules/meta-ads/service";
import { DEMO_IDS } from "./data";

export const DEMO_REVIEW_IDS = {
  harbourline: "50000000-0000-4000-8000-000000000001",
  escarpment: "50000000-0000-4000-8000-000000000002",
} as const;

const H = 3600_000;
const ago = (ms: number) => new Date(Date.now() - ms);
/** Deterministic variant ids: 6…<review#><variant#>. */
const vid = (review: string, n: number) => `6${review.slice(1, -4)}${review.slice(-2)}${String(n).padStart(2, "0")}`;

const HARBOURLINE_COPY = {
  primaryText:
    "New to Harbourline? Book your first cleaning this spring and take home a professional whitening kit on us.\n\nThree Hamilton clinics · evening and Saturday appointments · direct billing to most insurers.",
  headline: "Your smile, seen this spring",
  description: "Free whitening kit with first cleaning",
  cta: "Book Now",
  displayUrl: "harbourline-dental.example",
  destUrl: "https://harbourline-dental.example/new-patients",
};

export async function seedMetaAds(db: Db): Promise<{ inserted: boolean }> {
  const existing = rowsOf(await db.execute(sql`select 1 from ad_reviews where id = ${DEMO_REVIEW_IDS.harbourline}`));
  if (existing.length > 0) return { inserted: false };
  const C = DEMO_IDS.clients;
  const U = DEMO_IDS.users;
  const R = DEMO_REVIEW_IDS;

  await db.transaction(async (tx) => {
    // --- Harbourline: published 1 day ago, one variant approved since.
    await tx.insert(adReviews).values({
      id: R.harbourline,
      clientId: C.harbourline,
      title: "Spring new-patient campaign — Round 1",
      pageName: "Harbourline Dental Group",
      intro: "Hi Priya! Here are the spring ads in each size we'll run. Approve each one, or tell us what to change.",
      createdBy: U.specialist,
      createdAt: ago(30 * H),
      metaExport: { campaign: "NP Spring 2027", adset: "Prospecting · 25km", siteUrl: "https://harbourline-dental.example/new-patients", utmCampaign: "np_spring" },
    });
    const hv: (typeof adReviewVariants.$inferInsert)[] = [
      { id: vid(R.harbourline, 1), sortOrder: 0, name: "Feed-Square", ...HARBOURLINE_COPY, mediaKey: `${DEMO_PREFIX}harbourline-spring-offer.jpg`, mediaType: "image" as const, mediaName: "Feed-Square.jpg", mediaW: 1080, mediaH: 1080, mediaSize: 58361 },
      { id: vid(R.harbourline, 2), sortOrder: 1, name: "Feed-Portrait", ...HARBOURLINE_COPY, headline: "Book your first cleaning", mediaKey: `${DEMO_PREFIX}harbourline-spring-4x5.jpg`, mediaType: "image" as const, mediaName: "Feed-Portrait.jpg", mediaW: 1080, mediaH: 1350, mediaSize: 53997 },
      { id: vid(R.harbourline, 3), sortOrder: 2, name: "Story-Static", ...HARBOURLINE_COPY, note: "Text sits inside the Story safe zones.", mediaKey: `${DEMO_PREFIX}harbourline-spring-story.jpg`, mediaType: "image" as const, mediaName: "Story-Static.jpg", mediaW: 1080, mediaH: 1920, mediaSize: 59439 },
      { id: vid(R.harbourline, 4), sortOrder: 3, name: "Reel-Dr-Bell", ...HARBOURLINE_COPY, primaryText: "Dr. Bell's 3 signs you're overdue for a cleaning. New patients get a free whitening kit this spring.", mediaKey: `${DEMO_PREFIX}harbourline-cleaning-clip.mp4`, mediaType: "video" as const, mediaName: "Reel-Dr-Bell.mp4", mediaW: 540, mediaH: 960, mediaDur: 12, mediaSize: 87059 },
    ].map((v) => ({ ...v, reviewId: R.harbourline, clientId: C.harbourline, autoName: false, createdAt: ago(30 * H) }));
    const inserted = await tx.insert(adReviewVariants).values(hv).returning();
    const [review] = await tx.select().from(adReviews).where(sql`id = ${R.harbourline}`);
    const ordered = inserted.sort((a, b) => a.sortOrder - b.sortOrder) as AdReviewVariant[];
    await tx
      .update(adReviews)
      .set({ status: "published", publishedSnapshot: buildSnapshot(review, ordered), publishedAt: ago(24 * H), publishedBy: U.specialist })
      .where(sql`id = ${R.harbourline}`);
    await tx.insert(adReviewDecisions).values([
      { reviewId: R.harbourline, variantId: vid(R.harbourline, 1), clientId: C.harbourline, userId: U.harbourlineClient, decision: "approved", note: "Love it.", createdAt: ago(20 * H) },
      { reviewId: R.harbourline, variantId: vid(R.harbourline, 4), clientId: C.harbourline, userId: U.harbourlineClient, decision: "changes_requested", note: "Can the reel open on Dr. Bell smiling instead of the title card?", createdAt: ago(19 * H) },
    ]);
    // The trigger mirrors decisions onto variant status, which bumps updated_at; keep the
    // snapshot in sync so the demo doesn't show "unpublished changes" for decisions alone.
    const after = await tx.select().from(adReviewVariants).where(sql`review_id = ${R.harbourline}`).orderBy(adReviewVariants.sortOrder);
    const [rv] = await tx.select().from(adReviews).where(sql`id = ${R.harbourline}`);
    await tx.update(adReviews).set({ publishedSnapshot: buildSnapshot(rv, after) }).where(sql`id = ${R.harbourline}`);

    // --- Escarpment: a draft Boldly is still building.
    await tx.insert(adReviews).values({
      id: R.escarpment,
      clientId: C.escarpment,
      title: "Harvest Ale launch — Round 1",
      pageName: "Escarpment Brewing Co.",
      intro: "",
      createdBy: U.admin,
      createdAt: ago(3 * H),
    });
    const files = ["escarpment-harvest-1.jpg", "escarpment-harvest-2.jpg", "escarpment-harvest-3.jpg"];
    const sizes = [48836, 52784, 51464];
    await tx.insert(adReviewVariants).values(
      files.map((f, i) => ({
        id: vid(R.escarpment, i + 1),
        reviewId: R.escarpment,
        clientId: C.escarpment,
        sortOrder: i,
        name: `Harvest-${i + 1}`,
        primaryText: "HARVEST ALE IS BACK!! Grab a pint at the taproom or a four-pack to go — limited run.",
        headline: "Harvest Ale is back for the season",
        description: "Limited release · 6.2% ABV",
        cta: "Learn More",
        displayUrl: "escarpment-brewing.example",
        mediaKey: `${DEMO_PREFIX}${f}`,
        mediaType: "image" as const,
        mediaName: `Harvest-${i + 1}.jpg`,
        mediaW: 1080,
        mediaH: 1080,
        mediaSize: sizes[i],
        createdAt: ago(3 * H),
      }))
    );

    await tx.insert(activityLog).values([
      { clientId: C.harbourline, actorId: U.specialist, module: "meta-ads", action: "review.published", entityType: "ad_review", entityId: R.harbourline, summary: "Published Meta ad review “Spring new-patient campaign — Round 1” (4 variants)", createdAt: ago(24 * H) },
      { clientId: C.harbourline, actorId: U.harbourlineClient, module: "meta-ads", action: "variant.changes_requested", entityType: "ad_review", entityId: R.harbourline, summary: "Requested changes to “Reel-Dr-Bell” (Spring new-patient campaign — Round 1)", createdAt: ago(19 * H) },
    ]);
    await tx.insert(notifications).values({
      userId: U.specialist, clientId: C.harbourline, actorId: U.harbourlineClient, module: "meta-ads", type: "meta_ads.changes_requested",
      title: "Priya Shah requested changes to “Reel-Dr-Bell” in Spring new-patient campaign — Round 1",
      body: "Can the reel open on Dr. Bell smiling instead of the title card?",
      link: `/c/harbourline-dental/meta-ads/${R.harbourline}`, entityType: "ad_review", entityId: R.harbourline, createdAt: ago(19 * H),
    });
  });
  return { inserted: true };
}
