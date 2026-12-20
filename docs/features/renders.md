# Renders

A render is an AI generated picture of a room furnished with the products chosen for it. It shows the client what the room could look like. A render only ever shows real products: the room's selected products that can still be bought, or the pieces of a proposed scheme. It starts from a photo of the room, a view captured from the 3D plan, or nothing but a description. Every render is indicative, and carries a caption that says so.

## What It Does

- Makes a photorealistic picture of a room from its selected products, sending each product's supplier photo to the image model.
- Starts from a room photo (keeping the room itself as it is), a 3D plan view (keeping walls, openings and camera), or no image.
- Applies the room's style profile, size, finishes and the designer's notes.
- Records exactly what the model was asked and which product pictures were sent.
- Makes a new version from the same starting image with the room's current selections.
- Changes one item in a finished render and leaves the rest of the picture alone.
- Renders each proposed room scheme automatically so schemes can be compared by eye.

## User Flow

```mermaid
flowchart TD
  A[Renders on a project] --> B[Choose a room]
  B --> C{Room has a selected product that can be bought}
  C -- No --> D[Refused with a message to choose products first]
  C -- Yes --> E{Starting image}
  E -- Room photo --> F[Pick a photo from Inspiration]
  E -- 3D view --> G[Capture a view on the 3D plan]
  E -- None --> H[Describe in notes only]
  F --> I[Render is made in the background]
  G --> I
  H --> I
  I --> J{Result}
  J -- Ready --> K[View the render with its references]
  J -- Failed --> L[Try again]
  K --> M[Make a new version]
  K --> N[Change one item]
  K --> O[Add to a presentation]
```

## Screens and Routes

| Route | Screen | Who |
|---|---|---|
| `/projects/[projectId]/renders` | Renders list and the form to ask for one | Studio Admin, Designer |
| `/projects/[projectId]/renders/[renderId]` | Render: the picture, its starting image, references, new version and change one item | Studio Admin, Designer |
| `/projects/[projectId]/plans/[planId]/view` | 3D View, where a view is captured | Studio Admin, Designer |
| `/api/renders/[renderId]/image` | Serves the render. With `?which=base` it serves the starting image | Signed in studio team with `projects.manage` |
| `/api/present/[presentationId]/image` | Serves a render to someone allowed to see a presentation that includes it | Presentation viewers |

## Code Entry Points

| File | Role |
|---|---|
| `app/(app)/projects/render-actions.ts` | `createRender`, `makeNewVersion`, `changeOneItem`, `deleteRender`, `redrawPiece`, `redrawWithoutExtras` |
| `workflows/jobs.ts` | `renderWorkflow`, `checkRenderStep` |
| `lib/jobs/start.ts` | `jobs.render` |
| `lib/renders/generate.ts` | `generateRender`, `listRenders`, `getRender`, `NOTHING_TO_SHOW` |
| `lib/renders/prompt.ts` | Pure prompt builders: `buildRenderPrompt`, `buildEditPrompt`, `buildRemovePrompt`, `RENDER_CAPTION`, `IMPRESSION_CAPTION`, `MAX_REFERENCE_IMAGES` |
| `lib/renders/check-rules.ts` | Pure: counts from quantities (`countList`), parsing and summing up the product check, redraw wording |
| `lib/renders/checks.ts` | `checkFinishedRender`, `loadChecks`, `startCheck`, `checkPending` |
| `lib/ai/check-render.ts` | `checkRender`, the call to the `verify` model |
| `components/renders/render-check.tsx` | `CheckStatus` and `CheckDetails`, with the Redraw buttons from `check-forms.tsx` |
| `lib/ai/render-room.ts` | `renderRoom`, the call to the image model |
| `lib/schemes/render.ts` | `renderScheme`, used inside the scheme jobs |
| `lib/finishes/queries.ts` | `finishesForRender` |
| `lib/inspiration/store.ts` | `storeImage`, saving the result to the private store |
| `components/renders/` | `render-forms.tsx`, `capture-view.tsx` |
| `app/api/renders/[renderId]/image/route.ts` | Serves the picture after checking the studio |

## Data Touched

| Table | How It Is Used |
|---|---|
| `render_checks` | One row per render: the product check's status, result, model and cost. See [Product Check](#product-check) |
| `renders` | One row per render: room, optional scheme, starting image (`base_kind`, `base_pathname`), notes, the full `prompt`, the `model`, `references` (which products and whether each picture was sent), result path, status, error, and links for versions (`parent_id`) and single item changes (`edit_of_pathname`, `edit_slot_id`) |
| `room_slots`, `slot_options`, `product_variants`, `products`, `suppliers` | Read for the room's selected products, their sizes, materials, colours and pictures |
| `scheme_pieces` | Read instead of selections when the render belongs to a scheme |
| `style_profiles` | Read for the design direction, palette and things to avoid |
| `project_finishes`, `finishes` | Read for the finishes to apply |
| `inspiration_items` | Read when a room photo is the starting image |
| `rooms` | Read for the room's name and size |
| `audit_log` | Render requested, new version, item changed, deleted |

## Permissions

Every action requires `projects.manage`. Studio Admins and Designers hold it. Clients never reach the render screens or the render image route. A client sees a render only inside a presentation it has been added to, through the presentation's own image route.

## How It Works

### Render Generation

```mermaid
sequenceDiagram
  participant D as Designer
  participant A as createRender
  participant DB as Postgres
  participant W as renderWorkflow
  participant G as generateRender
  participant B as Private file store
  participant S as Supplier site
  participant AI as Image model
  D->>A: Room, notes and starting image
  A->>DB: Check the room has a product that can be bought
  A->>DB: Check no render for this room is in progress
  A->>DB: Insert renders row, status generating
  A->>W: jobs.render
  A-->>D: Render id
  W->>G: Render step
  G->>DB: Load room, style profile, selections and finishes
  loop Up to 12 products
    G->>B: Read the stored product picture
    G->>S: Or fetch the picture with safeFetch
  end
  G->>G: buildRenderPrompt
  G->>B: Read the starting image if there is one
  G->>AI: Text and pictures in order
  AI-->>G: One picture
  G->>B: storeImage
  G->>DB: Save prompt, model, references and result, status ready
  D->>DB: Page shows the result once ready
```

#### Before the Job Starts

`createRender` validates the input and then checks, in order:

1. The room belongs to the project.
2. The room has at least one selected product that is in stock and not discontinued. Otherwise the request is refused with the `NOTHING_TO_SHOW` message.
3. No render for the room is already being made. A render that has been generating for more than ten minutes is treated as stopped, marked failed, and no longer blocks new ones.
4. The starting image is valid:

| Base Kind | Source | Check |
|---|---|---|
| `photo` | An inspiration item of source `photo` on the same project | The item must exist and belong to the project |
| `view` | A picture captured from the 3D plan and uploaded to the project folder | The path must sit inside the project's folder for the signed in studio. The file is checked by content and GIFs are refused |
| `none` | No image | None |

It then inserts the row and starts `renderWorkflow` through `lib/jobs/start.ts`. When the job system cannot be reached, the same work runs straight after the response instead.

#### Gathering the Inputs

`generateRender` only proceeds for a render whose status is `generating`. It loads:

- **Products.** For a scheme render, the scheme's pieces that have a product. Otherwise the room's selections that are in stock and not discontinued. With none, the render is marked failed with the `NOTHING_TO_SHOW` message.
- **Product pictures.** Up to twelve (`MAX_REFERENCE_IMAGES`). The image model accepts fourteen images and one is kept for the starting picture. The studio's stored copy is used when there is one. Otherwise the picture is fetched from the supplier with `safeFetch` (6 MB limit, 12 second timeout). A picture that cannot be fetched, or is a GIF, is simply described in words.
- **Style profile.** The room's own, otherwise the project's.
- **Finishes.** Up to twelve lines from `finishesForRender`. A problem reading finishes never stops the render.

#### The Prompt

`buildRenderPrompt` in `lib/renders/prompt.ts` is a pure function. It returns the full prompt text and an ordered list of parts, where each product's picture follows straight after its name. This keeps the model from mixing products up.

| Section | Content |
|---|---|
| Opening | Depends on the base. For a photo: keep the walls, windows, doors, ceiling, fixed joinery and camera position, and remove the existing loose furniture. For a 3D view: keep walls, doorways, windows and camera, and replace the simple furniture shapes with the real pieces. For none: a furnished room from the list alone |
| Room size | The room's dimensions, with an instruction to keep furniture in true proportion |
| Design direction | The style profile's summary, palette and things to avoid |
| Products | First the exact count of every piece in words, from the quantities, such as "exactly one sofa, two armchairs and one coffee table. No more and no fewer of each". Then one line per item, such as "Armchair, exactly two: Bondi Armchair", with materials, colour and size, followed straight after by its picture when one was fetched. The model is told to reproduce each product faithfully and show nothing else |
| Finishes | The finishes and where each goes |
| Restriction | Do not add furniture, lamps, art or decor that is not listed, and do not repeat a listed piece to fill space. A sparse room is correct |
| Notes | The designer's notes |
| Style of image | Editorial interiors photography at eye level in natural daylight. No people, text, logos or watermarks |

`renderRoom` in `lib/ai/render-room.ts` sends the parts to the `render` model named in `lib/ai/models.ts` and takes the first image in the answer. No image in the answer is an error.

#### After the Model Answers

The picture is stored in the private store with `storeImage`. The row is updated with the prompt, the model name, the references and the result path, and its status becomes `ready`. Each reference records the item, the product name, the supplier name, the product option and whether its picture was actually sent. Any error marks the render `failed` with a plain message.

### Render Status

```mermaid
stateDiagram-v2
  [*] --> generating
  generating --> ready: Picture stored
  generating --> failed: Error or stopped responding
```

### New Version

`makeNewVersion` inserts a new render with the same starting image and the new notes, and sets `parent_id` to the first render in the chain. It uses the room's selections as they are now, so it is the way to refresh a render after products change.

### Change One Item

`changeOneItem` works on a finished render. The designer names an item that has a selected product. The new render row uses the finished picture as its starting image and records `edit_of_pathname` and `edit_slot_id`. `generateRender` then sends only two pictures: the finished render and that one product's photo. `buildEditPrompt` tells the model to change that one thing and keep the room, camera, lighting and every other piece exactly as they are. The picture being changed is kept as the new version's "before".

### Product Check

Every render is checked against its products straight after it is made, as its own workflow step (`checkRenderStep`, tried up to three times). The same happens after each scheme render.

1. Just before a render is marked `ready`, `startCheck` writes a `render_checks` row with status `checking`, so the scheme pages keep polling until the result is in.
2. `checkFinishedRender` reads the finished picture and each reference's product photo (stored copy first, then the supplier's site), and calls `checkRender` with the `verify` model. The render is image 1, and each product's photo follows straight after its line, with the expected count.
3. The model answers per piece (matches or not, with a short reason) and lists extras. `parseCheck` keeps one verdict per listed piece, marks any it did not answer as not checked, drops numbers that were not shown, and tidies and merges the extras.
4. The result, the model and the cost reported by the AI Gateway are saved. On the last failed attempt the row is marked `failed`.

| Screen | What Shows |
|---|---|
| Scheme cards and compare | "All 10 pieces match" in sage, or "2 pieces don't match" in clay with the extras |
| Scheme page | The same, plus each piece that does not match on its own card and under the impression, with **Redraw**, and **Redraw Without Extras** |
| Render page | A Product Check panel with the same buttons |

**Redraw** (`redrawPiece`) makes a new render through the Change One Item path: `edit_slot_id` is the scheme piece or room item with that product, and the notes say what was wrong and how many to show. **Redraw Without Extras** (`redrawWithoutExtras`) makes a new render with `edit_of_pathname` set and no `edit_slot_id`. `buildRemovePrompt` asks the model to take out what the notes list and keep every listed piece. Both new renders are checked again.

Until migration `0036_render_checks` has been run, `loadChecks` returns nothing and every write is skipped, so renders work exactly as before and no check status shows. The product check is studio only. It never appears in a presentation.

A trial on a demo studio scheme render with six pieces cost US$0.016 and took five seconds.

### Scheme Renders

When schemes are proposed or re-picked, `renderScheme` inserts a render with `scheme_id` set and `base_kind` of `none`, and calls `generateRender` directly inside the scheme job. These renders are shown with their schemes. `listRenders` leaves them out of the project's Renders list, and they do not count toward the project's next step. See [Room Schemes](room-schemes.md).

### Serving the Picture

`/api/renders/[renderId]/image` reads the session, requires `projects.manage`, loads the render scoped to the studio and streams the file from the private store. It answers 404 for anything else. The response is cached privately for a day and sent with a restrictive content policy.

### Caption

`RENDER_CAPTION` reads "Indicative visualisation only. Colours, proportions and products may differ from what is supplied." It is exported from `lib/renders/prompt.ts` for the screens and presentations that show renders.

## The Render Studio (21 December 2026)

The Renders page is a studio built from `components/renders/studio/`, with its data gathered once by `loadRenderStudio` in `lib/renders/studio-data.ts`. The plain rules (composer state, request mapping, include and exclude, refine, compare, estimate, direction lines) live in `lib/renders/studio.ts` and are tested in `tests/render-studio.test.ts`.

| Part | What It Does |
|---|---|
| Room rail (`data-guide="renders.rail"`) | Each room with its latest render's thumbnail, render and product counts, and a status in words |
| Composer (`renders.new`) | Room chips, Start From tiles, style words, product toggles with Add Product, shape, time of day, camera, variations, notes with suggestion chips, Make Render with the estimate |
| What Goes In (`renders.inputs`) | The start picture, style words, product references (which pictures are sent), room size, light, camera and shape, finishes, notes, estimate and the full instruction built with `buildRenderPrompt`, plus the presentation caption |
| Gallery (`renders.grid`) | A masonry of cards from the large copy, with progress and Cancel while making, a favourite star, View, Compare, Refine and a More menu |
| Viewer | Full screen, arrow keys move between renders, In This Render lists each product with picture, name, supplier, price and catalogue link |
| Compare | A before and after slider against the starting picture or another version of the room |
| Swap a Product | Picks an item in the render and a catalogue product, then makes an edit render with only that piece changed |

### Settings

Every studio render saves `renders.settings` (`RenderSettings`): `start` and `startId`, `aspect`, `light`, `camera`, `styleWords`, `excluded` (room item ids), `extras` (product option ids), the batch for variations and, for a swap, `swap`. Renders made before have `settings` null and work as before. `startOf` reads the start of any render. `base_kind` is still written (`baseKindOf`) for the screens that read it.

| Start | Request | Starting Picture | Prompt |
|---|---|---|---|
| `site`, `photo` | `site`, `photo` | Site photo or room photo | Keep the room, replace the furnishings |
| `view` | `view` (fresh capture) or `savedView` (an earlier render's captured view) | The captured view | Keep walls, openings and camera |
| `plan` | `plan` | The floor plan picture (not a PDF) | Find the room on the plan and show it from inside |
| `inspiration` | `inspiration` | The inspiration picture | Take its mood, light and colour only |
| `render` | `render` (Refine) | The earlier render | Keep room, camera and layout, apply the notes |
| `none` | `none` | None | A typical room of that kind |

`directionLines` adds the style words, the light, the camera (only when the start does not fix it) and the frame shape. The model is asked for the chosen shape at 4K (`imageConfig: { aspectRatio, imageSize: "4K" }`).

### Variations, Cancel and Favourites

`createRender` inserts one row per variation, sharing a batch id, and starts a job for each. `cancelRender` marks a render that is still being made as failed with "Cancelled." and `generateRender` only finishes a render still `generating`, throwing away a picture that arrives after a cancel. `setRenderFavourite` sets `renders.favourite`.

### Storage and Cost

The finished picture is stored at full size under the project's `renders/` folder, then `tryStoreVariants` makes the thumb, medium and large WebP copies (`thumb_pathname`, `medium_pathname`, `large_pathname`, with `width`, `height` and `blur`). The gallery and viewer use the large copy through signed links, with the original route as the fallback. Presentations serve the large copy. Download Original serves the full size file. The cost the gateway reports is saved in `cost_usd`.

The model is `google/gemini-3-pro-image` (`models.render`). At 4K a render costs about US$0.25 with its pictures (the photo tour measured US$0.246 to US$0.248 at 4K, and US$0.134 at 2K), and takes about a minute.

Migration `0046_render_studio` adds the columns. It must run before this code is deployed, because the render queries select them.

## Edge Cases and Limits

- **A room with no chosen products cannot be rendered.** There is nothing real to show.
- **Up to four renders per room at a time.** Variations run side by side. A request that would make more than four at once is refused.
- **More than twelve products.** The first twelve have their pictures sent. The rest are described in words. When changing one item, that item's picture is always read.
- **Only stored pictures are sent.** Product references come from the studio's own store (large copy, then medium, then the original). A product with no stored picture is described by its name, materials, colour and size. Supplier links are never fetched for a render.
- **Big pictures are shrunk before they are sent.** A starting photo or earlier render over 4 MB or 2560 pixels is sent as a 2560 pixel JPEG (`inputCopy`), and so is the render the product check reads.
- **Out of stock or discontinued selections** are left out of a new render.
- **Deleting a render** removes its result file unless another render still uses it as a starting image. A captured 3D view is removed with its last render. A room photo, site photo, floor plan or inspiration picture belongs to its own page and is left alone.
- **Edits list every piece.** A Change One Item, Redraw or Redraw Without Extras render records all the pieces the picture should show, not just the one changed, so the check and the scheme's out of date test keep working.
- **The model may still deviate.** The prompt forbids added objects and restyled products, but the result is a generated image and must be checked by the designer before it is shown to a client.
- **What is sent to AI.** The starting image, product photos, product names, materials, colours and sizes, the room name and size, the style profile, finishes and the designer's notes. No prices, trade costs, client names or addresses are in the prompt.
- **Mock mode.** With `AI_MOCK=1` outside production `renderRoom` returns a one pixel placeholder image.

## Related

- [Room Schemes](room-schemes.md)
- [Selections and Budget](selections-and-budget.md)
- [Floor Plans and 3D](floor-plans-and-3d.md)
- [Finishes and Samples](finishes-and-samples.md)
- [Inspiration and Moodboard](inspiration-and-moodboard.md)
- [Presentations and Approvals](presentations-and-approvals.md)
- [AI Architecture](../architecture/ai.md)
- [Background Work](../architecture/background-work.md)
- [File Storage](../architecture/storage.md)
- [Server Actions](../reference/server-actions.md)
- [Data Model](../DATA-MODEL.md)
