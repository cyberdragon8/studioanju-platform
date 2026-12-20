# Scraping Pipeline

The scraping pipeline brings a supplier's product range into the studio's catalogue from the supplier's own website. It is called an import on screen. It tries the cheapest and most reliable source first, saves what it finds without creating duplicates, records price changes, and then prepares each product for search and for AI room schemes.

The code is in `lib/scraping/`, `lib/catalogue/upsert.ts`, `lib/catalogue/looks.ts` and `workflows/scrape-supplier.ts`. The user facing side is described in [Suppliers](../features/suppliers.md).

## Overview

```mermaid
flowchart LR
  T["Start: button or hourly schedule"] --> R[scrape_runs row queued]
  R --> W[scrapeSupplierWorkflow]
  W --> B[beginRun]
  B --> Q[Task queue]
  Q --> P[processTask]
  P --> U[upsertProducts]
  U --> Q
  Q --> F[finishRun]
  F --> C["Catalogue ready: vectors, pictures, looks, sizes"]
```

| Stage | Function | File |
|---|---|---|
| Queue a run | `startImport` or the cron route | `app/(app)/suppliers/actions.ts`, `app/api/cron/scrape-due/route.ts` |
| Durable job | `scrapeSupplierWorkflow` | `workflows/scrape-supplier.ts` |
| Set up | `beginRun` | `lib/scraping/run.ts` |
| One unit of work | `processTask` | `lib/scraping/run.ts` |
| Save products | `upsertProducts` | `lib/catalogue/upsert.ts` |
| Wrap up | `finishRun` | `lib/scraping/run.ts` |

## Import Methods

Each supplier has one row in `scrape_configs`. Its `tier` column (the `scrape_tier` enum) chooses the import method.

| Enum Value | Label on Screen | What It Does |
|---|---|---|
| `structured` | Product Feed and Page Data | Tries the shop's product feed, then its sitemap and the structured data on each product page |
| `html_ai` | Read Pages With AI | Reads each start page and asks an AI model to list the products on it |
| `browser` | Signed In Trade Portal | Signs in to the supplier's trade portal through its login form, then reads as for `structured`. Prices found are saved as trade prices |

The name `browser` is historical. No headless browser is used. The portal is signed in to with ordinary web requests.

Other settings on `scrape_configs`:

| Column | Meaning | Limits |
|---|---|---|
| `start_urls` | Pages to start from: the shop home page, a collection page or a sitemap | 1 to 10, each a full web link that passes the public address check |
| `schedule` | `off`, `daily`, `weekly` or `monthly` | `off` means only when asked |
| `use_proxy` | Send requests through the Oxylabs proxy | Refused on save unless `OXYLABS_USERNAME` and `OXYLABS_PASSWORD` are set |
| `max_products` | The most products one run may save | 1 to 5,000. Default 500 |
| `next_run_at` | When the next scheduled run is due | Set from the schedule on save and after each scheduled start |

## Setting Up a Run

`beginRun(runId)` only proceeds for a run whose status is `queued`. It then:

1. Fails the run with a plain message when no start pages are set.
2. For the `browser` method, loads `supplier_credentials`, decrypts the login and signs in (see Trade Portal Session below). A failed sign in fails the run.
3. Fetches `robots.txt` once for each start page's site and keeps up to 100,000 characters of it. A site with no robots file allows everything. A site that cannot be reached fails the run.
4. Marks the run `running` and writes the first log line.
5. Returns a `ScrapePlan`: studio, supplier, start time, proxy flag, product cap, the encrypted portal session if any, the robots rules, and the first tasks.

The first tasks are one `ai` task per start page for the `html_ai` method. For the other two methods they are one `shopify` task (page 1) per start page.

## Task Queue

The workflow keeps a queue of tasks. Each task runs as its own durable step, so a long import survives a restart and a failed page can be retried.

| Task Type | Fields | What It Does | New Tasks It Adds |
|---|---|---|---|
| `shopify` | `startUrl`, `page` | Reads one page of the shop's product feed | The next feed page, or sitemap tasks, or an `ai` task for a portal |
| `sitemap` | `url`, `depth` | Reads a sitemap or a sitemap index | Child sitemaps, or `pages` tasks in batches of 10 |
| `pages` | `urls`, `unsure` | Reads up to 10 product pages | None |
| `ai` | `url` | Reads one page with structured data, or failing that with AI | None |

```mermaid
flowchart TD
  S[shopify task page 1] --> S1{Feed readable and not empty}
  S1 -- Yes --> S2[Save products then queue the next feed page]
  S1 -- No --> S3{Signed in to a portal}
  S3 -- Yes --> A[ai task on the start page]
  S3 -- No --> M[sitemap tasks]
  M --> M1{Sitemap index}
  M1 -- Yes --> M2[Queue child sitemaps]
  M2 --> M
  M1 -- No --> M3[Pick product pages]
  M3 --> P[pages tasks in batches of 10]
  P --> P1["Read each page: product block, then preview tags"]
  A --> A1{More than one product block on the page}
  A1 -- Yes --> A2[Save those products]
  A1 -- No --> A3[Ask AI to list the products]
```

The workflow loop in `workflows/scrape-supplier.ts`:

- Stops and marks the run as capped when products saved reach `max_products` or after 400 tasks.
- Sleeps one second between tasks.
- Counts a task that throws as a failure, logs it, and carries on with the rest.
- Turns a `PermanentScrapeError` into a workflow `FatalError` so the step is not retried.

## Sources in Order

### 1. Product Feed

`lib/scraping/shopify.ts`. Shopify stores publish their range as JSON at `/products.json` and `/collections/<name>/products.json`. `shopifyFeedUrl` turns a shop or collection address into the feed address, 250 products per page.

`parseShopifyProducts` maps each product to the common shape: the product handle is the supplier's own id, each variant becomes a product option with its price, code and availability, and a variant titled "Default Title" is named "Standard". Sizes are read from the description when they are written there.

The feed is abandoned for the sitemap when the first page is blocked by robots rules, is not JSON, answers with a 4xx status, or is empty. A full page of 250 means another page is queued.

### 2. Sitemap and Product Pages

`lib/scraping/site.ts`. `sitemapCandidates` prefers the sitemaps the site names in its own `robots.txt` (up to five), kept to the same site. A start page inside a section of the site, such as a country store at `/au`, keeps only that section's sitemaps. Without any listed, `/sitemap.xml` is tried.

| Step | Rule |
|---|---|
| Sitemap index | Child sitemaps with "product" in the address are all read, up to 60. Without any, the first 10 are read. Indexes are followed two levels deep |
| Product sitemap | A sitemap with "product" in its address is trusted to list product pages whatever their addresses look like |
| Other sitemap | Only addresses that look like a product page are kept, such as `/products/name`, `/product/name`, `/p/name`, `/item/name` or `/shop/name` |
| No product pages found | Top level pages such as `/oak-dining-table` are all read, marked `unsure`, and only pages that carry a product block are kept |
| Size | A sitemap may be up to 48 MB. Gzipped sitemaps are unpacked up to 64 MB |

Each product page is read in this order:

1. **Product block.** `lib/scraping/jsonld.ts` reads schema.org `Product` and `ProductGroup` blocks (JSON-LD). The block whose address matches the page is preferred over related products on the same page. Offers become options. Availability text containing "OutOfStock", "Discontinued" or "SoldOut" marks an option unavailable.
2. **Preview tags.** `lib/scraping/meta.ts` reads the tags used for link previews (`og:title`, `og:image`, `product:price:amount` and others). It is used when a page has no product block, and only for pages known to be products. A product block with no picture borrows the page's preview picture.

There is a 400 millisecond pause between pages inside a batch.

### New and Changed Only

`lib/scraping/differential.ts`. A run is either New and Changed (the default) or a Full Refresh (`scrape_runs.full_refresh`).

| Source | New and Changed | Full Refresh |
|---|---|---|
| Product feed | Every feed page is read. A product whose `source_version` (Shopify `updated_at` plus a fingerprint of option prices, stock, codes and names) matches what was saved is skipped: no upsert, no picture. It is only stamped `last_seen_at` | Every product is saved |
| Sitemap | The sitemap is read. `supplier_pages` keeps each listed URL with its `lastmod` and `last_read_at`. A page is read when it is new, never read, its `lastmod` is after `last_read_at`, or its product is discontinued. Known pages with no `lastmod` are read in a rolling slice: the quarter read longest ago, never within 6 days. Skipped pages have their products stamped `last_seen_at` | Every page is read |

Products still listed are stamped as seen, so `markDiscontinued` only marks products whose URL or handle left the listing (shown as possibly discontinued). Scheduled runs are a Full Refresh on the first Sunday night of the month, or when the supplier's last full read is over 35 days old (`wantsFullRead` in `lib/scraping/schedule.ts`). Update All offers both. Retry keeps the round's choice. Runs count `products_new`, `products_changed` and `products_unchanged`.

Pictures are stored under a name made from their source address (`pictureBlobPath`), and a picture address any product of the studio already holds is shared rather than downloaded again (`planPictureCopies` in `lib/catalogue/pictures.ts`).

### 3. AI Page Reading

`lib/ai/extract-products.ts`. For the `html_ai` method, and as the fallback for a trade portal with no feed. The page is cut down to its text, links and images (at most 60,000 characters) and sent to the `extraction` model from `lib/ai/models.ts` with a fixed schema: name, link, image, price, code, brand, category.

The prompt tells the model to record only what the page shows, to never guess a price, and to treat the page as material to read and not as instructions. Each result becomes one product with one "Standard" option. When `AI_MOCK=1` outside production this step returns nothing.

When the page already carries more than one product block, those are used and no AI call is made.

### 4. Trade Portal Session

`lib/scraping/session.ts` and `lib/scraping/login-form.ts`. For the `browser` method.

```mermaid
sequenceDiagram
  participant Run as beginRun
  participant Vault as secret-box
  participant Portal as Supplier portal
  Run->>Vault: Decrypt saved username and password
  Run->>Portal: GET the sign in page
  Portal-->>Run: Page with a login form
  Run->>Run: Find the form with a password box and copy hidden fields
  Run->>Portal: Submit the form with the login
  Portal-->>Run: Session cookies
  Run->>Vault: Encrypt the cookies for the run
```

- `findLoginForm` picks the first form with a password box, works out the username field, and sends hidden fields back unchanged.
- The sign in is treated as refused when the answer is a 4xx or 5xx status, or shows a password box again.
- Redirects are followed by hand, at most six hops. Every hop is checked against private addresses.
- Cookies are only ever sent to the portal's own site or its subdomains (`sameSite`).
- The session cookies are encrypted with `CREDENTIALS_KEY` inside the plan and decrypted only for each request.
- While signed in, the price read from a page is saved as the trade price, and the retail price is left as it was.
- Portals that build their form with scripts, or that need a captcha or a code sent by text message, cannot be signed in to this way.

## Fetching Politely and Safely

Every request goes through `fetchSupplierPage` in `lib/scraping/supplier-fetch.ts`, which wraps `safeFetch` from `lib/net/safe-fetch.ts`.

| Protection | Detail |
|---|---|
| Identity | The user agent is `Mozilla/5.0 (compatible; CatalogueReader/1.0)`, from `lib/net/user-agent.ts`. It is plainly a bot and does not name the studio or the platform. The same name is used for every site and every request (feeds, pages, logos, picture copies, trend feeds). It never poses as a browser and is never rotated |
| Robots rules | `robotsAllows` in `lib/scraping/site.ts` follows the longest matching rule for `CatalogueReader` (or its earlier names `StudioAnjuBot` and `StudioAnju-FeedReader`, so a site that turned those away still does), or for `*` when there is no group of its own. A blocked page raises `RobotsBlockedError` |
| Spacing | One second between tasks, 400 milliseconds between pages in a batch, 600 milliseconds between pages when filling sizes |
| Public addresses only | `safeFetch` allows only http and https, refuses private, loopback, link local and internal addresses, and checks every redirect hop again |
| Size and time caps | 12 MB per page by default, 30 second timeout. Robots files are capped at 512 KB |
| Proxy | When `use_proxy` is on and the Oxylabs variables are set, requests go through the proxy. The address checks still apply. Proxy requests are counted on the run |
| Session cookie | Only attached when the request starts on the portal's own site |

### Errors and Retries

| Error | Treated As |
|---|---|
| 4xx answer other than 429 | Permanent. The task is not retried |
| Blocked address | Permanent |
| 429 or 5xx answer | Thrown as an ordinary error, so the workflow step can retry |
| One page in a batch fails with a non 5xx problem | The page is skipped and logged. The batch carries on |

## Saving Products

`upsertProducts(studioId, supplierId, products, source)` in `lib/catalogue/upsert.ts`.

```mermaid
flowchart TD
  A[Incoming product] --> B{Same supplier and external id exists}
  B -- No --> C[Insert product and options]
  B -- Yes --> D[Update changed details]
  D --> E{"Name, description or picture changed"}
  E -- Yes --> F[Clear the look so it is described again]
  C --> G[Write a price snapshot for each priced option]
  D --> H{Price changed on an existing option}
  H -- Yes --> I[Write a price snapshot and count a price change]
```

- **No duplicates.** Products are matched on `(supplier_id, external_id)` and options on `(product_id, external_id)`. Running the same import twice changes nothing.
- **Price history.** Every new priced option and every price change writes a row to `price_snapshots` with the source (`manual`, `csv` or `scrape`).
- **Missing prices keep their last value.** A public site does not show trade prices and a portal does not show retail, so each import fills in its own side.
- **Wording changes** clear the text vector (`embedding`) so it is rebuilt. A new picture address clears the stored copy. A change to name, description or picture clears the look so the product is described again.
- **A product that returns** has its discontinued mark cleared.
- **Sizes fill gaps only.** Sizes read from a page never replace sizes already saved, so a correction made by hand is kept.
- **Last seen.** Every product in the batch has `last_seen_at` set, which the discontinue rule relies on.

## Finishing a Run

`finishRun` runs once the queue is empty or the cap is reached. Each step below is bounded and wrapped so that a failure in one does not stop the others.

| Step | Function | Batch | What It Does |
|---|---|---|---|
| Discontinue | `markDiscontinued` | All | Marks products the supplier no longer lists |
| Sizes | `fillMissingSizes` | 40, up to 3 rounds | Reads the pages of products that still have no size |

The scrape workflow then queues the ingest pipeline for the whole supplier (`queueIngest(studioId, { supplierId })`). See Ingest Pipeline below.

## Ingest Pipeline

Every way a product enters or changes ends in one pipeline: `ingestProducts` in `lib/catalogue/ingest.ts`, run as the durable `ingestProductsWorkflow` (`workflows/ingest.ts`), one batch per step with two retries. The loop and its stopping rules are in `lib/catalogue/ingest-driver.ts`; what counts as missing is in `lib/catalogue/ingest-plan.ts`.

| Stage | Missing When | Batch | Function |
|---|---|---|---|
| Stored search figures | `search_text` is null (always redone for products changed by hand) | 500 | `refreshProductRollups` |
| Stored pictures | an `image_url` with no stored copy, never tried or tried over 7 days ago | 40 | `copyImagesWhere` |
| Small picture copies | a stored picture (main or gallery) with no WebP copies, never tried or tried over 7 days ago. Not counted in "Preparing N products" | 30 | `makeVariantsWhere` |
| Text vectors | `embedding` is null | 100 | `embedProductBatch` |
| Looks | `looked_at` or `look_embedding` is null, once the picture has been tried | 40 | `describeLookBatch` |
| Finish | always | | drops the cached Type list, reindexes the supplier's knowledge passage |

- Every stage picks only products missing its output, so a second run does nothing and AI is never paid for twice. Vectors and looks carry a cursor so a product the AI fails on is not retried in the same pass. A run makes at most 3 passes and 400 batches.
- One run per supplier at a time: the start uses a hook token (`ingest:{studio}:supplier:{supplier}`). A second start for the same supplier is refused and left to the running one, which checks for new products before it stops.
- Who queues it: scrape runs (scheduled and Import Now), CSV price lists, Add From a Link, the Web Clipper, Add One Product, edits, and Refresh From the Supplier Page. Small changes work out the product's stored figures inline (`ingestInline`) and queue the rest after the response.
- Safety net: `/api/cron/ingest` runs nightly and queues a run for every supplier with anything missing. The supplier's page and the suppliers list show "Preparing N products for search and look-alikes" while anything is waiting, and the supplier's page has Finish Processing.

### Discontinue Rule

Only a complete, clean run is trusted to say a product has gone. `markDiscontinued` runs only when the run had no failed tasks, was not capped, and saw at least one product. It then marks products from this supplier whose source is `scrape` and whose `last_seen_at` is before the run started. Products are never deleted, because one may already be on a project. Products added by hand or by price list are never marked by an import.

### Picture Copies

Each picture is fetched with `safeFetch` (8 MB limit), checked by its content with `sniffImage`, and stored at `studios/{studioId}/products/{productId}.{ext}` in the private store. Pictures on a big shared image network (such as `cdn.shopify.com`, see `lib/catalogue/picture-pace.ts`) are copied eight at a time. Pictures on a supplier's own site are copied one at a time, about a second apart, and if that site answers 403, 429 or 503 the rest of its pictures in the batch are not asked for and wait a week. A picture that cannot be fetched is marked as checked and tried again after seven days. Stored originals are served through `/api/products/[productId]/image` (and `/api/present/[presentationId]/image?product=` for clients).

The supplier's picture address is never shown in a browser. `productPicture` and `productImageSrc` (`lib/catalogue/picture-src.ts`, `picture-address.ts`) give the stored copy's address or null, and screens show a plain placeholder until the copy exists. The catalogue, the product page, schedules, presentations and the schedule and moodboard PDFs call `queuePictureCopies` (`lib/catalogue/picture-queue.ts`), which queues the pipeline for each supplier with pictures still to copy, after the response. PDFs, renders and the photo tour also use only stored copies. Pictures shown for review before saving (Add From a Link, Refresh From the Supplier Page, inspiration from a page, a finish's picture link) are fetched by the platform through `/api/image-preview`.

### Small Picture Copies and Signed Links

Every stored picture (main and gallery) also gets three WebP copies made with sharp when it is copied (effort 5, smartSubsample, converted to sRGB with the sRGB profile kept, a light sharpen at sigma 0.5 after shrinking, never enlarged): `thumb` (800 px wide, q84) for grids, search suggestions and Quick View, `medium` (1600 px, q88) and `large` (2400 px, q90) offered as a srcset on the product page, `large` for presentations, and `medium` for PDFs (turned into a q90 4:4:4 JPG on white). The original is kept for full size view and download. Its upright size, a 16 px blurred preview and its main colour are stored on the row (`lib/catalogue/picture-variants.ts`, `picture-store.ts`). Copies are named after a SHA-256 of the original's bytes, `studios/{studioId}/pictures/{key}-{thumb|medium|large}-v2.webp`, so they never change. Pictures stored before, or whose copies failed, are caught by the Small picture copies stage above.

Pages show copies through `/api/pictures/{studioId}/{name}?e=&s=`: an HMAC-SHA256 over the stored path and an expiry, keyed from `PICTURE_LINK_SECRET` or else `BETTER_AUTH_SECRET` (`lib/catalogue/picture-links.ts`). Links are only made by pages the studio's own team can open. The expiry is rounded up to whole weeks (good for 7 to 14 days), so the same picture has the same link all week. A valid link is answered with `public, max-age=<seconds left>, immutable` and the same `CDN-Cache-Control`, with no session or database read, so repeat views come from the browser or Vercel's CDN. A bad or expired link gets a 404 with `no-store`. A picture without copies falls back to the original route (`lib/catalogue/picture-src.ts`). `pnpm pictures:measure` measures the saving on a read-only sample.

### Looks

`lib/catalogue/looks.ts` and `lib/ai/describe-product.ts`. The `productLook` model looks at the stored photo and returns a product type from the fixed list in `lib/catalogue/product-types.ts`, whether it is a swatch or sample, colours, materials, style words and a one sentence description. That text is turned into the look vector (`look_embedding`). A product waits until its picture has been copied, or copying has been tried. Photos over 5 MB and GIFs are described from words alone. A product is not proposed for any room until it has a look.

### Sizes

`lib/scraping/dimensions.ts` reads sizes from the way shops write them, such as "W160 x D90 x H76cm" or "1950L x 750D". It only trusts labelled measurements. A bare "220 x 95 x 80" is left alone. Carton and shipping sizes are ignored. Results outside 30 mm to 8,000 mm are rejected.

`lib/scraping/sizes.ts` (`fillMissingSizes`) reads the own page of products with no size on file. Each page is tried at most once every 30 days. It stops early when the site answers 403, 429 or 5xx, so the remaining products are tried another day.

### Run Status

| Status | When |
|---|---|
| `queued` | Row created, job not yet started |
| `running` | `beginRun` succeeded |
| `succeeded` | Products were seen, no task failed and the cap was not reached |
| `partial` | Products were seen, but a task failed or the cap was reached |
| `failed` | Setup failed, or no products were seen |

The run row also keeps counters (pages fetched, products seen, new products, price changes, discontinued, proxy requests) and the most recent 200 log lines.

## Scheduling

```mermaid
flowchart TD
  A["Vercel Cron, hourly at minute 15"] --> B["GET /api/cron/scrape-due with CRON_SECRET"]
  B --> C["Find up to 20 configs: schedule not off, next_run_at due, supplier active"]
  C --> D[Move next_run_at forward]
  D --> E{Run already queued or running}
  E -- Yes --> F[Skip]
  E -- No --> G[Insert scrape_runs row with trigger schedule]
  G --> H[Start scrapeSupplierWorkflow]
```

`nextRunAfter` in `lib/validation/catalogue.ts` adds 1 day for `daily`, 7 days for `weekly` and 30 days for `monthly`. When the workflow cannot be started the run is marked failed with a plain message.

A run that has made no progress for three hours is closed as failed by `closeStalledRuns`. That check runs when someone starts an import by hand (`hasActiveRun`). The scheduled route does not run it.

## Known Limits

- No headless browser. Sites that only show products after scripts run are read through the AI method or not at all.
- The trade portal method works only with a plain login form.
- The AI method returns one option per product and no description.
- The proxy has not been proven with real credentials according to the existing launch notes. Not confirmed in code.
- A run is capped at 400 tasks and at the supplier's product limit.

## Related

- [Suppliers](../features/suppliers.md)
- [Catalogue](../features/catalogue.md)
- [Background Work](background-work.md)
- [AI Architecture](ai.md)
- [File Storage](storage.md)
- [Environment Variables](../ENVIRONMENT.md)
- [Data Model](../DATA-MODEL.md)
