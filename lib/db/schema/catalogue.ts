import { boolean, index, integer, jsonb, pgEnum, pgTable, primaryKey, text, timestamp, unique, uuid, vector } from "drizzle-orm/pg-core";
import { EMBEDDING_DIMENSIONS } from "./inspiration";
import { studios } from "./studio";

// structured: product feeds and page data. html_ai: read pages with AI. browser: a signed-in browser for trade portals.
export const scrapeTier = pgEnum("scrape_tier", ["structured", "html_ai", "browser"]);
export const scrapeSchedule = pgEnum("scrape_schedule", ["off", "daily", "weekly", "monthly"]);
export const scrapeStatus = pgEnum("scrape_status", ["queued", "running", "succeeded", "partial", "failed"]);
export const productSource = pgEnum("product_source", ["manual", "csv", "scrape"]);
export const pricingRuleMatch = pgEnum("pricing_rule_match", ["category", "brand"]);

const studioId = () =>
  uuid("studio_id")
    .notNull()
    .references(() => studios.id, { onDelete: "cascade" });
const stamp = (name: string) => timestamp(name, { withTimezone: true });

export const suppliers = pgTable(
  "suppliers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    studioId: studioId(),
    name: text("name").notNull(),
    website: text("website"),
    contactName: text("contact_name"),
    orderEmail: text("order_email"),
    phone: text("phone"),
    accountNumber: text("account_number"),
    notes: text("notes"),
    // Trade discount off retail in basis points (4000 = 40% off). Used when no rule or trade price applies.
    defaultDiscountBps: integer("default_discount_bps").notNull().default(0),
    leadTimeDays: integer("lead_time_days"),
    freightNote: text("freight_note"),
    active: boolean("active").notNull().default(true),
    createdAt: stamp("created_at").notNull().defaultNow(),
    updatedAt: stamp("updated_at").notNull().defaultNow(),
  },
  (t) => [index("suppliers_studio_idx").on(t.studioId, t.name)],
);

// Each supplier's logo, shown as a small tile beside its name. Kept in its own table so the suppliers table and
// every query on it are untouched: until this table exists (its migration is run by the owner) logos are hidden.
// A row with no blob means a fetch was tried and nothing usable was found; fetched_at says when.
export const supplierLogos = pgTable(
  "supplier_logos",
  {
    supplierId: uuid("supplier_id")
      .primaryKey()
      .references(() => suppliers.id, { onDelete: "cascade" }),
    studioId: studioId(),
    blobPathname: text("logo_blob_pathname"),
    contentType: text("logo_content_type"),
    // The address the picture was taken from, or null for an upload.
    sourceUrl: text("logo_source_url"),
    // auto: found on the supplier's home page. manual: uploaded by the studio, and never replaced by a fetch.
    source: text("logo_source").$type<"auto" | "manual">().notNull().default("auto"),
    // A colour put behind the logo so a light or dark logo reads in both themes, such as #ffffff or #1a1a1a.
    background: text("logo_background"),
    fetchedAt: stamp("logo_fetched_at"),
    error: text("logo_error"),
    updatedAt: stamp("updated_at").notNull().defaultNow(),
  },
  (t) => [index("supplier_logos_studio_idx").on(t.studioId)],
);

// Where each supplier is, as one line such as "12 Smith St, Richmond VIC 3121", so the studio can see where a
// scheme's products come from. Kept in its own table, like logos, so the suppliers table and every query on it are
// untouched: until this table exists (its migration is run by the owner) locations are hidden.
export const supplierAddresses = pgTable(
  "supplier_addresses",
  {
    supplierId: uuid("supplier_id")
      .primaryKey()
      .references(() => suppliers.id, { onDelete: "cascade" }),
    studioId: studioId(),
    address: text("address"),
    updatedAt: stamp("updated_at").notNull().defaultNow(),
  },
  (t) => [index("supplier_addresses_studio_idx").on(t.studioId)],
);

// Trade portal sign in details, encrypted with a key held outside the database.
export const supplierCredentials = pgTable("supplier_credentials", {
  supplierId: uuid("supplier_id")
    .primaryKey()
    .references(() => suppliers.id, { onDelete: "cascade" }),
  studioId: studioId(),
  loginUrl: text("login_url"),
  usernameEncrypted: text("username_encrypted").notNull(),
  passwordEncrypted: text("password_encrypted").notNull(),
  updatedAt: stamp("updated_at").notNull().defaultNow(),
});

export const pricingRules = pgTable(
  "pricing_rules",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    studioId: studioId(),
    supplierId: uuid("supplier_id")
      .notNull()
      .references(() => suppliers.id, { onDelete: "cascade" }),
    matchType: pricingRuleMatch("match_type").notNull(),
    // Compared without regard to case.
    matchValue: text("match_value").notNull(),
    discountBps: integer("discount_bps").notNull(),
    createdAt: stamp("created_at").notNull().defaultNow(),
  },
  (t) => [unique("pricing_rules_unique").on(t.supplierId, t.matchType, t.matchValue)],
);

export const products = pgTable(
  "products",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    studioId: studioId(),
    supplierId: uuid("supplier_id")
      .notNull()
      .references(() => suppliers.id, { onDelete: "cascade" }),
    // The supplier's own id for the product (handle, SKU or page address). Keeps imports from duplicating.
    externalId: text("external_id").notNull(),
    name: text("name").notNull(),
    brand: text("brand"),
    category: text("category"),
    description: text("description"),
    url: text("url"),
    imageUrl: text("image_url"),
    // Our own private copy of the product image, so it keeps showing if the supplier moves or blocks it.
    imageBlobPathname: text("image_blob_pathname"),
    imageContentType: text("image_content_type"),
    // When we last tried to copy the image, so one that cannot be fetched is not retried on every run.
    imageCheckedAt: stamp("image_checked_at"),
    // Resized WebP copies of the stored picture for fast pages (lib/catalogue/picture-variants.ts): a thumbnail for
    // grids and lists, medium and large for the product page, presentations and PDFs. Named after the picture's
    // content, so the same picture always has the same names. Null until made; the original is shown meanwhile.
    imageThumbPathname: text("image_thumb_pathname"),
    imageMediumPathname: text("image_medium_pathname"),
    imageLargePathname: text("image_large_pathname"),
    // The stored picture's own size (after turning it upright), a tiny blurred preview and its main colour, shown while it loads.
    imageWidth: integer("image_width"),
    imageHeight: integer("image_height"),
    imageBlur: text("image_blur"),
    imageColour: text("image_colour"),
    // When making the small copies was last tried, so a picture that cannot be read is only tried again after a week.
    imageVariantsCheckedAt: stamp("image_variants_checked_at"),
    // When the product's own page was last read looking for its sizes, so pages without any are not read on every import.
    sizeCheckedAt: stamp("size_checked_at"),
    widthMm: integer("width_mm"),
    depthMm: integer("depth_mm"),
    heightMm: integer("height_mm"),
    materials: text("materials"),
    colour: text("colour"),
    source: productSource("source").notNull(),
    // Set when a scrape no longer finds the product. Cleared if it comes back.
    discontinuedAt: stamp("discontinued_at"),
    lastSeenAt: stamp("last_seen_at"),
    // The supplier's own version of the product when it was last saved: for a Shopify feed, its updated_at plus a short
    // fingerprint of the prices and stock. A weekly update skips a product whose version has not moved.
    sourceVersion: text("source_version"),
    embedding: vector("embedding", { dimensions: EMBEDDING_DIMENSIONS }),
    // What the product is and looks like, read from its photo by AI during import (lib/catalogue/looks.ts).
    // A product is not proposed for a room until this is done.
    productType: text("product_type"),
    placeable: boolean("placeable").notNull().default(true),
    styleTags: text("style_tags").array(),
    lookDescription: text("look_description"),
    lookEmbedding: vector("look_embedding", { dimensions: EMBEDDING_DIMENSIONS }),
    lookedAt: stamp("looked_at"),
    // Kept up to date by refreshProductRollups (lib/catalogue/rollups.ts) whenever a product or its options are
    // written, so the catalogue reads plain columns instead of working them out for every product on every search.
    // The words a search matches against: name, brand, colour, materials, category and look, one per line.
    searchText: text("search_text"),
    // Every option's product code, one per line.
    skuText: text("sku_text"),
    // The lowest and highest retail price and the lowest trade price across the options. Null when none is set.
    minRetailCents: integer("min_retail_cents"),
    maxRetailCents: integer("max_retail_cents"),
    minTradeCents: integer("min_trade_cents"),
    variantCount: integer("variant_count").notNull().default(0),
    // When any option last changed. Null with no options.
    variantsUpdatedAt: stamp("variants_updated_at"),
    createdAt: stamp("created_at").notNull().defaultNow(),
    updatedAt: stamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    unique("products_supplier_external").on(t.supplierId, t.externalId),
    index("products_studio_idx").on(t.studioId, t.name),
    index("products_type_idx").on(t.studioId, t.productType),
    // The catalogue sorts and filters by when a product was added and last changed.
    index("products_studio_created_idx").on(t.studioId, t.createdAt),
    index("products_studio_updated_idx").on(t.studioId, t.updatedAt),
    // Search: words anywhere in the text (trigram, so "%oak%" uses the index), and closest look by vector.
    index("products_search_text_trgm_idx").using("gin", t.searchText.op("gin_trgm_ops")),
    index("products_sku_text_trgm_idx").using("gin", t.skuText.op("gin_trgm_ops")),
    index("products_name_trgm_idx").using("gin", t.name.op("gin_trgm_ops")),
    index("products_look_description_trgm_idx").using("gin", t.lookDescription.op("gin_trgm_ops")),
    index("products_look_embedding_hnsw_idx").using("hnsw", t.lookEmbedding.op("vector_cosine_ops")),
    index("products_studio_min_retail_idx").on(t.studioId, t.minRetailCents),
    // Size filters and room fit when matching (lib/catalogue/match.ts).
    index("products_studio_width_idx").on(t.studioId, t.widthMm),
  ],
);

// The vector for a search's words, kept so the same words never go to the embedding model twice, on any server.
// Shared by every studio: it holds only the normalised words and their vector, never who searched or what was found.
export const searchEmbeddings = pgTable(
  "search_embeddings",
  {
    model: text("model").notNull(),
    // Lower case, single spaced, trimmed.
    query: text("query").notNull(),
    embedding: vector("embedding", { dimensions: EMBEDDING_DIMENSIONS }).notNull(),
    createdAt: stamp("created_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ name: "search_embeddings_pk", columns: [t.model, t.query] })],
);

export const productVariants = pgTable(
  "product_variants",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    studioId: studioId(),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    externalId: text("external_id").notNull(),
    sku: text("sku"),
    // Option name such as "3 Seater / Oatmeal". "Standard" when the product has one form.
    name: text("name").notNull().default("Standard"),
    // Retail price including GST, in cents.
    retailCents: integer("retail_cents"),
    // A trade price given by the supplier, including GST. When set it wins over discount rules.
    tradeCents: integer("trade_cents"),
    available: boolean("available").notNull().default(true),
    updatedAt: stamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    unique("variants_product_external").on(t.productId, t.externalId),
    index("variants_sku_idx").on(t.studioId, t.sku),
    // A product's latest price change, for the catalogue's Updated date and sort.
    index("variants_product_updated_idx").on(t.productId, t.updatedAt),
  ],
);

export const priceSnapshots = pgTable(
  "price_snapshots",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    studioId: studioId(),
    variantId: uuid("variant_id")
      .notNull()
      .references(() => productVariants.id, { onDelete: "cascade" }),
    retailCents: integer("retail_cents"),
    tradeCents: integer("trade_cents"),
    source: productSource("source").notNull(),
    capturedAt: stamp("captured_at").notNull().defaultNow(),
  },
  (t) => [index("price_snapshots_variant_idx").on(t.variantId, t.capturedAt)],
);

export const scrapeConfigs = pgTable("scrape_configs", {
  supplierId: uuid("supplier_id")
    .primaryKey()
    .references(() => suppliers.id, { onDelete: "cascade" }),
  studioId: studioId(),
  tier: scrapeTier("tier").notNull().default("structured"),
  // Pages to start from: the shop home page, a collection page or a sitemap.
  startUrls: jsonb("start_urls").$type<string[]>().notNull().default([]),
  schedule: scrapeSchedule("schedule").notNull().default("off"),
  // Route requests through the Oxylabs proxy. Paid by usage, so off unless a site blocks direct requests.
  useProxy: boolean("use_proxy").notNull().default(false),
  maxProducts: integer("max_products").notNull().default(500),
  nextRunAt: stamp("next_run_at"),
  updatedAt: stamp("updated_at").notNull().defaultNow(),
});

export type ScrapeLogEntry = { at: string; message: string };

export const scrapeRuns = pgTable(
  "scrape_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    studioId: studioId(),
    supplierId: uuid("supplier_id")
      .notNull()
      .references(() => suppliers.id, { onDelete: "cascade" }),
    status: scrapeStatus("status").notNull().default("queued"),
    trigger: text("trigger").notNull().default("manual"),
    startedAt: stamp("started_at").notNull().defaultNow(),
    finishedAt: stamp("finished_at"),
    pagesFetched: integer("pages_fetched").notNull().default(0),
    productsSeen: integer("products_seen").notNull().default(0),
    productsNew: integer("products_new").notNull().default(0),
    pricesChanged: integer("prices_changed").notNull().default(0),
    discontinued: integer("discontinued").notNull().default(0),
    proxyRequests: integer("proxy_requests").notNull().default(0),
    // Products read again that had changed, and products skipped because nothing about them had moved.
    productsChanged: integer("products_changed").notNull().default(0),
    productsUnchanged: integer("products_unchanged").notNull().default(0),
    // A full refresh reads every product page again. Otherwise only new and changed products are read.
    fullRefresh: boolean("full_refresh").notNull().default(false),
    log: jsonb("log").$type<ScrapeLogEntry[]>().notNull().default([]),
    error: text("error"),
  },
  (t) => [index("scrape_runs_supplier_idx").on(t.supplierId, t.startedAt)],
);

// Every product page a supplier's sitemap lists, with the sitemap's last changed date and when we last read the page.
// A weekly update reads only the pages that are new or changed since, so a large range is not read in full every week.
// Pages that are not products are kept too, so they are not read again as new each week.
export const supplierPages = pgTable(
  "supplier_pages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    studioId: studioId(),
    supplierId: uuid("supplier_id")
      .notNull()
      .references(() => suppliers.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    // The sitemap's lastmod for the page, when it gives one.
    lastmod: stamp("lastmod"),
    // When the sitemap last listed the page.
    listedAt: stamp("listed_at").notNull().defaultNow(),
    // When the page was last read in full. Null until it has been.
    lastReadAt: stamp("last_read_at"),
  },
  (t) => [unique("supplier_pages_supplier_url").on(t.supplierId, t.url), index("supplier_pages_studio_idx").on(t.studioId)],
);

// Who gets the summary when a supplier update round finishes. Null means nobody has chosen, so every studio admin
// gets it. A list holds the user ids that were ticked under Settings, Suppliers.
export const supplierUpdateSettings = pgTable("supplier_update_settings", {
  studioId: uuid("studio_id")
    .primaryKey()
    .references(() => studios.id, { onDelete: "cascade" }),
  summaryRecipients: jsonb("summary_recipients").$type<string[] | null>(),
  updatedAt: stamp("updated_at").notNull().defaultNow(),
});

// One row for each supplier update round that has finished and been announced. The unique key on the round makes
// the summary go once, however many imports finish at the same moment. The row is also the in-app notice: it shows
// in the inbox of each person in recipients, and keeps the figures so the notice reads the same later.
export const supplierUpdateNotices = pgTable(
  "supplier_update_notices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    studioId: studioId(),
    // night:YYYY-MM-DD or all:<id>, as in lib/scraping/rounds.ts.
    roundKey: text("round_key").notNull(),
    recipients: jsonb("recipients").$type<string[]>().notNull().default([]),
    summary: jsonb("summary").$type<Record<string, unknown>>().notNull(),
    finishedAt: stamp("finished_at").notNull(),
    createdAt: stamp("created_at").notNull().defaultNow(),
  },
  (t) => [unique("supplier_update_notices_round").on(t.studioId, t.roundKey), index("supplier_update_notices_studio_idx").on(t.studioId, t.createdAt)],
);
