import { sql } from "drizzle-orm";
import { index, integer, jsonb, numeric, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid, vector } from "drizzle-orm/pg-core";
import type { PictureUnderstanding } from "@/lib/pictures/understanding";
import { EMBEDDING_DIMENSIONS } from "./inspiration";
import { projects, rooms } from "./projects";
import { studios } from "./studio";

// What the studio knows about every picture in a project: what is in it, written out in words and tags, and a vector
// in the same space as the catalogue's product looks, so a picture can be searched by words, compared with other
// pictures, and matched to products. Studio side only. Never shown in the client portal.
//
// One table for every kind of picture, keyed by where the picture lives (source) and that row's id, rather than a
// table or a set of columns per kind. Every search, Shop This Photo and the nightly sweep then read one table through
// one vector index, scoped by studio and project, whatever the picture is. The source rows stay exactly as they were.
//
// site_photo: project_photos (listing photos and uploads). visit_photo: a photo on a site visit (site_visit_items).
// floor_plan: the uploaded file of a floor plan. render: a finished render. tour_room: a photo tour room's 360 degree
// picture. inspiration: an inspiration image, so Shop This Photo can find its pieces too.
export const pictureSource = pgEnum("picture_source", ["site_photo", "visit_photo", "floor_plan", "render", "tour_room", "inspiration"]);

// pending: waiting to be looked at. ready: understood and searchable. failed: given up on after several tries.
export const pictureStatus = pgEnum("picture_status", ["pending", "ready", "failed"]);

export const projectPictures = pgTable(
  "project_pictures",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    studioId: uuid("studio_id")
      .notNull()
      .references(() => studios.id, { onDelete: "cascade" }),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    roomId: uuid("room_id").references(() => rooms.id, { onDelete: "set null" }),
    source: pictureSource("source").notNull(),
    sourceId: uuid("source_id").notNull(),
    // The file that was looked at. A different file now (a render made again, a new tour picture) means look again.
    pathname: text("pathname").notNull(),
    status: pictureStatus("status").notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    understanding: jsonb("understanding").$type<PictureUnderstanding>(),
    // Short tags for filtering: room type, styles, materials, colours and the types of piece seen.
    tags: text("tags").array().notNull().default(sql`'{}'::text[]`),
    // The words the vector was made from. Also searched by words.
    text: text("text"),
    embedding: vector("embedding", { dimensions: EMBEDDING_DIMENSIONS }),
    model: text("model"),
    // What looking at it cost, as the AI Gateway reported it, in US dollars. The nightly sweep stops at its limit.
    costUsd: numeric("cost_usd", { precision: 10, scale: 4 }),
    error: text("error"),
    understoodAt: timestamp("understood_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("project_pictures_source_idx").on(t.source, t.sourceId),
    index("project_pictures_project_idx").on(t.studioId, t.projectId, t.source),
    index("project_pictures_status_idx").on(t.status, t.attempts),
    index("project_pictures_embedding_hnsw_idx").using("hnsw", t.embedding.op("vector_cosine_ops")),
    index("project_pictures_tags_idx").using("gin", t.tags),
    index("project_pictures_text_trgm_idx").using("gin", t.text.op("gin_trgm_ops")),
  ],
);
