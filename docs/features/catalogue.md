# Catalogue

The catalogue is the studio's own list of products it can buy, drawn from its suppliers. Each product has one or more options (called variants in the code), each with a retail price and, where known, a trade price. Products arrive by website import, by a CSV price list, or by hand. Every product is then described by AI from its photo so it can be searched by look and proposed for rooms.

## What It Does

- Lists every product the studio can source, with picture, price range, supplier, type, size, colour and materials.
- Searches by plain words that carry meaning, for example "oat boucle armchair under 2k" or "round dining table 120cm".
- Filters by supplier, product type, colour, material, price range, shape and size, and sorts by best match, price or newest.
- Shows a product page with every option, trade cost and margin (for people allowed to see costs), look alike products and price history.
- Adds products by hand and imports price lists from CSV, with a check step before anything is saved.
- Keeps a private copy of each product picture so it keeps showing if the supplier moves it.
- Lets a designer add a product straight to an item in a project room.

## User Flow

```mermaid
flowchart TD
  A[Open Catalogue] --> B{How to find a product}
  B -- Search --> C["Type words, a price or a size"]
  B -- Filter --> D["Choose supplier, type, colour, shape or size"]
  C --> E[Results grid]
  D --> E
  E --> F[Quick view]
  E --> G[Product page]
  F --> H[Add to a room in a project]
  G --> H
  G --> I[Edit prices or details]
  G --> J[Request a sample]
  A --> K[Add Product by hand]
  A --> L[Import a Price List]
  K --> M[Catalogue upkeep job]
  L --> M
  M --> E
```

## Screens and Routes

| Route | Screen | Who |
|---|---|---|
| `/catalogue` | Catalogue browser with search, filters and results | Studio Admin, Designer |
| `/catalogue/[productId]` | Product page: options and prices, More Like This, Details, Price History | Studio Admin, Designer |
| `/catalogue/new` | Add Product | Studio Admin, Designer |
| `/catalogue/import` | Import a Price List (CSV) | Studio Admin, Designer |
| `/api/products/[productId]/image` | Serves the stored copy of a product picture | Signed in studio team with `projects.manage`. Never clients |

## Code Entry Points

| File | Role |
|---|---|
| `app/(app)/catalogue/page.tsx` | Reads filters from the address, runs the list or the smart search |
| `app/(app)/catalogue/[productId]/page.tsx` | Product page |
| `app/(app)/catalogue/actions.ts` | `saveProduct`, `saveVariantPrices`, `importCsv` |
| `app/(app)/catalogue/search-actions.ts` | `getQuickView`, `catalogueSuggestions`, `listAddTargets`, `listProjectRooms`, `addToRoom` |
| `components/catalogue/` | `browser.tsx`, `filters.tsx`, `product-grid.tsx`, `quick-view.tsx`, `product-form.tsx`, `csv-import.tsx` |
| `lib/catalogue/queries.ts` | Studio scoped queries, shared filter conditions, product cards |
| `lib/catalogue/search.ts` | `smartSearch` and `moreLikeThis` |
| `lib/catalogue/search-query.ts` | Pure parser for prices, sizes, shapes and types in a search, and the ranking rules |
| `lib/catalogue/suggestions.ts` | Builds the suggestions shown under the search box |
| `lib/catalogue/csv.ts` | CSV parser and row checks |
| `lib/catalogue/upsert.ts` | `upsertProducts`, `embedMissingProducts`, `embedProductBatch`, `copyProductImages`, `copyImagesWhere`, `markDiscontinued`, `productImageSrc` |
| `lib/catalogue/ingest.ts` | `ingestProducts`, `countPending`, `runIngestBatch`, `finishIngest`, `ingestInline` |
| `lib/catalogue/looks.ts`, `lib/ai/describe-product.ts` | AI description of each product from its photo (before the product knowledge migration) |
| `lib/catalogue/knowledge.ts`, `lib/ai/profile-product.ts`, `lib/catalogue/match.ts` | Full product profiles, picture vectors and the one hybrid matcher. See [product-knowledge.md](product-knowledge.md) |
| `lib/catalogue/product-types.ts` | The fixed list of product types |
| `workflows/jobs.ts` | `catalogueUpkeepWorkflow` |

## Data Touched

| Table | How It Is Used |
|---|---|
| `products` | One row per product. Holds details, sizes, the stored picture path, the text vector (`embedding`), and the AI look (`product_type`, `placeable`, `style_tags`, `look_description`, `look_embedding`, `looked_at`) |
| `product_variants` | One row per option, with `retail_cents`, `trade_cents`, `sku` and `available` |
| `price_snapshots` | One row for every new price and every price change, with its source |
| `suppliers`, `pricing_rules` | Read to work out trade cost and margin |
| `room_slots`, `slot_options` | Written when a product is added to a room |
| `sample_requests` | Written when a sample is requested from the product page |
| `audit_log` | Product created, updated, price changed, CSV imported |

## Permissions

| Action | Permission |
|---|---|
| View the catalogue, add or edit products, import a price list | `suppliers.manage` |
| See trade cost and margin on the quick view and product page | `projects.view_costs` as well |
| Add a product to a room | `projects.manage` |
| Load a stored product picture | `projects.manage`, and the role must not be Client |

Studio Admins and Designers hold all of these. Clients hold none.

## How It Works

### Browsing and Filters

Without search words the page calls `listProducts`. Filters are kept in the address so a view can be shared or revisited.

| Address Field | Filter |
|---|---|
| `q` | Search words, up to 100 characters |
| `supplier`, `type`, `status` | Supplier, product type, and current or discontinued |
| `colour`, `material` | Text match on the product's colour and materials |
| `min`, `max` | Price range, compared with the lowest retail price across the product's options |
| `shape` | Round, Oval, Square or Rectangular |
| `wmin`, `wmax`, `dmin`, `dmax`, `hmin`, `hmax` | Width, depth and height ranges in centimetres. A range typed backwards is swapped |
| `sort` | Best Match, Price Low to High, Price High to Low, Newest |
| `page` | Page number. A page holds 48 products |

A product with no size on file never matches a size filter. The page counts how many products a size filter leaves out for that reason (`countWithoutSizes`) so the designer knows. A shape matches when the shape word appears in the product's name, look description or style tags. Round also matches when width and depth are within 3 percent of each other.

### Smart Search

```mermaid
flowchart TD
  A[Search words] --> B[parseSearchQuery]
  B --> C["Sizes and shape taken out first"]
  C --> D["Price limits such as under 2k"]
  D --> E["Product types such as armchair"]
  E --> F[Words left over]
  F --> G["Text match on name, brand, look, colour, materials, category and option code"]
  F --> H["Look match by vector distance on look_embedding"]
  G --> I[rankResults blends both]
  H --> I
  I --> J[Sorted page of product cards]
```

- `parseSearchQuery` in `lib/catalogue/search-query.ts` is a pure function with unit tests. It reads sizes first so "under 200cm wide" is not taken as a price. A number with no unit is centimetres, or millimetres above 500. A single size such as "120cm" matches 5 percent either side.
- A type chosen in the filter wins over one named in the words. The same holds for shape. Price and size limits from both are combined.
- The words left over are embedded with the `embedding` model and compared with each product's look vector by cosine distance. The vector for a recent search is cached in memory for ten minutes.
- Up to 500 text matches and 120 look matches are read, merged and ranked. A product of the named type ranks ahead of one that only mentions it.
- Only current products with at least one priced option, from active suppliers, are returned.
- When the embedding call fails, or `AI_MOCK=1` is set outside production, search works on words alone.

### Suggestions While Typing

`catalogueSuggestions` returns product types with counts, suppliers, brands, colours, materials and up to five products by name once two or more characters are typed. It uses plain text matches and no AI.

### Product Page and Quick View

The product page shows each option with its retail price and, for people with `projects.view_costs`, the trade cost and the margin at retail. Trade cost follows the order in [Pricing Engine](../architecture/pricing-engine.md). `saveVariantPrices` sets retail and trade prices by hand, writes a `price_snapshots` row with source `manual`, and records an audit entry. A trade price entered here is kept when the supplier is next imported.

More Like This (`moreLikeThis`) lists the eight closest products from the matcher (`matchProducts`, see [product-knowledge.md](product-knowledge.md)): picture to picture and by look, blended.

The quick view (`getQuickView`) is a slide over panel with the same facts in brief. Cost and margin are left out of its data entirely for anyone without `projects.view_costs`.

### Adding a Product by Hand

`saveProduct` validates with `productSchema`. A new product gets the external id `manual:` followed by a slug of its code or name, so the same product cannot be added twice for one supplier. It is saved through `upsertProducts` with source `manual` and one option named "Standard". Editing a product clears its text vector so it is rebuilt.

### Importing a Price List

```mermaid
flowchart TD
  A[Choose supplier and CSV file] --> B["importCsv with confirm false"]
  B --> C[productsFromCsv checks every row]
  C --> D["Summary: products, options, rows, errors"]
  D --> E{Designer confirms}
  E -- No --> F[Nothing saved]
  E -- Yes --> G["importCsv with confirm true"]
  G --> H["upsertProducts in batches of 100, source csv"]
  H --> I[Audit entry and catalogue upkeep job]
```

| Rule | Detail |
|---|---|
| Columns | `name`, `sku`, `variant`, `brand`, `category`, `retail_price`, `trade_price`, `description`, `url`, `image_url`, `width_mm`, `depth_mm`, `height_mm`, `materials`, `colour` |
| Required | A heading row that includes `name`, and at least one product row |
| Grouping | Rows with the same name are options of one product |
| Limits | 2 MB per file and 5,000 rows |
| Bad values | An invalid price, size or link is left empty and reported by line number. A row with no name, or a duplicate option, is skipped |
| Unknown columns | Ignored, with a note |

Nothing is saved on the first pass. The designer sees what would happen and confirms.

### Ingest Pipeline

After any import, a manual add, an edit, a clip or a refresh, the ingest pipeline (`lib/catalogue/ingest.ts`, durable as `ingestProductsWorkflow`) works through every product still missing an output, in batches, until none are left. A nightly cron (`/api/cron/ingest`) is the safety net. See `docs/architecture/scraping-pipeline.md`, Ingest Pipeline.

| Step | Function | What It Does |
|---|---|---|
| 1 | `refreshProductRollups` | Stored search figures: prices, codes and the words a search matches |
| 2 | `copyImagesWhere` | Copies each product picture into the private store at `studios/{studioId}/products/{productId}.{ext}`. Checked by content, 8 MB limit, retried after seven days when it fails |
| 3 | `embedProductBatch` | Builds the text vector from name, brand, category, materials, colour and description. 1,536 numbers per product |
| 4 | `describeLookBatch` | AI describes each product from its stored photo, and builds the look vector |
| 5 | `finishIngest` | Drops the cached Type list and reindexes the supplier's knowledge passage |

### Product Looks by AI

`describeProduct` in `lib/ai/describe-product.ts` sends the product's name, supplier category, the first 800 characters of its description and its photo to the `productLook` model. It returns:

| Field | Use |
|---|---|
| Product type | One key from the fixed list in `lib/catalogue/product-types.ts`, such as `sofa`, `dining_table` or `pendant_light`. Anything else becomes `other` |
| Swatch or sample flag | Forces the type to `swatch_or_sample` |
| Colours, materials | Fill the product's colour and materials only when the supplier gave none |
| Style words | Saved as `style_tags` |
| One sentence description | Saved as `look_description` |

The description, type, colours, materials and style words are then embedded as the look vector. Types marked not placeable (swatch or sample, furniture cover, spare part, set or bundle, other) are never proposed for a room. A product with no look yet shows its type as "Not Yet Described" and is not proposed for any room.

### Add to Room

`addToRoom` adds a product option to an item in a project room. When the item is new it is created first through `saveSlot`. The option is saved through `addOption` with source `manual` and a fit score of 85. It then appears on the project's Selections page as an option to consider. It is not selected automatically.

## Edge Cases and Limits

- **Discontinued products** are hidden unless the status filter is set to discontinued. They are never deleted, because one may already be on a project.
- **Products without a price** are left out of smart search, and of scheme proposals.
- **Pictures over 5 MB and GIFs** are not sent to the look model. The product is described from its words.
- **Stored picture missing.** `productImageSrc` gives null and the screen shows a plain placeholder. The supplier's picture address is never loaded in a browser. Screens that list products queue the copy (`queuePictureCopies`), and the nightly ingest job is the safety net.
- **Changing a product's name, description or picture** clears its look so it is described again.
- **CSV sizes** must be whole millimetres from 1 to 20,000.
- **Search without AI** still works, as a plain text ranking.
- **Manual product ids** are built from the code or name, so renaming a manual product does not change its id.

## Related

- [Suppliers](suppliers.md)
- [Selections and Budget](selections-and-budget.md)
- [Room Schemes](room-schemes.md)
- [Finishes and Samples](finishes-and-samples.md)
- [Search](../architecture/search.md)
- [AI Architecture](../architecture/ai.md)
- [File Storage](../architecture/storage.md)
- [Scraping Pipeline](../architecture/scraping-pipeline.md)
- [Pricing Engine](../architecture/pricing-engine.md)
- [Routes](../reference/routes.md)
- [Data Model](../DATA-MODEL.md)
