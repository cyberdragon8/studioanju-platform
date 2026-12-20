import { index, integer, jsonb, pgTable, text, timestamp, uuid, vector } from "drizzle-orm/pg-core";
import type { ProductProfile } from "@/lib/catalogue/profile";
import { products } from "./catalogue";
import { inspirationItems } from "./inspiration";
import { projects } from "./projects";
import { studios } from "./studio";

// What the studio knows about each catalogue product beyond the supplier's own words: its full profile read from
// every picture and its text, and true picture vectors. Kept in its own tables so the products table and every
// query on it are untouched: until the migration is run, matching uses the look vectors on products alone.
// See lib/catalogue/knowledge.ts (writing) and lib/catalogue/match.ts (matching).

/** Dimensions of the picture vectors (google/gemini-embedding-2, asked for at this size). Text and pictures share its space. */
export const IMAGE_EMBEDDING_DIMENSIONS = 1536;

const stamp = (name: string) => timestamp(name, { withTimezone: true });

export const productKnowledge = pgTable(
  "product_knowledge",
  {
    productId: uuid("product_id")
      .primaryKey()
      .references(() => products.id, { onDelete: "cascade" }),
    studioId: uuid("studio_id")
      .notNull()
      .references(() => studios.id, { onDelete: "cascade" }),
    profile: jsonb("profile").$type<ProductProfile>(),
    // PROFILE_VERSION when it was read. Lower versions are profiled again by the nightly backfill.
    profileVersion: integer("profile_version").notNull().default(0),
    profileModel: text("profile_model"),
    profiledAt: stamp("profiled_at"),
    // When the last try was made, worked or not, so a product the model cannot read is not paid for every night.
    attemptedAt: stamp("attempted_at"),
    // A short fingerprint of the name, description and pictures the profile was read from. A product whose
    // fingerprint has moved is profiled again, whatever path changed it.
    fingerprint: text("fingerprint"),
    // Plain copies of the profile's key fields, for filters that use an index.
    category: text("category"),
    subType: text("sub_type"),
    primaryMaterial: text("primary_material"),
    colourFamily: text("colour_family"),
    styleTags: text("style_tags").array(),
    scale: text("scale"),
    indoorOutdoor: text("indoor_outdoor"),
    // The main picture's vector, and the average over the main picture and its gallery.
    imageEmbedding: vector("image_embedding", { dimensions: IMAGE_EMBEDDING_DIMENSIONS }),
    galleryEmbedding: vector("gallery_embedding", { dimensions: IMAGE_EMBEDDING_DIMENSIONS }),
    imageModel: text("image_model"),
    imageCount: integer("image_count").notNull().default(0),
    imageEmbeddedAt: stamp("image_embedded_at"),
    updatedAt: stamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("product_knowledge_studio_category_idx").on(t.studioId, t.category, t.subType),
    index("product_knowledge_studio_colour_idx").on(t.studioId, t.colourFamily),
    index("product_knowledge_studio_material_idx").on(t.studioId, t.primaryMaterial),
    index("product_knowledge_style_tags_idx").using("gin", t.styleTags),
    index("product_knowledge_version_idx").on(t.profileVersion),
    index("product_knowledge_image_hnsw_idx").using("hnsw", t.imageEmbedding.op("vector_cosine_ops")),
  ],
);

// The picture vector of each inspiration image, in the same space as product pictures, so matching inspiration to
// products compares picture with picture. Filled when an image is analysed, or on first use.
export const inspirationImageVectors = pgTable(
  "inspiration_image_vectors",
  {
    inspirationItemId: uuid("inspiration_item_id")
      .primaryKey()
      .references(() => inspirationItems.id, { onDelete: "cascade" }),
    studioId: uuid("studio_id")
      .notNull()
      .references(() => studios.id, { onDelete: "cascade" }),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    embedding: vector("embedding", { dimensions: IMAGE_EMBEDDING_DIMENSIONS }).notNull(),
    model: text("model").notNull(),
    createdAt: stamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("inspiration_image_vectors_project_idx").on(t.projectId)],
);
