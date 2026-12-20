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
| Web Clipper | While the designer views the listing in their own browser, the extension reads the gallery image addresses from the page, fetches the images from the browser and sends them with the address, beds, baths, car spaces and land size (added in the second release) |
| Domain API | With `DOMAIN_API_KEY` set, a pasted domain.com.au link is fetched through Domain's official listings API (added in the second release) |

A pasted realestate.com.au link explains in one line to use the Web Clipper or upload.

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

## Related

- [Floor Plans and 3D](floor-plans-and-3d.md)
- [Inspiration and Moodboard](inspiration-and-moodboard.md)
- [Renders](renders.md)
- [Site Visits](site-visits.md)
