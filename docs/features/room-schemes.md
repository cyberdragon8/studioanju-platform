# Room Schemes

A room scheme is a complete furnishing proposal for one room: a named design direction and a real catalogue product for every piece the room needs. The AI proposes three schemes side by side, each kept within the room budget and rendered as a picture. The designer swaps, locks and re-picks pieces, then chooses one scheme. Choosing copies it into the room's selections, where the rest of the platform takes over.

## What It Does

- Works out what a room needs (the pieces) from the room, the brief, the style profile and the inspiration.
- Drafts three distinct design directions, each with a name, description, palette and materials.
- For every piece in every direction, finds the closest looking real products of the right type and has the AI pick the best and up to three alternatives.
- Keeps each scheme within the room budget using the same solver as the Selections screen.
- Leads every scheme screen with the real products: each supplier photo with its name, supplier, client price and quantity. The render comes second, as a small Room Impression marked "Indicative. The products listed are what you buy."
- Renders each scheme from its products' supplier photos, then checks the render against those photos. Pieces that do not match and anything extra can be redrawn.
- Shows pieces no supplier sells as dashed tiles with Find a Product and Remove From Scheme, and says how many pieces are priced.
- Lets the designer swap a piece for an alternative, lock a piece, and re-pick the unlocked pieces with a short request such as "warmer timber".
- Copies the chosen scheme into the room's schedule as selected products.

The AI never names a product itself. It only chooses among numbered candidates read from the catalogue, and anything it returns that was not offered is dropped.

## User Flow

```mermaid
flowchart TD
  A[Open a room then Room Schemes] --> B[Propose Schemes with an optional request]
  B --> C[Three schemes appear with live progress]
  C --> D[Compare schemes and renders side by side]
  D --> E[Open one scheme to fine tune]
  E --> F[Swap a piece for an alternative]
  E --> G[Lock pieces to keep]
  E --> H[Re-pick the unlocked pieces]
  F --> I[Render again]
  H --> I
  D --> J[Choose a scheme]
  I --> J
  J --> K[Pieces copied to Selections]
  K --> L[Project moves to the Selection stage]
```

## Screens and Routes

| Route | Screen | Who |
|---|---|---|
| `/projects/[projectId]/rooms` | Rooms list, with a link to each room's schemes | Studio Admin, Designer |
| `/projects/[projectId]/rooms/[roomId]/schemes` | Room Schemes: the latest batch of three side by side, the chosen scheme and earlier batches | Studio Admin, Designer |
| `/projects/[projectId]/schemes/[schemeId]` | Scheme: fine tune one scheme | Studio Admin, Designer |

## Code Entry Points

| File | Role |
|---|---|
| `app/(app)/projects/scheme-actions.ts` | `proposeRoomSchemes`, `swapPiece`, `setPieceLock`, `repickScheme`, `chooseRoomScheme`, `renderSchemeAgain`, `schemeProgress`, `removeSchemePiece`, `chooseProductForPiece` |
| `workflows/jobs.ts` | `proposeSchemesWorkflow`, `repickSchemeWorkflow` |
| `lib/jobs/start.ts` | `jobs.proposeSchemes`, `jobs.repickScheme`, `jobs.render` |
| `lib/schemes/propose.ts` | `planBatch` (needs and directions), `buildScheme` (products for one scheme), `needsOfScheme` |
| `lib/schemes/candidates.ts` | `findSchemeCandidates`, `candidatesByVariant`, `loadPricingRules` |
| `lib/schemes/rules.ts` | Pure rules: `cleanPicks`, `chooseWithinBudget`, `fitsRoom` |
| `lib/schemes/choose.ts` | `chooseScheme`, the copy into the schedule |
| `lib/schemes/render.ts` | `renderScheme` |
| `lib/schemes/progress.ts` | `progressWriter`, `schemeStates` |
| `lib/schemes/compare.ts` | Pure helpers for the compare view, price differences, stale render check and polling delay |
| `lib/schemes/queries.ts` | `listRoomSchemes`, `getScheme`, `proposingInRoom` |
| `lib/ai/schemes.ts` | The four AI steps: `planRoomNeeds`, `draftDirections`, `pickPieces`, `reviewScheme` |
| `components/schemes/` | Client components, including the progress polling in `scheme-forms.tsx`, and `scheme-products.tsx` for the product tiles, gap tiles and priced total |
| `lib/validation/schemes.ts` | `steerSchema`, the designer's optional request, up to 300 characters |

## Data Touched

| Table | How It Is Used |
|---|---|
| `room_schemes` | One row per scheme. Three share a `batch_id`. Holds name, description, palette, materials, `look_for`, status, progress line and error |
| `scheme_pieces` | One row per piece in a scheme, with product type, quantity, the chosen `variant_id`, `locked` and the reason |
| `scheme_piece_options` | The shortlisted products for a piece, offered as swaps, with a fit score |
| `renders` | A render row with `scheme_id` set and `base_kind` of `none` for each scheme picture |
| `products`, `product_variants`, `suppliers`, `pricing_rules` | Read to find candidates and price them |
| `style_profiles`, `inspiration_items`, `rooms`, `projects`, `room_slots` | Read as context for the AI |
| `room_slots`, `slot_options` | Written when a scheme is chosen |
| `projects` | Stage moved forward to `selection` when a scheme is chosen |
| `audit_log` | Schemes proposed, piece swapped, re-picked, chosen |

## Permissions

Every action requires `projects.manage`. Studio Admins and Designers hold it. Clients never see schemes. Every query is scoped to the signed in studio, and the scheme must belong to the project named in the action.

## How It Works

### AI Room Schemes

```mermaid
sequenceDiagram
  participant D as Designer
  participant A as proposeRoomSchemes
  participant DB as Postgres
  participant W as proposeSchemesWorkflow
  participant P as lib schemes propose
  participant AI as AI Gateway
  participant R as renderScheme
  D->>A: Propose Schemes
  A->>DB: Insert three room_schemes rows with one batch id
  A->>W: jobs.proposeSchemes
  A-->>D: Batch id
  W->>P: planBatch
  P->>AI: planRoomNeeds and draftDirections
  AI-->>P: Pieces needed and three directions
  P->>DB: Save name, palette and materials on each scheme
  par For each scheme
    W->>P: buildScheme
    P->>AI: Embed the direction text
    P->>DB: findSchemeCandidates per piece by look vector
    P->>AI: pickPieces from numbered candidates
    P->>P: cleanPicks then chooseWithinBudget
    P->>AI: reviewScheme may suggest swaps
    P->>DB: Save scheme_pieces and scheme_piece_options, status ready
  end
  par For each scheme
    W->>R: renderScheme
    R->>AI: Render from the product photos
    R->>DB: Save the render and clear the progress line
  end
  loop While any scheme is working
    D->>DB: schemeProgress every 2 to 6 seconds
  end
```

#### Step 1: Start

`proposeRoomSchemes` validates the optional request, checks the room belongs to the project, and refuses when schemes for the room are already being proposed. It inserts three `room_schemes` rows (`SCHEMES_PER_BATCH` is 3) with status `proposing`, positions 0 to 2 and the progress line "Getting started", then starts the background job.

#### Step 2: Plan the Batch

`planBatch` loads the context once:

| Context | Source |
|---|---|
| Room name, type, size and budget | `rooms` |
| Brief | `projects.brief`, first 2,000 characters |
| Style profile | The room's own profile, otherwise the project's |
| Inspiration | Descriptions, style tags and materials of analysed inspiration images. This room's images first. Up to 30. Photos of the room as it is now are labelled as such |
| Items already listed | Names of the room's existing `room_slots` |

Two AI calls run together with the `writing` model: `planRoomNeeds` returns the pieces (name, product type from the fixed list, quantity) and `draftDirections` returns the directions (name, description, palette, materials and a `lookFor` description of what the pieces should look like). When either comes back empty the whole batch is marked failed with a plain message.

#### Step 3: Build Each Scheme

`buildScheme` runs once per scheme, the three in parallel.

1. **Embed the direction.** The `lookFor` text, materials and colours are turned into a vector with the `embedding` model.
2. **Find candidates.** For each open piece, `findSchemeCandidates` returns up to 12 products ordered by how close their look vector is to the direction.
3. **Pick.** `pickPieces` shows the AI each piece with its numbered candidates (name, supplier, price, size and look description) and asks for the best and up to three alternatives per piece, chosen to work together as one room.
4. **Clean.** `cleanPicks` turns the numbers back into product option ids and drops any number that was not offered.
5. **Budget.** `chooseWithinBudget` keeps the AI's best picks when the whole scheme fits the room budget. When it does not, the optimiser chooses among the shortlisted products to fit the budget with the most margin. Locked pieces are never changed. A piece may end up empty.
6. **Review.** `reviewScheme` looks at the chosen set as a whole and may suggest swapping a piece for one of its own alternatives. A swap is only applied when the scheme still fits the budget.
7. **Save.** The pieces and their shortlists are written, and the scheme becomes `ready`.

A candidate must pass every one of these checks:

| Check | Detail |
|---|---|
| Right type | `products.product_type` equals the piece's type |
| Placeable | `products.placeable` is true |
| Described | The product has a look (`looked_at` and `look_embedding` are set) |
| Current | Not discontinued |
| Active supplier | `suppliers.active` is true |
| Priced and in stock | At least one option has a retail price and is available. The lowest priced such option is offered |
| Not a swatch | Names containing "swatch" or "sample" are left out |
| Fits the room | Width and depth are no more than the room's longest wall. Unknown sizes are kept |
| Has a client price | The project's sell policy must give a price |

Prices follow the project's sell policy and the supplier's discount rules. The room budget is compared on the same GST basis as the project budget. See [Pricing Engine](../architecture/pricing-engine.md).

#### Step 4: Render and Check

`renderScheme` inserts a `renders` row with the scheme's id and calls `generateRender` directly inside the job. The picture is made from the pieces' supplier photos with no starting image, with the exact count of each piece. Pieces with no product are never in the prompt, so they are not drawn. A failed scheme, or one with no products, is not rendered. The job then checks the render against the products in its own step. See [Renders](renders.md#product-check).

#### Real Products First

Every scheme screen leads with the products. The cards show a tile per piece: the stored supplier photo, product name, supplier, client price for the quantity, and the quantity. The compare view shows the same in each cell, with a small impression under each scheme's name. The scheme page lists the pieces first, with the total, the impression and its check beside them. Trade cost and margin show only with `projects.view_costs`. The project's Schemes page shows up to four product photos per scheme instead of the render.

#### Pieces With No Product

A piece with no product shows as a dashed tile, "No Supplier for This Yet", and the totals say "10 of 11 pieces priced". **Find a Product** opens `/catalogue?type=<product type>&piece=&scheme=&project=`. The catalogue names the piece, and Quick View offers **Use for This Piece**, which calls `chooseProductForPiece`: the product joins the piece's shortlist and becomes its product. **Remove From Scheme** calls `removeSchemePiece`.

#### Live Progress

Each stage writes a short line to `room_schemes.progress`, such as "Planning the room", "Choosing the sofa (2 of 7)", "Checking the budget" and "Rendering the room". Writes are queued in order and a failed write never stops the work. The page calls `schemeProgress` every two seconds for the first minute and every six seconds after that, and stops after twenty minutes.

### Scheme Status

```mermaid
stateDiagram-v2
  [*] --> proposing
  proposing --> ready
  proposing --> failed
  ready --> proposing: Re-pick
  ready --> chosen: Choose
  ready --> set_aside: Another scheme chosen
  chosen --> set_aside: Another scheme chosen
  chosen --> proposing: Re-pick
  set_aside --> chosen: Choose
  set_aside --> proposing: Re-pick
```

### Swap, Lock and Re-pick

| Action | What It Does |
|---|---|
| `swapPiece` | Sets a piece to one of its shortlisted products. A product that is not on the piece's shortlist is refused |
| `setPieceLock` | Locks or unlocks a piece. A piece needs a product before it can be locked |
| `repickScheme` | Sets the scheme back to `proposing` and starts `repickSchemeWorkflow`, which runs `buildScheme` again for the unlocked pieces with the designer's request added to the direction, then renders again. Refused when every piece is locked |
| `renderSchemeAgain` | Makes a fresh render of the scheme as it is now. Refused while a render of the scheme is already being made |

Swap, re-pick, render again and choose are all refused until the scheme has finished (`ready`, `chosen` or `set_aside`). The compare helpers in `lib/schemes/compare.ts` show the price difference of each alternative and flag a render as stale when the pieces have changed since it was made.

### Choosing a Scheme

`chooseRoomScheme` calls `chooseScheme` in `lib/schemes/choose.ts`:

1. For each piece with a product, find the room's item (`room_slots`) with the same name, ignoring case. Create it when missing. Update its quantity when different.
2. Add the product as an option (`slot_options`) with source `ai` and a fit score of 85, or update the reason when it is already there.
3. Select that option and clear selection and lock on the item's other options.
4. Items that came only from a previously chosen scheme in the room lose their selection. The items stay, unselected, so room totals never count both schemes.
5. Mark this scheme `chosen` and the room's other ready or chosen schemes `set_aside`.

Running it twice changes nothing. The project stage then moves forward to `selection` through `advanceStage`, which only ever moves forward. From here Selections, presentations, approvals, orders and invoices work on `room_slots` and `slot_options` exactly as they do for selections made by hand.

## Edge Cases and Limits

- **One batch at a time per room.** A second proposal is refused while one is in progress.
- **Nothing in the catalogue suits a piece.** The piece is saved empty with the reason "Nothing in the catalogue suits this yet." It shows as a dashed tile and is left out of the render.
- **Nothing shortlisted fits the budget.** The piece is saved empty with the reason "Nothing shortlisted fits within the room budget."
- **No room budget.** The AI's best picks are used as they are.
- **Products not yet described by AI** are never candidates. A new import must finish its look step first. See [Catalogue](catalogue.md).
- **Locked pieces can go out of stock.** A locked product is kept even when it has since become unavailable or discontinued. The scheme screens show that state.
- **Job cannot be queued.** `lib/jobs/start.ts` runs the same work after the response instead, so a proposal is never silently dropped.
- **Mock mode.** With `AI_MOCK=1` outside production each AI step returns fixed results and the render is a placeholder image.
- **What is sent to AI.** Room details, the brief, the style profile, inspiration descriptions, and for each candidate its name, supplier name, client price, size and look description. Trade cost and margin are not sent.

## Related

- [Selections and Budget](selections-and-budget.md)
- [Renders](renders.md)
- [Catalogue](catalogue.md)
- [Inspiration and Moodboard](inspiration-and-moodboard.md)
- [Projects and Rooms](projects-and-rooms.md)
- [Pricing Engine](../architecture/pricing-engine.md)
- [AI Architecture](../architecture/ai.md)
- [Background Work](../architecture/background-work.md)
- [Server Actions](../reference/server-actions.md)
- [Data Model](../DATA-MODEL.md)
