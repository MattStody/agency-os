// Drizzle mirror of db/migrations/0008_meta_ad_reviews.sql (the source of truth).
import { bigint, boolean, integer, jsonb, numeric, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { clients, users } from "@/lib/db/schema";
import type { MetaExportSettings, Ratio, ReviewContent, VariantStatus } from "./meta";

const ts = (name: string) => timestamp(name, { withTimezone: true });

export type ReviewStatus = "draft" | "published" | "archived";

export const adReviews = pgTable("ad_reviews", {
  id: uuid("id").primaryKey().defaultRandom(),
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  pageName: text("page_name").notNull(),
  logoKey: text("logo_key"),
  intro: text("intro"),
  status: text("status").$type<ReviewStatus>().notNull().default("draft"),
  publishedSnapshot: jsonb("published_snapshot").$type<ReviewContent>(),
  publishedAt: ts("published_at"),
  publishedBy: uuid("published_by").references(() => users.id, { onDelete: "set null" }),
  metaExport: jsonb("meta_export").$type<Partial<MetaExportSettings>>().notNull().default({}),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

export const adReviewVariants = pgTable("ad_review_variants", {
  id: uuid("id").primaryKey().defaultRandom(),
  reviewId: uuid("review_id").notNull().references(() => adReviews.id, { onDelete: "cascade" }),
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
  sortOrder: integer("sort_order").notNull().default(0),
  name: text("name").notNull(),
  autoName: boolean("auto_name").notNull().default(true),
  primaryText: text("primary_text").notNull().default(""),
  headline: text("headline").notNull().default(""),
  description: text("description").notNull().default(""),
  cta: text("cta").notNull().default("Learn More"),
  displayUrl: text("display_url").notNull().default(""),
  destUrl: text("dest_url").notNull().default(""),
  note: text("note").notNull().default(""),
  status: text("status").$type<VariantStatus>().notNull().default("draft"),
  ratio: text("ratio").$type<Ratio>().notNull().default("4x5"),
  mediaKey: text("media_key"),
  mediaType: text("media_type").$type<"image" | "video">(),
  mediaName: text("media_name"),
  mediaW: integer("media_w"),
  mediaH: integer("media_h"),
  mediaDur: numeric("media_dur", { precision: 10, scale: 3, mode: "number" }),
  mediaSize: bigint("media_size", { mode: "number" }),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

export const adReviewDecisions = pgTable("ad_review_decisions", {
  id: uuid("id").primaryKey().defaultRandom(),
  reviewId: uuid("review_id").notNull().references(() => adReviews.id, { onDelete: "cascade" }),
  variantId: uuid("variant_id").notNull().references(() => adReviewVariants.id, { onDelete: "cascade" }),
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  decision: text("decision").$type<"approved" | "changes_requested">().notNull(),
  note: text("note"),
  onBehalfOf: text("on_behalf_of"),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export type AdReview = typeof adReviews.$inferSelect;
export type AdReviewVariant = typeof adReviewVariants.$inferSelect;
export type AdReviewDecision = typeof adReviewDecisions.$inferSelect;
