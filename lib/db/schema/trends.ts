import { boolean, date, index, integer, jsonb, pgTable, real, text, timestamp, unique, uuid, vector } from "drizzle-orm/pg-core";
import { users } from "./auth";
import { EMBEDDING_DIMENSIONS } from "./inspiration";
import { projects } from "./projects";
import { roomSchemes } from "./schemes";
import { studios } from "./studio";

// Trends: a monthly Trend Brief made from the design press's own feeds, notes and forecasts the studio adds, and the
// studio's own signals (new catalogue arrivals, what its designers choose and save). A brief is a draft until a studio
// admin approves it, and only the latest approved brief may nudge product and finish selection, and only once an admin
// turns that on in Settings, Trends. Every switch is off until then. Kept in its own tables so nothing else changes
// before the migration is run. See lib/trends.

const studioId = () =>
  uuid("studio_id")
    .notNull()
    .references(() => studios.id, { onDelete: "cascade" });
const stamp = (name: string) => timestamp(name, { withTimezone: true });

export type TrendRegion = "AU" | "US" | "EU" | "Global";
export type TrendSourceKind = "magazine" | "website" | "forecast" | "fair";
export type TrendItemKind = "feed" | "note" | "forecast";
export type TrendBriefStatus = "making" | "draft" | "approved" | "failed";
export type TrendThemeKind = "colour" | "material" | "finish" | "form" | "style" | "mood";
export type TrendMomentum = "rising" | "steady" | "fading";
export type TrendStrength = "subtle" | "balanced" | "strong";
export type ProjectTrendMode = "default" | "on" | "off";

/** What a theme rests on: the feed items it came from, and how many of the studio's own signals agree with it. */
export type ThemeEvidence = {
  // sourceId and date (the article's YYYY-MM-DD) are kept on briefs made from 21 December 2026. Older briefs have
  // only the name; the Trends page fills both in from the collected item when it can.
  items: { title: string; url: string | null; source: string; sourceId?: string | null; date?: string | null }[];
  catalogue: number;
  studio: number;
  pinterest: number;
};

/** Plain words a theme is matched on, beside its vector: materials, colour families and style tags. */
export type ThemeAttributes = { materials: string[]; colourFamilies: string[]; styles: string[]; words: string[] };

/** One count in the studio's own signals, such as { name: "oak", n: 14, change: 1.6 } (1.6 times its earlier share). */
export type SignalCount = { name: string; n: number; change?: number | null };
export type SignalGroup = { total: number; styles: SignalCount[]; materials: SignalCount[]; colours: SignalCount[] };
export type BriefSignals = {
  feedItems: number;
  notes: number;
  forecasts: number;
  sources: number;
  catalogue: SignalGroup;
  chosen: SignalGroup;
  inspiration: SignalGroup;
  pinterest: SignalGroup;
};

// The places the studio follows. Seeded from code defaults the first time the Trends page opens (lib/trends/sources.ts).
// A feed address is kept only for an official RSS or Atom feed that was checked to work; the rest are reference links,
// for which an admin can add a short note or a forecast they own a copy of.
export const trendSources = pgTable(
  "trend_sources",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    studioId: studioId(),
    // The seed's own key, such as "dezeen-interiors", or "own-" and a random id for one the studio added.
    key: text("key").notNull(),
    name: text("name").notNull(),
    region: text("region").$type<TrendRegion>().notNull(),
    kind: text("kind").$type<TrendSourceKind>().notNull(),
    website: text("website").notNull(),
    feedUrl: text("feed_url"),
    enabled: boolean("enabled").notNull().default(true),
    // Why it is worth following, from the research (docs/research/interior-design-media.md).
    notes: text("notes"),
    lastCollectedAt: stamp("last_collected_at"),
    lastError: text("last_error"),
    // The source's small logo, read once from its home page's site icon (lib/trends/source-logo.ts) and kept as a
    // 128px PNG in private storage. Null until one is found. logo_checked_at is when it was last looked for, so a
    // site with no usable icon is tried again at most once a month.
    logoPathname: text("logo_pathname"),
    logoCheckedAt: stamp("logo_checked_at"),
    createdAt: stamp("created_at").notNull().defaultNow(),
    updatedAt: stamp("updated_at").notNull().defaultNow(),
  },
  (t) => [unique("trend_sources_studio_key").on(t.studioId, t.key)],
);

// What was collected. From a feed only the headline, link, date and the feed's own short summary are kept: never the
// article, never its pictures (lib/trends/feed.ts, toStoredItem). A note is an admin's own few lines on a source. A
// forecast is what was read from a forecast PDF or picture the studio owns; the file itself is not kept.
export const trendItems = pgTable(
  "trend_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    studioId: studioId(),
    sourceId: uuid("source_id").references(() => trendSources.id, { onDelete: "cascade" }),
    kind: text("kind").$type<TrendItemKind>().notNull(),
    title: text("title").notNull(),
    url: text("url"),
    publishedAt: stamp("published_at"),
    summary: text("summary"),
    // So the same feed item is never kept twice: a hash of its link or id.
    key: text("key").notNull(),
    createdBy: text("created_by").references(() => users.id, { onDelete: "set null" }),
    collectedAt: stamp("collected_at").notNull().defaultNow(),
  },
  (t) => [unique("trend_items_studio_key").on(t.studioId, t.key), index("trend_items_studio_idx").on(t.studioId, t.collectedAt)],
);

// One brief a month (or more, when an admin makes one again). Draft until approved; approval is audited.
export const trendBriefs = pgTable(
  "trend_briefs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    studioId: studioId(),
    // The first day of the month it is for, in Brisbane.
    month: date("month").notNull(),
    status: text("status").$type<TrendBriefStatus>().notNull().default("making"),
    summary: text("summary"),
    signals: jsonb("signals").$type<BriefSignals>(),
    // Where the work is up to while it is being made, and what went wrong if it failed.
    progress: text("progress"),
    error: text("error"),
    model: text("model"),
    estimatedCostUsd: real("estimated_cost_usd"),
    costUsd: real("cost_usd"),
    // Who asked for it. Empty for the monthly job.
    madeBy: text("made_by").references(() => users.id, { onDelete: "set null" }),
    approvedAt: stamp("approved_at"),
    approvedBy: text("approved_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: stamp("created_at").notNull().defaultNow(),
    updatedAt: stamp("updated_at").notNull().defaultNow(),
  },
  (t) => [index("trend_briefs_studio_idx").on(t.studioId, t.month, t.createdAt)],
);

// The themes of a brief. Each has a vector in the same space as each product's look vector (products.look_embedding,
// made from its profile), so a product is compared with a theme directly.
export const trendThemes = pgTable(
  "trend_themes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    studioId: studioId(),
    briefId: uuid("brief_id")
      .notNull()
      .references(() => trendBriefs.id, { onDelete: "cascade" }),
    kind: text("kind").$type<TrendThemeKind>().notNull(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    colourHex: text("colour_hex"),
    momentum: text("momentum").$type<TrendMomentum>().notNull().default("steady"),
    // 0 to 1: how sure the brief is, and how strongly the evidence shows it (used for momentum next month).
    confidence: real("confidence").notNull().default(0.5),
    strength: real("strength").notNull().default(0),
    evidence: jsonb("evidence").$type<ThemeEvidence>().notNull().default({ items: [], catalogue: 0, studio: 0, pinterest: 0 }),
    attributes: jsonb("attributes").$type<ThemeAttributes>().notNull().default({ materials: [], colourFamilies: [], styles: [], words: [] }),
    embedding: vector("embedding", { dimensions: EMBEDDING_DIMENSIONS }),
    position: integer("position").notNull().default(0),
    // Set when an admin added or changed it.
    edited: boolean("edited").notNull().default(false),
    createdAt: stamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("trend_themes_brief_idx").on(t.briefId, t.position), index("trend_themes_embedding_hnsw_idx").using("hnsw", t.embedding.op("vector_cosine_ops"))],
);

// The studio's switches. No row means every switch is off.
export const studioTrendSettings = pgTable("studio_trend_settings", {
  studioId: uuid("studio_id")
    .primaryKey()
    .references(() => studios.id, { onDelete: "cascade" }),
  collect: boolean("collect").notNull().default(false),
  useProducts: boolean("use_products").notNull().default(false),
  useFinishes: boolean("use_finishes").notNull().default(false),
  strength: text("strength").$type<TrendStrength>().notNull().default("subtle"),
  excludeFading: boolean("exclude_fading").notNull().default(false),
  updatedBy: text("updated_by").references(() => users.id, { onDelete: "set null" }),
  updatedAt: stamp("updated_at").notNull().defaultNow(),
});

// A project's own choice: follow the studio, always on, or always off (some clients want timeless, not trendy).
export const projectTrendSettings = pgTable("project_trend_settings", {
  projectId: uuid("project_id")
    .primaryKey()
    .references(() => projects.id, { onDelete: "cascade" }),
  studioId: studioId(),
  mode: text("mode").$type<ProjectTrendMode>().notNull().default("default"),
  updatedBy: text("updated_by").references(() => users.id, { onDelete: "set null" }),
  updatedAt: stamp("updated_at").notNull().defaultNow(),
});

// The one or two approved themes a scheme leans to, as a studio note on its card. Never shown to clients.
export const schemeTrendNotes = pgTable("scheme_trend_notes", {
  schemeId: uuid("scheme_id")
    .primaryKey()
    .references(() => roomSchemes.id, { onDelete: "cascade" }),
  studioId: studioId(),
  briefId: uuid("brief_id").references(() => trendBriefs.id, { onDelete: "set null" }),
  note: text("note").notNull(),
  createdAt: stamp("created_at").notNull().defaultNow(),
});
