import type { TourBuild, TourBuildStepKey } from "@/lib/db/schema/tours";

// Build Your Tour: what a project has ready for its photo tour, what is missing, and the one click that fixes each
// gap. Pure, so the studio's page, the background job and the tests all read the same answer.

export type PlanStatus = "extracting" | "draft" | "ready" | "failed";

export type ReadinessInput = {
  projectId: string;
  // The newest uploaded or drawn plan, whether or not it can be toured yet.
  plan: { id: string; status: PlanStatus; hasSource: boolean; hasGeometry: boolean; spaces: number; matched: number } | null;
  rooms: { total: number; sized: number };
  products: { rooms: number; withProducts: number };
  furniture: { chosen: number; placed: number; autoPlace: boolean };
  style: { rooms: number; styled: number; projectStyle: boolean };
  sitePhotos: { photos: number; rooms: number };
  // The rooms already in the tour.
  tour: { rooms: number; ready: number; creating: number };
};

export type CheckKey = "plan" | "sizes" | "products" | "furniture" | "style";
export type CheckState = "done" | "partial" | "todo" | "working";
export type CheckAction = { kind: "link"; label: string; href: string } | { kind: "read_plan"; label: string; planId: string } | { kind: "place_furniture"; label: string };
export type SubCheck = { label: string; done: boolean };
export type ReadinessCheck = {
  key: CheckKey;
  title: string;
  state: CheckState;
  // A short line such as "3 of 5 rooms".
  summary: string;
  detail: string;
  actions: CheckAction[];
  steps?: SubCheck[];
};

const of = (done: number, total: number, noun: string) => `${done} of ${total} ${total === 1 ? noun : `${noun}s`}`;
const stateFor = (done: number, total: number): CheckState => (total === 0 ? "todo" : done >= total ? "done" : done > 0 ? "partial" : "todo");

function planCheck(i: ReadinessInput): ReadinessCheck {
  const base = `/projects/${i.projectId}`;
  const p = i.plan;
  const uploaded = Boolean(p);
  const read = Boolean(p && p.hasGeometry && p.status !== "extracting" && p.status !== "failed");
  const matched = Boolean(read && p && p.spaces > 0 && p.matched >= p.spaces);
  const steps: SubCheck[] = [
    { label: "Uploaded", done: uploaded },
    { label: "Read", done: read },
    { label: "Rooms Matched", done: matched },
  ];
  const check = { key: "plan" as const, title: "Floor Plan", steps };
  if (!p) {
    return {
      ...check,
      state: "todo",
      summary: "No plan yet",
      detail: i.sitePhotos.photos > 0 ? "Upload a plan for doorways you can walk through, or start from the site photos below." : "Upload the plan, or import the listing to bring in its plan and photos.",
      actions: [
        { kind: "link", label: "Upload Floor Plan", href: `${base}/plans` },
        { kind: "link", label: "Import the Listing", href: `${base}/photos` },
      ],
    };
  }
  if (p.status === "extracting") return { ...check, state: "working", summary: "Being read", detail: "The plan is being read now. This takes about a minute.", actions: [] };
  if (!read) {
    return {
      ...check,
      state: "todo",
      summary: "Not read yet",
      detail: p.hasSource ? "The plan could not be read last time. Read it again, or draw it yourself." : "Draw the walls and rooms on the plan.",
      actions: p.hasSource ? [{ kind: "read_plan", label: "Read the Plan", planId: p.id }, { kind: "link", label: "Open the Plan", href: `${base}/plans/${p.id}` }] : [{ kind: "link", label: "Open the Plan", href: `${base}/plans/${p.id}` }],
    };
  }
  if (!matched) {
    return {
      ...check,
      state: "partial",
      summary: of(p.matched, p.spaces, "room") + " matched",
      detail: "Link each space on the plan to a project room, so it shows that room's products.",
      actions: [{ kind: "link", label: "Review Rooms", href: `${base}/plans/${p.id}` }],
    };
  }
  return { ...check, state: "done", summary: `${p.spaces} ${p.spaces === 1 ? "room" : "rooms"} matched`, detail: "Walls, doors and windows come straight from the plan.", actions: [{ kind: "link", label: "Open the Plan", href: `${base}/plans/${p.id}` }] };
}

export function readinessChecks(i: ReadinessInput): ReadinessCheck[] {
  const base = `/projects/${i.projectId}`;
  const furnitureState: CheckState = i.furniture.chosen === 0 ? "todo" : stateFor(i.furniture.placed, i.furniture.chosen);
  const styleDone = i.style.projectStyle ? i.style.rooms : i.style.styled;
  return [
    planCheck(i),
    {
      key: "sizes",
      title: "Room Sizes",
      state: stateFor(i.rooms.sized, i.rooms.total),
      summary: i.rooms.total ? of(i.rooms.sized, i.rooms.total, "room") : "No rooms yet",
      detail: "Sizes keep every piece in true proportion.",
      actions: i.rooms.sized < i.rooms.total || !i.rooms.total ? [{ kind: "link", label: i.rooms.total ? "Add Room Sizes" : "Add Rooms", href: `${base}/rooms` }] : [],
    },
    {
      key: "products",
      title: "Products Chosen",
      state: stateFor(i.products.withProducts, i.products.rooms),
      summary: i.products.rooms ? of(i.products.withProducts, i.products.rooms, "room") : "No rooms yet",
      detail: "Each room shows only its chosen products. A room with none is shown finished but empty.",
      actions: i.products.withProducts < i.products.rooms || !i.products.rooms ? [{ kind: "link", label: "Open Selections", href: `${base}/schedule` }] : [],
    },
    {
      key: "furniture",
      title: "Furniture Placed",
      state: furnitureState,
      summary: i.furniture.chosen ? `${i.furniture.placed} of ${i.furniture.chosen} placed` : "Nothing to place yet",
      detail: i.plan ? "Placed pieces stay exactly where you put them. Unplaced pieces are set out the way a designer would." : "Placing needs a floor plan. Without one, pieces are set out the way a designer would.",
      actions:
        i.plan && i.furniture.placed < i.furniture.chosen
          ? i.furniture.autoPlace
            ? [{ kind: "place_furniture", label: "Place Furniture Automatically" }, { kind: "link", label: "Review in 3D", href: `${base}/3d` }]
            : [{ kind: "link", label: "Place Furniture Automatically", href: `${base}/plans${i.plan ? `/${i.plan.id}` : ""}` }, { kind: "link", label: "Review in 3D", href: `${base}/3d` }]
          : i.furniture.placed > 0
            ? [{ kind: "link", label: "Review in 3D", href: `${base}/3d` }]
            : [],
    },
    {
      key: "style",
      title: "Style",
      state: i.style.projectStyle ? "done" : stateFor(i.style.styled, i.style.rooms),
      summary: i.style.projectStyle ? "Set for the project" : i.style.rooms ? `${of(styleDone, i.style.rooms, "room")} with a scheme` : "No style yet",
      detail: "The style sets the walls, floor, light and mood.",
      actions: i.style.projectStyle || (i.style.rooms > 0 && i.style.styled >= i.style.rooms) ? [] : [{ kind: "link", label: "Choose a Scheme", href: `${base}/schemes` }],
    },
  ];
}

// Whether the plan is in a state a tour can be made from now, or after the job reads it.
export function planUsable(i: ReadinessInput) {
  return Boolean(i.plan && (i.plan.hasGeometry || i.plan.hasSource) && (i.plan.status !== "failed" || i.plan.hasSource));
}

export type BuildMode = "plan" | "photos";

// Which way Create the Photo Tour builds: from the plan when there is one it can use, otherwise from site photos.
// Null when there is nothing to build from yet.
export function chooseMode(i: ReadinessInput, asked?: BuildMode): BuildMode | null {
  if (asked === "photos") return i.sitePhotos.rooms > 0 ? "photos" : null;
  if (planUsable(i)) return "plan";
  if (asked === "plan") return null;
  return i.sitePhotos.rooms > 0 ? "photos" : null;
}

// The steps one Create the Photo Tour run works through, in order: read the plan if it has not been read, place the
// chosen furniture if any is unplaced, then make every room still missing. A step with nothing to do is skipped,
// so the timeline still shows it as handled.
export function buildSteps(i: ReadinessInput, mode: BuildMode): TourBuild["steps"] {
  const step = (key: TourBuildStepKey, needed: boolean, note: string | null = null) => ({ key, state: needed ? ("waiting" as const) : ("skipped" as const), note });
  if (mode === "photos") {
    return [step("read_plan", false, "Made from site photos"), step("place_furniture", false, "Made from site photos"), step("make_rooms", true)];
  }
  const p = i.plan;
  const unread = Boolean(p && (p.status === "extracting" || p.status === "failed" || !p.hasGeometry));
  const unplaced = i.furniture.chosen > i.furniture.placed;
  return [
    step("read_plan", unread, unread ? null : "Already read"),
    step("place_furniture", unplaced && i.furniture.autoPlace, !unplaced ? (i.furniture.chosen ? "All placed" : "Nothing to place") : i.furniture.autoPlace ? null : "Set out the way a designer would"),
    step("make_rooms", true),
  ];
}

export const BUILD_STEP_LABEL: Record<TourBuildStepKey, string> = { read_plan: "Read the Plan", place_furniture: "Place the Furniture", make_rooms: "Make Each Room" };

// The next step a run should work on, or null when it is finished.
export function nextBuildStep(build: Pick<TourBuild, "steps">): TourBuildStepKey | null {
  if (build.steps.some((s) => s.state === "failed")) return null;
  return build.steps.find((s) => s.state === "waiting" || s.state === "running")?.key ?? null;
}

// Marks one step of a run, returning a new run. Finishing the last step finishes the run.
export function markBuildStep(build: TourBuild, key: TourBuildStepKey, state: TourBuild["steps"][number]["state"], note?: string | null, now = new Date()): TourBuild {
  const steps = build.steps.map((s) => (s.key === key ? { ...s, state, note: note === undefined ? s.note : note } : s));
  const finished = state === "failed" || steps.every((s) => s.state === "done" || s.state === "skipped");
  return { ...build, steps, finishedAt: finished ? now.toISOString() : null };
}

// Whether a run is still going. A run that has gone quiet for longer than an hour is treated as stopped.
export function buildRunning(build: TourBuild | null, now = Date.now()) {
  if (!build || build.finishedAt) return false;
  return now - new Date(build.startedAt).getTime() < 60 * 60 * 1000;
}

// The headline for the Create the Photo Tour button and the line under it.
export function buildSummary(i: ReadinessInput, mode: BuildMode | null): { ready: boolean; label: string; note: string } {
  if (!mode) return { ready: false, label: "Create the Photo Tour", note: "Upload a floor plan or import the listing photos first." };
  const missing = i.tour.rooms ? Math.max(0, (mode === "plan" ? (i.plan?.spaces ?? 0) : i.sitePhotos.rooms) - i.tour.ready - i.tour.creating) : null;
  if (i.tour.creating > 0) return { ready: false, label: "Creating the Photo Tour", note: "Rooms are being made now. This page updates by itself." };
  if (missing === 0) return { ready: true, label: "Update the Photo Tour", note: "Every room has a picture. This makes any room that is out of date again." };
  const steps = buildSteps(i, mode).filter((s) => s.state === "waiting").map((s) => BUILD_STEP_LABEL[s.key].toLowerCase());
  return { ready: true, label: "Create the Photo Tour", note: mode === "photos" ? "Makes each room from its site photos and chosen products." : `Runs in the background: ${steps.join(", then ")}.` };
}

// Works through a run's steps in order. `run` does one step's work; `mark` records where the run is up to. A step
// already handled is passed over. A step that throws is marked failed and the run stops there, so a room is never
// made from a plan that could not be read. Returns the steps that were run, in order.
export async function runTourBuild(
  steps: TourBuild["steps"],
  run: (key: TourBuildStepKey) => Promise<string | null | void>,
  mark: (key: TourBuildStepKey, state: TourBuild["steps"][number]["state"], note?: string | null) => Promise<void>,
): Promise<TourBuildStepKey[]> {
  const ran: TourBuildStepKey[] = [];
  for (const step of steps) {
    if (step.state !== "waiting" && step.state !== "running") continue;
    await mark(step.key, "running");
    ran.push(step.key);
    try {
      const note = await run(step.key);
      await mark(step.key, "done", note ?? null);
    } catch (error) {
      await mark(step.key, "failed", error instanceof Error && error.message ? error.message : "This step could not be finished.");
      break;
    }
  }
  return ran;
}
