import { boolean, index, integer, jsonb, pgEnum, pgTable, text, timestamp, unique, uuid, vector } from "drizzle-orm/pg-core";
import { users } from "./auth";
import { projects, rooms } from "./projects";
import { studios } from "./studio";

// link: image taken from a web page. upload: designer's own image. pinterest: pin from a linked board.
// generated: AI concept image. photo: a photo of the room as it is today.
export const inspirationSource = pgEnum("inspiration_source", ["link", "upload", "pinterest", "generated", "photo"]);
export const analysisStatus = pgEnum("analysis_status", ["pending", "analysed", "failed"]);

export const EMBEDDING_DIMENSIONS = 1536;

export type ImageAnalysis = {
  description: string;
  styleTags: string[];
  palette: { hex: string; name: string }[];
  materials: string[];
  mood: string;
};

export const pinterestBoards = pgTable(
  "pinterest_boards",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    studioId: uuid("studio_id")
      .notNull()
      .references(() => studios.id, { onDelete: "cascade" }),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    roomId: uuid("room_id").references(() => rooms.id, { onDelete: "set null" }),
    url: text("url").notNull(),
    username: text("username").notNull(),
    boardSlug: text("board_slug").notNull(),
    title: text("title"),
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
    lastSyncError: text("last_sync_error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("pinterest_boards_project_board").on(t.projectId, t.username, t.boardSlug)],
);

export const inspirationItems = pgTable(
  "inspiration_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    studioId: uuid("studio_id")
      .notNull()
      .references(() => studios.id, { onDelete: "cascade" }),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    roomId: uuid("room_id").references(() => rooms.id, { onDelete: "set null" }),
    source: inspirationSource("source").notNull(),
    // Where the image came from: the page, the pin, or null for uploads.
    sourceUrl: text("source_url"),
    title: text("title"),
    note: text("note"),
    prompt: text("prompt"),
    blobPathname: text("blob_pathname").notNull(),
    contentType: text("content_type").notNull(),
    sizeBytes: integer("size_bytes"),
    pinterestBoardId: uuid("pinterest_board_id").references(() => pinterestBoards.id, { onDelete: "set null" }),
    // Stable id from the source (pin id) so a re-sync never imports the same pin twice.
    externalId: text("external_id"),
    onMoodboard: boolean("on_moodboard").notNull().default(true),
    status: analysisStatus("status").notNull().default("pending"),
    analysis: jsonb("analysis").$type<ImageAnalysis>(),
    embedding: vector("embedding", { dimensions: EMBEDDING_DIMENSIONS }),
    createdBy: text("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("inspiration_project_idx").on(t.projectId, t.createdAt), unique("inspiration_external").on(t.projectId, t.externalId)],
);

export type StyleProfileContent = {
  summary: string;
  keywords: string[];
  palette: { hex: string; name: string }[];
  materials: string[];
  avoid: string[];
  /**
   * Inspiration pictures marked with Add to Style Profile, each with the words and colours (hex) it added, so taking
   * it off removes only those (lib/inspiration/key-images.ts). Stored in the same jsonb, so no column is needed.
   */
  keyImages?: { itemId: string; keywords: string[]; materials: string[]; palette: string[] }[];
};

// One profile for the whole project (roomId null) and optionally one per room.
export const styleProfiles = pgTable(
  "style_profiles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    studioId: uuid("studio_id")
      .notNull()
      .references(() => studios.id, { onDelete: "cascade" }),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    roomId: uuid("room_id").references(() => rooms.id, { onDelete: "cascade" }),
    content: jsonb("content").$type<StyleProfileContent>().notNull(),
    embedding: vector("embedding", { dimensions: EMBEDDING_DIMENSIONS }),
    updatedBy: text("updated_by").references(() => users.id, { onDelete: "set null" }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("style_profiles_scope").on(t.projectId, t.roomId).nullsNotDistinct()],
);
