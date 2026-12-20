# Product Knowledge and Matching

Every catalogue product gets a full profile read from up to six of its pictures and all of its words, a look vector made from that profile, and true picture vectors. One hybrid matcher uses all of it for Find Similar, catalogue search, More Like This, Similar for Less, room schemes, inspiration to products and the project agent's Shop This Photo.

Nothing about this is shown to clients. Studio screens show only the matches and a short reason, such as "Same boucle and curved arms".

## Pieces

| Where | What |
| --- | --- |
| `lib/catalogue/profile.ts` | The profile type, the schema the model fills, tidying (`normaliseProfile`), colour families from hex, scale from sizes, picture picking, the look text. Pure. `PROFILE_VERSION` |
| `lib/ai/profile-product.ts` | One vision call per product (`models.productProfile`, Claude Haiku 5.5) with up to six pictures shrunk to 1024 pixels |
| `lib/ai/embed-image.ts` | Picture vectors (`models.imageEmbedding`, Gemini Embedding 2 at 1536 dimensions). Text and pictures share the space. Use these for any picture matching so every vector is comparable |
| `lib/catalogue/knowledge.ts` | `profileBatch`: profile, look vector, picture vectors, then writes `products` (legacy look fields) and `product_knowledge` in one `db.batch` per product. `knowledgeReady` hides everything until the migration is run |
| `lib/catalogue/match.ts` | `matchProducts`, `matchPicture`, `productAsSource`, `matchWhere` |
| `lib/catalogue/match-rank.ts` | Reciprocal rank fusion, reasons, limits. Pure |
| `lib/pictures/shop.ts` (Shop This Photo) | Each piece seen in a picture goes through `findSchemeCandidates`, which is the matcher, with the piece's words matched by description, against product pictures and as keywords |
| `lib/catalogue/inspiration-match.ts` | Picture vectors for inspiration images, `roomInspirationVector` for schemes, `matchInspiration` |
| `lib/catalogue/knowledge-plan.ts` | Prices, typical usage, nightly cap and budget, backfill priority. Pure, no imports |
| `lib/catalogue/knowledge-backfill.ts`, `workflows/product-knowledge.ts`, `app/api/cron/product-knowledge` | The nightly backfill |
| `scripts/product-knowledge-report.ts` | Read only counts and cost estimates |
| `scripts/eval-product-matching.ts` | The 20 case offline eval |

## Tables (migration 0045_product_knowledge)

- `product_knowledge`, one row per product: `profile` (typed JSONB), `profile_version`, `profile_model`, `profiled_at`, `attempted_at`, `fingerprint` (name, description and picture), filter columns `category`, `sub_type`, `primary_material`, `colour_family`, `style_tags`, `scale`, `indoor_outdoor`, and `image_embedding` (main picture), `gallery_embedding` (average of all pictures), `image_model`, `image_count`. Indexes on studio plus category and sub type, colour family, material; GIN on style tags; HNSW on `image_embedding`.
- `inspiration_image_vectors`, one picture vector per inspiration image.
- `products_studio_width_idx` on `products (studio_id, width_mm)`. Width, depth and height stay on `products`.

`products.look_embedding` keeps its model and size, so every reader keeps working; once a product is profiled it holds the richer profile text vector.

## Matching

`matchProducts(studioId, { text?, imageEmbedding?, textEmbedding?, filters, roomSize?, budget?, source?, preferType?, limit?, where? })` builds three lists, each with the same filters in the database:

1. **Image**: nearest `image_embedding`, scored by the closer of the main picture and the gallery average. A real picture counts 2. Words turned into the picture space count 1.
2. **Text**: nearest `look_embedding`. Counts 1.
3. **Keyword**: `word_similarity` over `search_text` with the trigram index. Counts 0.5.

Each list reads 150 candidates through a 400 deep HNSW pool (falling back to a direct scan when filters leave fewer than 40). The lists are fused with reciprocal rank fusion (k = 60), products of `preferType` get a 15 percent nudge, a room size drops pieces that cannot fit with a walkway, and each result gets a reason from what both sides share (materials and fabric first, then shape and base, then colour family and style).

Filters: product types, category, sub type, colour family, material, style tag, supplier, price, budget, size, in stock, placeable only, favourites, excluded ids. Before profiles exist, colour and material fall back to the supplier's words and profile only filters are skipped.

## Freshness

- **Ingest** (every import, the weekly differential update, edits): the looks stage profiles new and changed products only (added or changed in the last 14 days and missing a look). Upserts already clear `looked_at` when the name, description or picture changes, so only those are paid for.
- **Nightly backfill** at 1:30 am Brisbane time, after the ingest safety net has copied pictures: products with no profile, an older `PROFILE_VERSION`, a moved fingerprint, or a stored picture without a picture vector. Only products whose picture copy is done or tried. Order: on a project, then added in the last 30 days, then newest. Batches of 25, capped at `KNOWLEDGE_NIGHTLY_MAX` products (default 3,000) and `KNOWLEDGE_NIGHTLY_BUDGET_USD` (default US$5) measured from real token usage. A product that fails is left for 20 hours.
- Bump `PROFILE_VERSION` to re-profile everything within the nightly limits.

## Cost (December 2026 gateway prices)

Measured on 200 live products: 4,022 input and 650 output tokens each with one picture, US$0.157 in all.

| | Per 1,000 products | Whole catalogue (55,251 current) |
| --- | --- | --- |
| One picture (most products today) | US$0.78 | about US$43 |
| Three pictures (planned for) | US$1.11 | about US$61 |
| Six pictures | US$1.59 | about US$88 |

Picture vectors are about US$0.05 per 1,000 pictures. At the default limits the catalogue is done in about 19 nights; 23,220 products are ready now and 32,034 wait for their picture copy.

## Eval

`scripts/eval-product-matching.ts`: 20 fixed cases (two each of ten kinds) in a pool of 200, mostly the same kinds, so a hit is the exact product. Each inspiration image is the product's own picture cropped, mirrored, toned and set small in a room-like frame. Results in `tests/fixtures/match-eval-results.json`:

| Method | Hit at 1 | Hit at 5 | Hit at 10 | MRR |
| --- | --- | --- | --- | --- |
| Before: old look vectors | 45% | 85% | 90% | 0.62 |
| After: fused (pictures 2, descriptions 1) | 75% | 95% | 95% | 0.85 |
| Fused with pictures 1.2 | 75% | 95% | 95% | 0.83 |
| Pictures alone | 100% | 100% | 100% | 1.00 |
| Profile description alone | 55% | 75% | 85% | 0.66 |

Pictures alone are perfect here because each inspiration image comes from the product's own photo; real inspiration rarely shows the exact product, which is why the description stays in the blend. The one miss is a flat patterned rug, where cropping removes most of the pattern.
