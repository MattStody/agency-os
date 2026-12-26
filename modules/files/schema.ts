// Drizzle mirror of db/migrations/0010_client_files.sql (the source of truth).
import { integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { clients, users } from "@/lib/db/schema";

export const clientDriveFolders = pgTable("client_drive_folders", {
  clientId: uuid("client_id")
    .primaryKey()
    .references(() => clients.id, { onDelete: "cascade" }),
  rootFolderId: text("root_folder_id").notNull(),
  rootName: text("root_name").notNull(),
  sharedFolderId: text("shared_folder_id").notNull(),
  inboxFolderId: text("inbox_folder_id").notNull(),
  approvedFolderId: text("approved_folder_id").notNull(),
  linkedBy: uuid("linked_by").references(() => users.id, { onDelete: "set null" }),
  linkedAt: timestamp("linked_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
export type ClientDriveFolders = typeof clientDriveFolders.$inferSelect;

export const DELIVERY_STATUSES = ["pending", "sending", "done", "failed", "skipped"] as const;
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];

export const driveDeliveries = pgTable("drive_deliveries", {
  id: uuid("id").primaryKey().defaultRandom(),
  clientId: uuid("client_id")
    .notNull()
    .references(() => clients.id, { onDelete: "cascade" }),
  sourceKey: text("source_key").notNull().unique(),
  label: text("label").notNull(),
  status: text("status").$type<DeliveryStatus>().notNull().default("pending"),
  attempts: integer("attempts").notNull().default(0),
  lastError: text("last_error"),
  driveFileIds: text("drive_file_ids").array().notNull().default([]),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  deliveredAt: timestamp("delivered_at", { withTimezone: true }),
});
export type DriveDelivery = typeof driveDeliveries.$inferSelect;
