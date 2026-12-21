import { index, integer, pgTable, text, timestamp, unique, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { users } from "./auth";
import { products } from "./catalogue";
import { studios } from "./studio";

// Products added from a single web page: by pasting a link in the app, or with the Web Clipper browser extension.

const studioId = () =>
  uuid("studio_id")
    .notNull()
    .references(() => studios.id, { onDelete: "cascade" });
const stamp = (name: string) => timestamp(name, { withTimezone: true });

// A personal token the browser extension signs in with. Only a hash is kept, so a token cannot be read back.
// It can do one thing: clip products into the catalogue and onto a project's items.
export const clipperTokens = pgTable(
  "clipper_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    studioId: studioId(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    // SHA-256 of the token, as hex.
    tokenHash: text("token_hash").notNull(),
    // The first characters of the token, shown in the list so a person can tell their tokens apart.
    tokenPrefix: text("token_prefix").notNull(),
    scope: text("scope").$type<"clip">().notNull().default("clip"),
    lastUsedAt: stamp("last_used_at"),
    revokedAt: stamp("revoked_at"),
    createdAt: stamp("created_at").notNull().defaultNow(),
  },
  (t) => [unique("clipper_tokens_hash").on(t.tokenHash), index("clipper_tokens_user_idx").on(t.studioId, t.userId)],
);

// Where a clipped product came from and who added it. One row per product.
export const productClips = pgTable(
  "product_clips",
  {
    productId: uuid("product_id")
      .primaryKey()
      .references(() => products.id, { onDelete: "cascade" }),
    studioId: studioId(),
    sourceUrl: text("source_url").notNull(),
    via: text("via").$type<"link" | "clipper">().notNull(),
    addedByUserId: text("added_by_user_id").references(() => users.id, { onDelete: "set null" }),
    // Kept as written at the time, so the line still reads properly after the person leaves the studio.
    addedByName: text("added_by_name").notNull(),
    // Details a designer notes from the page that the product itself has no field for.
    finish: text("finish"),
    leadTime: text("lead_time"),
    // When the supplier's page was last read again from the product's page.
    refreshedAt: stamp("refreshed_at"),
    createdAt: stamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("product_clips_studio_idx").on(t.studioId, t.createdAt)],
);

// Extra pictures of a product, beyond the main one held on the product itself. Each is our own stored copy.
export const productImages = pgTable(
  "product_images",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    studioId: studioId(),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    sourceUrl: text("source_url").notNull(),
    blobPathname: text("blob_pathname").notNull(),
    contentType: text("content_type").notNull(),
    // Resized WebP copies for fast pages, the same as the main picture's on products (lib/catalogue/picture-variants.ts).
    thumbPathname: text("thumb_pathname"),
    mediumPathname: text("medium_pathname"),
    largePathname: text("large_pathname"),
    width: integer("width"),
    height: integer("height"),
    blur: text("blur"),
    colour: text("colour"),
    variantsCheckedAt: timestamp("variants_checked_at", { withTimezone: true }),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: stamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("product_images_product_idx").on(t.productId, t.sortOrder),
    // One row per picture address per product, so a gallery copied twice never shows a picture twice.
    uniqueIndex("product_images_product_source_unique").on(t.productId, t.sourceUrl),
    // A picture address any product of the studio already holds is reused, never downloaded again.
    index("product_images_studio_source_idx").on(t.studioId, t.sourceUrl),
  ],
);

// The supplier's own list of a product's extra pictures (lib/catalogue/gallery.ts). Each picture is copied into the
// studio's storage by the ingest pipeline and then becomes a product_images row. Pictures the supplier drops are
// removed from product_images, with their stored copies where no other product uses them.
export const productGalleries = pgTable(
  "product_galleries",
  {
    productId: uuid("product_id")
      .primaryKey()
      .references(() => products.id, { onDelete: "cascade" }),
    studioId: studioId(),
    // The extra pictures in the supplier's order, main picture left out, at most 11.
    sourceUrls: text("source_urls").array().notNull().default([]),
    // When the list last changed. Copying is due again after this.
    listedAt: stamp("listed_at").notNull().defaultNow(),
    // When the supplier's list was last read, by an import or Get All Pictures. Null means never read.
    readAt: stamp("read_at"),
    // When copying last tried every picture in the list, and how many of them could not be copied (tried again a week later).
    copiedAt: stamp("copied_at"),
    copyFailures: integer("copy_failures").notNull().default(0),
    updatedAt: stamp("updated_at").notNull().defaultNow(),
  },
  (t) => [index("product_galleries_studio_idx").on(t.studioId)],
);

// Specification sheets and other files linked from a product's page. The file is copied into the studio's
// storage when it can be fetched. Otherwise only the link is kept.
export const productDocuments = pgTable(
  "product_documents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    studioId: studioId(),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    sourceUrl: text("source_url").notNull(),
    blobPathname: text("blob_pathname"),
    contentType: text("content_type"),
    sizeBytes: integer("size_bytes"),
    createdAt: stamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("product_documents_product_idx").on(t.productId, t.createdAt)],
);
