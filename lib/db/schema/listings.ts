import { index, integer, jsonb, pgEnum, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { users } from "./auth";
import { inspirationItems } from "./inspiration";
import { projects, rooms } from "./projects";
import { studios } from "./studio";

// How a property listing reached the studio. upload: files the agent or client sent, dragged in by the designer.
// clipper: read by the Web Clipper from the listing page the designer had open in their own browser.
// domain_api: fetched through Domain's official listings API with the studio's API key.
export const propertyListingSource = pgEnum("property_listing_source", ["upload", "clipper", "domain_api"]);
// staged: the files are stored and waiting in the picker. imported: the designer chose what to keep.
export const propertyListingStatus = pgEnum("property_listing_status", ["staged", "imported"]);
export const projectPhotoTag = pgEnum("project_photo_tag", ["exterior", "interior"]);
export const projectPhotoSource = pgEnum("project_photo_source", ["listing", "upload"]);

// One file waiting in the listing picker. A tag of floor_plan sends it to Floor Plans on import.
export type ListingItemTag = "exterior" | "interior" | "floor_plan";
export type StagedListingItem = {
  key: string;
  pathname: string;
  contentType: string;
  sizeBytes: number;
  /** What the file is, from where it came: a floor plan in the listing's own floor plan list, or a PDF. */
  tag: ListingItemTag;
  /** Set once the picture has been looked at, so it is only looked at once. */
  suggested: boolean;
  roomId: string | null;
  /** The kind of room the picture shows, such as "kitchen", even when the project has no such room yet. */
  roomLabel: string | null;
  caption: string | null;
};

export type ListingImportSummary = { photos: number; floorPlans: number; inspiration: number; planIds: string[] };

export const propertyListings = pgTable(
  "property_listings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    studioId: uuid("studio_id")
      .notNull()
      .references(() => studios.id, { onDelete: "cascade" }),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    source: propertyListingSource("source").notNull(),
    status: propertyListingStatus("status").notNull().default("staged"),
    url: text("url"),
    // The listing's own id on the site it came from, when known.
    externalId: text("external_id"),
    address: text("address"),
    bedrooms: integer("bedrooms"),
    bathrooms: integer("bathrooms"),
    carSpaces: integer("car_spaces"),
    landSizeM2: integer("land_size_m2"),
    // The files waiting in the picker. Emptied on import: kept files become site photos and floor plans.
    items: jsonb("items").$type<StagedListingItem[]>().notNull().default([]),
    summary: jsonb("summary").$type<ListingImportSummary>(),
    createdBy: text("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    importedAt: timestamp("imported_at", { withTimezone: true }),
  },
  (t) => [index("property_listings_project_idx").on(t.projectId, t.createdAt)],
);

// Photos of the client's actual home: from a property listing or uploaded by the designer. These are not
// inspiration. For the studio's design work only: never shown to clients unless the designer adds one on purpose.
export const projectPhotos = pgTable(
  "project_photos",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    studioId: uuid("studio_id")
      .notNull()
      .references(() => studios.id, { onDelete: "cascade" }),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    listingId: uuid("listing_id").references(() => propertyListings.id, { onDelete: "set null" }),
    source: projectPhotoSource("source").notNull(),
    tag: projectPhotoTag("tag").notNull(),
    roomId: uuid("room_id").references(() => rooms.id, { onDelete: "set null" }),
    caption: text("caption"),
    blobPathname: text("blob_pathname").notNull(),
    contentType: text("content_type").notNull(),
    sizeBytes: integer("size_bytes"),
    // Set when the photo was copied to Inspiration because the client liked how the home was styled.
    inspirationItemId: uuid("inspiration_item_id").references(() => inspirationItems.id, { onDelete: "set null" }),
    sortOrder: integer("sort_order").notNull().default(0),
    createdBy: text("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("project_photos_project_idx").on(t.projectId, t.sortOrder)],
);

// A one time ticket for Import Photos and Floor Plan on The Property. The app makes one when the designer clicks
// the button, and hands it to the Web Clipper in their own browser. The clipper sends it back with the listing
// it read from the page the designer opened. Only the ticket's hash is kept. A ticket can be used once, within
// 15 minutes, by the person who made it, for the project it was made for.
export const listingImportTickets = pgTable(
  "listing_import_tickets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    studioId: uuid("studio_id")
      .notNull()
      .references(() => studios.id, { onDelete: "cascade" }),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    ticketHash: text("ticket_hash").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    // The listing the ticket started. Its status and summary say how the import went.
    listingId: uuid("listing_id").references(() => propertyListings.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("listing_import_tickets_project_idx").on(t.projectId, t.createdAt)],
);
