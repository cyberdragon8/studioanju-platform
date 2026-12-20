# Site Photos and Property Listings

Site Photos holds photos of the client's actual home: from the property listing (realestate.com.au or domain.com.au) or files the agent or client sent. They are not inspiration. Interior photos are tagged to a room, floor plans from the listing go straight into Floor Plans through the normal plan reading, and any photo can be copied to Inspiration or used as the starting image of a render.

## What It Does

- Imports a listing as a set of files: photos and floor plans.
- Tags each file Exterior, Interior or Floor Plan, and suggests the room for an interior from the picture and the project's room list. The designer confirms every tag and room in a picker grid.
- Imports the files the designer chose: photos become site photos, floor plans become floor plans and are read, and photos marked Use as Inspiration are also copied to Inspiration. Files not chosen are deleted.
- Lets the designer change a photo's tag and room later, copy it to Inspiration, start a render of its room from it, or delete it.
- Shows one line in the studio UI that listing photos are for the studio's design work only. Site photos are never shown to clients and are not added to presentations.

## How the Files Arrive

Both listing sites prohibit automated scraping and block bots. The platform never fetches a listing page, uses no proxy and does not work around anti-bot measures.

| Path | How |
|---|---|
| Upload | The designer drags in the photos and floor plan PDF the agent or client sent |
| Web Clipper | While the designer views the listing in their own browser, the extension reads the gallery image addresses from the page, fetches the images from the browser and sends them with the address, beds, baths, car spaces and land size |
| Domain API | With `DOMAIN_API_KEY` set, a pasted domain.com.au link is fetched through Domain's official listings API (`GET https://api.domain.com.au/v1/listings/{id}` with `X-Api-Key`). Its photos and floor plans are downloaded with `safeFetch`. Without the key the Domain path is hidden |

A pasted realestate.com.au link explains in one line to use the Web Clipper or upload. So does a domain.com.au link when there is no API key.

The extension asks for no site access up front. Its `optional_host_permissions` name only the listing picture servers, and the browser asks the designer for them the first time they send a listing. Pictures over 3.5 MB, or in a format other than JPG, PNG or WebP, are saved again as JPEG in the browser before sending. After sending, the extension opens `/projects/[projectId]/photos?listing=` where the picker runs.

## Entry Points

- Site Photos page, Design menu: `/projects/[projectId]/photos`. `?listing=` opens a staged listing in the picker.
- Add Inspiration: the Property Listing tile.
- Floor Plans: the From a Listing option.
- The New Project wizard has no property step, so it has no entry point.

## Code Entry Points

| File | Role |
|---|---|
| `app/(app)/projects/[projectId]/photos/page.tsx` | Site Photos: the import, photos grouped by room, imported listings |
| `components/listings/listing-import.tsx` | The import: upload, the picker grid with tags and rooms, the summary, and the copyright line |
| `components/listings/site-photo-card.tsx` | One site photo with its tag, room and actions |
| `app/(app)/projects/listing-actions.ts` | `stageListingUpload`, `suggestListingItem`, `importListing`, `discardListing`, `updateSitePhoto`, `sitePhotoToInspiration`, `deleteSitePhoto` |
| `lib/listings/tags.ts` | Pure: starting tags, applying a suggestion, planning an import, the summary line, listing site and Domain id from a link |
| `lib/listings/rooms.ts` | Pure: the kind of room words describe, and which project room a photo belongs in |
| `lib/listings/store.ts` | Storing and checking listing files, listing and site photo queries |
| `lib/listings/ready.ts` | `listingsReady`, the switch that hides the feature until the tables exist |
| `lib/ai/listing-photo.ts` | `classifyListingPhoto`, the `listingPhoto` model call |
| `lib/plans/start.ts` | `startPlanFromFile`, shared with the Floor Plans upload |
| `app/api/listings/[listingId]/file/route.ts` | Serves a staged file to the studio |
| `app/api/site-photos/[photoId]/image/route.ts` | Serves a site photo to the studio |
| `extension/lib/listing.js`, `extension/lib/collect.js` (`collectListing`) | The Web Clipper's listing reader: address, facts, gallery photos and floor plans from the page the designer is viewing |
| `app/api/clipper/listing/route.ts` | Starts a clipped listing (`listing.clip` token action) |
| `app/api/clipper/listing/[listingId]/file/route.ts` | Takes one photo or floor plan the browser fetched. Up to 4 MB, 60 a listing, open for two hours |
| `lib/listings/domain.ts`, `lib/listings/domain-api.ts` | Reading Domain's API response, and the call itself |
| `lib/validation/listings.ts` | The clip request, shared by the API and the tests |

## Data Touched

| Table | How It Is Used |
|---|---|
| `property_listings` | One row per listing: source, status (`staged`, `imported`), link, address, beds, baths, car spaces, land size, staged files as JSON, import summary |
| `project_photos` | One row per site photo: tag (`exterior`, `interior`), room, caption, file, link to the listing and to an Inspiration copy |
| `floor_plans` | A chosen floor plan starts reading exactly like an upload |
| `inspiration_items` | A copy for each photo marked Use as Inspiration |
| `renders` | A render can start from a site photo (`base_kind` `photo`) |
| `audit_log` | `listing.staged`, `listing.imported`, `plan.uploaded` with `via: listing` |

Migration `0037_property_listing` adds the two tables. Until it has run, the menu entry, the tile, the Floor Plans option and the import stay hidden.

## How It Works

Files are stored under `studios/{studioId}/projects/{projectId}/listing/`. Each file's first bytes decide what it is: JPG, PNG, WebP or PDF, up to 25 MB, 60 a listing.

On staging, a PDF or a file named or captioned as a floor plan starts as Floor Plan, outside words start as Exterior, and the rest as Interior with a room from the caption when it names one. The picker then asks for each photo not yet looked at, four at a time. `suggestListingItem` sends the photo and the room names to the `listingPhoto` model, maps the answer to a project room with `suggestRoom` (exact name, then same kind and number, then a close kind), and writes that one item back with `jsonb_set`, so parallel suggestions never overwrite each other. A photo the designer has already changed keeps their choice.

`importListing` claims the listing first (status `staged` to `imported`) so a second click cannot import twice, then runs `planImport`: a room is kept only for an interior and only when it belongs to the project, a PDF is always a floor plan, and floor plans are named Floor Plan, or Floor Plan 1, 2 and so on.

Deleting a site photo keeps the file while a render still uses it as its starting image.

## Project Pictures: Understanding, Search and Shop This Photo

Every project picture is understood once and kept in one table, `project_pictures` (migration `0042_project_pictures`): site photos (`project_photos`), site visit photos, floor plan files, finished renders, photo tour pictures and inspiration images. Each row holds a detailed description (`understanding`: room type, summary, styles, palette with hex, materials, finishes, every piece with type, colour, material, rough size in mm and position, light, mood, and for floor plans each room's printed size and the openings), short `tags`, the embedded `text`, and a 1536 dimension `embedding` from the same model as the products' `look_embedding`, so pictures and products share one vector space. Indexes: HNSW on the embedding, GIN on the tags, trigram on the text.

**One table, keyed by `(source, source_id)`, rather than a table or columns per kind.** Retrieval, Shop This Photo and the nightly sweep read one table through one vector index, scoped by `studio_id` and `project_id`, whatever the picture is. The source rows are not changed. The cost is no foreign key to the source row, so the nightly sweep removes rows whose source is gone, and a new file on the same row (a render made again) resets the row to pending.

| What | Where |
|---|---|
| Schema and pure parsing | `lib/db/schema/pictures.ts`, `lib/pictures/understanding.ts`, `lib/pictures/refs.ts` |
| The vision call (pictures shrunk to 1568 px, PDFs as they are) | `lib/ai/understand-picture.ts`, model `pictureUnderstanding` in `lib/ai/models.ts` |
| Reading each kind of source | `lib/pictures/sources.ts` |
| Understanding, retries (3 tries), nightly plan | `lib/pictures/indexer.ts`, `workflows/pictures.ts`, `/api/cron/pictures` (2:30am Brisbane) |
| Scoping (studio team only, always the studio) | `lib/pictures/scope.ts` |
| Search by words and meaning, similar pictures, room notes for schemes | `lib/pictures/retrieve.ts` |
| Shop This Photo | `lib/pictures/shop.ts`, `lib/pictures/shop-rank.ts`, `components/pictures/shop-this-photo.tsx` |
| Actions (Shop This Photo, Use as Inspiration) | `app/(app)/projects/picture-actions.ts` |

**When pictures are understood.** Straight after a listing import (site photos), a site visit photo upload, a floor plan being read, a render finishing (including scheme renders), a photo tour room being made, and inspiration images being analysed (uploads, links, Pinterest, the Web Clipper). Each runs as a workflow step that never fails the job it follows. Nightly, the sweep lists anything missing or waiting for another try, up to 300 pictures, in batches of 8, and stops once the run has spent `PICTURE_SWEEP_BUDGET_USD` (default US$5) as reported by the AI Gateway (US$0.02 is assumed when no cost is reported).

**Where it is used.** Ask has a `searchProjectPictures` tool (words, or pictures like another one, by project, room and kind). Scheme planning adds the room's site photo descriptions and the floor plan's size and openings to the room context; renders are left out so a past proposal does not steer a new one. Shop This Photo (site photos, renders, inspiration) embeds each detected piece's text, takes 24 candidates of the same product type from `findSchemeCandidates` (active suppliers, in stock, priced, nearest look first) and ranks them 60% look order, 25% size closeness, 15% colour and material words, dropping any whose size closeness is under 0.5. Use as Inspiration copies any project picture to Inspiration.

**Access.** Studio members with `projects.manage` only. The client portal never reads `project_pictures`, and nothing here says AI to a client.

**Cost.** Claude Sonnet 5.5 on the gateway is US$2 per million input tokens and US$10 per million output tokens. A picture shrunk to 1568 px is about 1,600 tokens, plus about 700 tokens of instructions and schema, so about US$0.005 in; the detailed answer is about 900 to 1,200 tokens, about US$0.010 out. The embedding is about US$0.00001. About US$0.015 a picture, so about US$15 per 1,000 pictures (US$12 to US$20 depending on how busy the room is). Shop This Photo adds only piece embeddings, a fraction of a cent.

## Related

- [Floor Plans and 3D](floor-plans-and-3d.md)
- [Inspiration and Moodboard](inspiration-and-moodboard.md)
- [Renders](renders.md)
- [Site Visits](site-visits.md)
