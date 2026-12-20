# Photo Tour

A photo tour is a photo quality 360 degree picture of each room of a project, made from the floor plan, the 3D model and the products chosen for each room. Clients click through it room to room, like a property virtual tour: drag (or move an iPad) to look around, tap a marker in a doorway to walk into the next room, with a small floor plan showing where they stand and which way they face. Every picture is indicative and carries the render caption.

## What It Does

- **Build Your Tour.** Five live checks (Floor Plan: uploaded, read, rooms matched; Room Sizes; Products Chosen; Furniture Placed; Style), each with the one click that fixes it: Upload Floor Plan, Import the Listing, Read the Plan, Review Rooms, Add Room Sizes, Open Selections, Place Furniture Automatically, Review in 3D, Choose a Scheme.
- **Create the Photo Tour.** One button starts `buildTourWorkflow`, which works through what is missing in order: reads the plan if it has not been read, places the chosen furniture if any is unplaced, then makes every room still missing. The steps are saved on `photo_tours.build`, and each room's stage (`queued`, `preparing`, `making`) on its row, so the page shows a timeline per room.
- **Start From Site Photos.** With no plan, each room with interior site photos is made from up to four of them plus its chosen products, so the page is useful on day one.
- Draws each room's plain 360 degree view on the server from the plan and its placed furniture (`lib/tour/base-render.ts`), so a tour is made with no browser open. Earlier the view was captured from the 3D model in the browser.
- Turns each view into a photoreal 360 degree picture with an image model, keeping every wall, doorway, window and the camera exactly, and furnishing it with the room's real chosen products, finishes and style profile.
- Records the prompt, model, product references and cost of each picture. About US$0.25 a room.
- Works out the doorway markers from the plan's doors and the standing points, and a label for each placed product from where it stands. Nothing about either is stored.
- Marks a room Out of Date when its selections, finishes or style change, with one click to remake it.
- Shows the tour to clients in a presentation section and on the client portal's home page, read only, with each chosen product's name and client price. No suppliers, costs or trade data.
- Before a project has a tour, a sample room (drawn by `scripts/tour-sample.ts` into `public/tour`) shows what the client will see.

## User Flow

```mermaid
flowchart TD
  A[Photo Tour on a project] --> B{Tables and build columns present}
  B -- No --> C[Not switched on yet]
  B -- Yes --> D[Build Your Tour checks]
  D --> E{Any room made}
  E -- No --> F[Sample room and benefit tiles]
  E -- Yes --> G[Your Tour: viewer, plan with room names, room cards]
  D --> H[Create the Photo Tour]
  D --> I[Start From Site Photos]
  H --> J[buildTourWorkflow: read plan, place furniture, make rooms]
  I --> J
  G --> K[Remake or Refine With Notes]
  K --> L[photoTourWorkflow, one room per step]
  J --> M[Room Ready]
  L --> M
  G --> N[Preview as Client]
  G --> O[Share Link or Add to Presentation]
  G --> P[Download zip]
  O --> Q[Client walks through it in the presentation and on the portal]
```

## Screens and Routes

| Route | Screen | Who |
|---|---|---|
| `/projects/[projectId]/tour` | Photo Tour: Build Your Tour, sample room, Your Tour, room cards | Studio Admin, Designer |
| `/projects/[projectId]/tour/preview` | Preview as Client: the tour filling the screen | Studio Admin, Designer |
| `/api/tour/[tourRoomId]/image` | Serves a room's picture. With `?which=base` the plain view it was made from | Signed in studio team with `projects.manage` |
| `/api/tour/download/[projectId]` | Every made room's picture in one zip | Signed in studio team with `projects.manage` |
| `/api/present/[presentationId]/image?panorama=` | Serves a room's picture to someone allowed to see a presentation with a tour section | Presentation viewers |
| `/present/view/[presentationId]` | The presentation, with the tour as one screen | Clients and studio |
| `/portal` | "Walk Through Your Home" on the client's home page | Clients |

## Code Entry Points

| File | Role |
|---|---|
| `lib/tour/geometry.ts` | Pure: panorama direction formula, standing points, passages and doorway markers, centring the picture sent to the model, seam blending, pole settling and rolling |
| `lib/tour/view.ts` | Pure: `buildTourView`, what a viewer is given (rooms, pictures, markers, mini plan) |
| `lib/tour/status.ts` | Pure: room state (Not Started, Creating, Ready, Out of Date, Could Not Be Made) and the inputs fingerprint |
| `lib/tour/prompt.ts` | Pure: `buildPanoramaPrompt` |
| `lib/tour/image.ts` | `prepareBase` and `finishPanorama` (sharp) |
| `lib/ai/panorama.ts` | `generatePanoramaImage`, the call to the `panorama` model, returning the picture and the gateway's cost |
| `lib/tour/generate.ts` | `generatePanorama`, one room end to end |
| `lib/tour/queries.ts` | Tour and room queries, `roomInputs`, `loadTourView` (with product labels and prices when asked) |
| `lib/tour/ready.ts` | `photoTourReady`, the switch that hides the feature until the tables exist |
| `lib/tour/readiness.ts` | Pure: Build Your Tour checks, `chooseMode`, `buildSteps` and `runTourBuild` (the job's step order) |
| `lib/tour/base-render.ts` | Pure: the plain 360 degree view drawn from the plan, walls, openings and furniture blocks |
| `lib/tour/build.ts` | The work behind each Create the Photo Tour step |
| `lib/tour/page-data.ts` | `loadTourPage`: readiness inputs, room cards, map and presentations |
| `lib/tour/sample.ts` | The sample room and its labels |
| `lib/tour/zip.ts` | Pure: the stored zip for Download |
| `lib/tour/auto-place.ts`, `lib/tour/auto-place-note.ts` | Calls Floor Plans' automatic placing from the job, and words its timeline note |
| `workflows/jobs.ts` | `buildTourWorkflow`, `photoTourWorkflow` and their steps |
| `app/(app)/projects/tour-actions.ts` | `createPhotoTour`, `remakeRooms`, `readPlanAgain`, `addTourToPresentation`, `setStandingPoint`, `setStartRoom`, `choosePlan` |
| `components/tour/build-panel.tsx` | Build Your Tour and the timeline |
| `components/tour/tour-hero.tsx` | The sample room and benefit tiles |
| `components/tour/tour-overview.tsx` | Your Tour: top actions, plan with room names, room cards, standing point picker |
| `components/tour/tour-viewer.tsx` | The 360 degree viewer (plain three.js sphere and shader): drag with glide, held arrow keys, Move to Look, product labels, In This Room, Next and Previous Room |
| `components/tour/tour-mini-plan.tsx` | The small floor plan with the view wedge |

## Data Touched

| Table | How It Is Used |
|---|---|
| `photo_tours` | One per project: the plan it is built from (empty for a tour from site photos), the room it opens in, and `build`, the latest Create the Photo Tour run |
| `photo_tour_rooms` | One per plan space, or per project room (`room:<id>`) for a tour from site photos: `source` (plan or photos), `stage` while being made, standing point, the point the current picture was taken from (`shot_x`, `shot_y`), captured view and result paths, status, version, notes, prompt, model, references, `cost_usd`, `inputs_key`, error and times |
| `presentation_sections` | A section of kind `tour` shows the project's tour |
| `floor_plans`, `plan_placements` | Read for walls, openings, rooms and placed furniture. Create the Photo Tour can start reading an uploaded plan |
| `project_photos` | Interior site photos sorted into rooms, for Start From Site Photos |
| `room_slots`, `slot_options`, `products`, `style_profiles`, `project_finishes` | Read for what each room shows |
| `audit_log` | Tour created, plan changed, rooms started |

The tables are added by migration `0034_photo_tour`, which also adds `tour` to `section_kind`. Until that migration has run, `photoTourReady` returns false and the menu entry, page, presentation option and portal section are all hidden.

## How It Works

### The Plain View

For each plan room, `renderBasePanorama` draws a 2048 by 1024 equirectangular view from the standing point at 1.6 metres. Walls are vertical, so each column is worked out once: every wall and furniture block its direction meets, nearest first. Each row then asks which of those it reaches at its tilt, or whether it meets the floor or ceiling first. Doorways let the view through to the next room; windows in outside walls show daylight. Furniture placed on the plan is drawn as plain blocks at its catalogue size. The middle of the picture looks up the page and turning right is clockwise on the plan, the same formula the viewer uses. The view is stored as the room's `base_pathname`.

### From Site Photos

A room made from site photos sends up to four interior photos of the room, then up to nine product pictures, with `buildPhotoPanoramaPrompt`: keep the room's shape, windows, doors and fixed features, take away the owner's things, and furnish it with exactly the chosen products. The model is asked for its widest shape (21:9) and the picture is fitted to exactly 2:1. These rooms do not line up with the plan, so they get no doorway arrows or placed labels, only the In This Room list.

### Making the Picture

```mermaid
sequenceDiagram
  participant W as photoTourWorkflow
  participant G as generatePanorama
  participant B as Private store
  participant AI as Image model
  W->>G: One step per room, three at a time
  G->>G: Standing point, placed pieces in the room, chooseCentreYaw
  G->>B: Read the captured view
  G->>G: prepareBase, roll so the chosen direction is in the middle
  G->>AI: View, then each product name and picture, finishes, style, notes
  AI-->>G: About 5800 by 2900 picture and its cost
  G->>G: finishPanorama, 4096 by 2048, blend the join, roll back, settle the poles
  G->>B: Store, then remove the earlier picture
```

Image models compose around the middle of a picture and are least careful at its edges. So before sending, the captured view is rolled sideways (`chooseCentreYaw`, `rollForYaw`):

- When furniture is placed in the room, the middle faces the placed pieces (weighted by footprint, rugs aside). Without this, the model recentred the furniture on the window; with it, it kept every block where it was placed.
- With nothing placed, the middle is chosen so the join at the edges falls as far as possible from any doorway or window, on plain wall.

After the model answers, the picture is resized to exactly 2:1, the join at its edges is blended across about 1 percent of the width (`blendSeam`), it is rolled back so the middle looks up the page again, and the top and bottom rows are settled to a single colour each (`settlePoles`), which removes pinching and swirls at the poles. The canonical left and right edges were in the middle of what the model drew, so they are continuous by construction.

### Model Choice

Trials were run on the demo studio's Ground Floor plan (living, dining, bedroom, entry and study), against the live AI Gateway model list in December 2026. Trial outputs are kept outside the repository.

| Model | Walls, doors, windows | Placed furniture | Quality | Output | Cost per room |
|---|---|---|---|---|---|
| `google/gemini-3-pro-image` | Kept every one | Followed once centred | Photoreal across 360 degrees | 5824 by 2880 at 4K | US$0.248 at 4K (US$0.134 at 2K) |
| `google/gemini-3.1-flash-image` | Added a window that is not on the plan | Rug became wall to wall | Good | 1456 by 720 | about US$0.07 |
| `openai/gpt-image-2` | Kept | Partly followed, added a second armchair | Softer, hazy windows | 2048 by 1024 | US$0.076 |
| `bytedance/seedream-5.5` | Kept | Added a second sofa and a platform | Good, but a visible watermark by default | 2048 by 1024 | US$0.084 |

`google/gemini-3-pro-image` is the `panorama` model in `lib/ai/models.ts`, asked for at its 4K size. It keeps the 2:1 shape of the view it is given, so no aspect setting is needed. The picture is stored at 4096 by 2048, which stays sharp on an iPad held in landscape and fits a phone's graphics memory with two pictures held during a transition.

A single equirectangular edit was reliable enough that the six cube face approach was not needed. Six separate face edits would cost six times as much and furnish each face independently, so a sofa could change between faces.

The prompt also lists a count of every piece ("one armchair, one sofa"), because every model tended to add a matching pair.

### Cost

Each room's cost, as reported by the gateway, is stored on its row in `cost_usd` and totalled on the Photo Tour page. In trials it was US$0.246 to US$0.248 per room, and each room took 43 to 59 seconds. Renders have no per studio spend limit, so the tour has none either.

### Doorway Markers

`passages` finds each door with a room on both sides (testing a point 250 millimetres beyond each face of the wall), and each stretch at least 600 millimetres long where two rectangular rooms meet with no wall between them. `hotspotsFor` places one marker per connected room in the tour, in the direction of the doorway from the room's standing point and 1.1 metres up, keeping the nearest passage when there are several. The viewer projects each marker onto the screen every frame.

Markers use the point each picture was actually taken from (`shot_x`, `shot_y`), so moving a standing point does not misplace them before the room is made again.

### Viewer

`tour-viewer.tsx` draws the picture on the inside of a sphere with a shader that uses the plain view's direction formula, so the two cannot disagree. Two pictures are blended while moving between rooms, with the view briefly narrowing, after turning to face the doorway. Drag to look (a released drag glides to a stop), pinch or scroll to zoom, held arrow keys turn smoothly, N and P change room, F goes full screen, Next and Previous Room buttons, a labelled pill for each placed product with its client price, **In This Room** with every product and the room total, **Move to Look** on devices with motion sensors (asking permission on iOS), **Full Screen** (or filling the window where full screen is not offered), a room list and the mini plan. Neighbouring rooms' pictures are fetched in the background.

### Room State

| State | When |
|---|---|
| Not Started | No picture has been made |
| Creating | Being made, for less than 20 minutes |
| Ready | Made, and the fingerprint of its selections, quantities, finishes and style still matches |
| Out of Date | Made, but the fingerprint has changed |
| Could Not Be Made | Failed after retries, or stopped responding |

## Permissions

The studio screens, actions and studio image route require `projects.manage`. All queries filter on the signed in studio. Clients only reach the tour through a presentation they can see, whose image route serves a panorama only when the presentation has a tour section and the room belongs to the presentation's project.

## Edge Cases and Limits

- **Rooms not linked to a project room**, or with nothing chosen, are made finished but empty.
- **A room with no door** has no markers. Clients can still reach it from the room list, Next Room or the mini plan.
- **Automatic furniture placing** belongs to Floor Plans (`placeFurnitureForStudio` in `lib/plans/auto-place.ts`). The job calls it for the tour's plan; Furniture Placed calls `placeFurnitureAutomatically` from its own button. When nothing can be placed the run goes on and unplaced pieces are set out the way a designer would.
- **Choosing another plan** removes the tour's rooms and pictures and starts again from that plan.
- **Only one tour per project.**
- **The model may still deviate.** Check each room before sharing.
- **What is sent to AI.** The plain view or the room's site photos, product photos, names, materials, colours and sizes, the room name and size, the style profile, finishes and notes. No prices, trade costs, client names or addresses.
- **Mock mode.** With `AI_MOCK=1` outside production, the plain view (or the first site photo) is returned as the picture.

## Related

- [Floor Plans and 3D](floor-plans-and-3d.md)
- [Renders](renders.md)
- [Presentations and Approvals](presentations-and-approvals.md)
- [Client Portal](client-portal.md)
