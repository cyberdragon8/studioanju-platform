import { boolean, index, integer, jsonb, numeric, pgEnum, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import type { RenderCheck } from "@/lib/renders/check-rules";
import type { RenderSettings } from "@/lib/renders/studio";
import { users } from "./auth";
import { projects, rooms } from "./projects";
import { roomSchemes } from "./schemes";
import { studios } from "./studio";

export const renderStatus = pgEnum("render_status", ["generating", "ready", "failed"]);
// photo: a photo of the room as it is now. view: a view captured from the 3D plan. none: from the description alone.
export const renderBase = pgEnum("render_base", ["photo", "view", "none"]);

// supplierName is missing on renders made before 18 Dec 2026, variantId on those made before 19 Dec 2026.
// variantId says exactly which product was shown, so a scheme's render can be checked against its pieces.
// quantity is how many of the piece the render should show, recorded from 20 Dec 2026.
export type RenderReference = { label: string; productName: string; supplierName?: string; variantId?: string; used: boolean; quantity?: number };

export const renders = pgTable(
  "renders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    studioId: uuid("studio_id")
      .notNull()
      .references(() => studios.id, { onDelete: "cascade" }),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    roomId: uuid("room_id")
      .notNull()
      .references(() => rooms.id, { onDelete: "cascade" }),
    // Set when the render shows a proposed scheme rather than the room's chosen selections.
    schemeId: uuid("scheme_id").references(() => roomSchemes.id, { onDelete: "cascade" }),
    baseKind: renderBase("base_kind").notNull(),
    // The starting image in the private store. Kept with the render so before and after can be compared.
    basePathname: text("base_pathname"),
    baseContentType: text("base_content_type"),
    notes: text("notes"),
    // Exactly what the model was asked, and which product images were sent, for the record.
    prompt: text("prompt"),
    model: text("model"),
    references: jsonb("references").$type<RenderReference[]>().notNull().default([]),
    resultPathname: text("result_pathname"),
    resultContentType: text("result_content_type"),
    status: renderStatus("status").notNull().default("generating"),
    error: text("error"),
    // For a change to one item: the finished render being changed, and which item.
    editOfPathname: text("edit_of_pathname"),
    editOfContentType: text("edit_of_content_type"),
    editSlotId: uuid("edit_slot_id"),
    // The render this one is a new version of, if any.
    parentId: uuid("parent_id"),
    // What the designer chose in the render studio: the starting point, style words, products left out or added,
    // shape, light, camera and variation. Null on renders made before 21 Dec 2026, which used the older form.
    settings: jsonb("settings").$type<RenderSettings>(),
    favourite: boolean("favourite").notNull().default(false),
    // Resized WebP copies of the finished picture (see lib/catalogue/picture-variants.ts), its size, a blurred preview
    // and what the image model cost, as the AI Gateway reported it, in US dollars. The original stays at full size.
    thumbPathname: text("thumb_pathname"),
    mediumPathname: text("medium_pathname"),
    largePathname: text("large_pathname"),
    width: integer("width"),
    height: integer("height"),
    blur: text("blur"),
    costUsd: numeric("cost_usd", { precision: 10, scale: 4 }),
    createdBy: text("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("renders_room_idx").on(t.roomId, t.createdAt)],
);

// The check made after a render is finished: a vision model compares the picture with each product's own photo
// and lists anything in it that is not one of the products. One row per render. Kept in its own table so renders
// keep working before this table exists. status: checking while it runs, ready with a result, failed after retries.
export const renderChecks = pgTable(
  "render_checks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    studioId: uuid("studio_id")
      .notNull()
      .references(() => studios.id, { onDelete: "cascade" }),
    renderId: uuid("render_id")
      .notNull()
      .unique("render_checks_render_unique")
      .references(() => renders.id, { onDelete: "cascade" }),
    status: text("status").$type<"checking" | "ready" | "failed">().notNull().default("checking"),
    result: jsonb("result").$type<RenderCheck>(),
    model: text("model"),
    // What the check cost, as the AI Gateway reported it, in US dollars.
    costUsd: numeric("cost_usd", { precision: 10, scale: 4 }),
    error: text("error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("render_checks_studio_idx").on(t.studioId)],
);
