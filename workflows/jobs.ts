import { getStepMetadata, sleep } from "workflow";
import { buildScheme, planBatch, type PieceNeed } from "@/lib/schemes/propose";
import { renderScheme } from "@/lib/schemes/render";
import { analyseItem } from "@/lib/inspiration/analysis";
import { runExtraction } from "@/lib/documents/extraction";
import { listPendingItems } from "@/lib/inspiration/analysis";
import { runPlanExtraction } from "@/lib/plans/queries";
import { checkFinishedRender } from "@/lib/renders/checks";
import { generateRender } from "@/lib/renders/generate";
import { loadBuild, markBuild, placeFurnitureForBuild, queueRoomsForBuild, readPlanForBuild, roomsOutcome } from "@/lib/tour/build";
import { generatePanorama, pendingTourRooms } from "@/lib/tour/generate";
import { runTourBuild, type BuildMode } from "@/lib/tour/readiness";
import type { TourBuild, TourBuildStepKey } from "@/lib/db/schema";
import { draftVisit, listUntranscribed, transcribeItem } from "@/lib/site-visits/process";
import { understandPictures, type PictureKey } from "@/lib/pictures/indexer";
import { safeError } from "@/lib/log/safe-error";

// Background jobs as durable workflows. Each one survives a restart and is tracked, unlike work that
// is simply left running after a page responds. Each step does one piece of work and records its own outcome.

async function readDocumentStep(studioId: string, documentId: string) {
  "use step";
  await runExtraction(studioId, documentId);
}
export async function readDocumentWorkflow(studioId: string, documentId: string) {
  "use workflow";
  await readDocumentStep(studioId, documentId);
}

// Understands finished project pictures, so they can be searched and shopped. A picture that fails is recorded on its
// own row and tried again by the nightly sweep, so this never fails the job it follows.
async function understandPicturesStep(studioId: string, keys: PictureKey[]) {
  "use step";
  try {
    await understandPictures(studioId, keys);
  } catch (error) {
    console.error("Understanding pictures failed", safeError(error));
  }
}

async function readPlanStep(studioId: string, planId: string) {
  "use step";
  await runPlanExtraction(studioId, planId);
}
export async function readPlanWorkflow(studioId: string, planId: string) {
  "use workflow";
  await readPlanStep(studioId, planId);
  await understandPicturesStep(studioId, [{ source: "floor_plan", id: planId }]);
}

async function renderStep(studioId: string, renderId: string) {
  "use step";
  await generateRender(studioId, renderId);
}
// Whether this is the step's last try. Outside the job system there are no retries, so the first is also the last.
function lastAttempt() {
  try {
    const { attempt, maxAttempts } = getStepMetadata();
    return attempt >= maxAttempts;
  } catch {
    return true;
  }
}

async function checkRenderStep(studioId: string, renderId: string) {
  "use step";
  await checkFinishedRender(studioId, renderId, lastAttempt());
}
// A failed check is usually the AI service being busy, so it is tried twice more before it is recorded as failed.
checkRenderStep.maxRetries = 2;

// Makes the render, then checks it against the products it should show.
export async function renderWorkflow(studioId: string, renderId: string) {
  "use workflow";
  await renderStep(studioId, renderId);
  await checkRenderStep(studioId, renderId);
  await understandPicturesStep(studioId, [{ source: "render", id: renderId }]);
}

async function pendingTourRoomsStep(studioId: string, tourId: string, only: string[] | null) {
  "use step";
  const pending = await pendingTourRooms(studioId, tourId);
  return only ? pending.filter((id) => only.includes(id)) : pending;
}
async function panoramaStep(studioId: string, tourRoomId: string) {
  "use step";
  await generatePanorama(studioId, tourRoomId, lastAttempt());
}
// Each room's picture takes about a minute. A failure is usually the image service being busy, so it is tried twice more.
panoramaStep.maxRetries = 2;
// Makes the 360 degree picture of each waiting room of a photo tour, one room per step, three at a time.
export async function photoTourWorkflow(studioId: string, tourId: string, only: string[] | null) {
  "use workflow";
  const ids = await pendingTourRoomsStep(studioId, tourId, only);
  for (let i = 0; i < ids.length; i += 3) await Promise.all(ids.slice(i, i + 3).map((id) => panoramaStep(studioId, id)));
  if (ids.length) await understandPicturesStep(studioId, ids.map((id) => ({ source: "tour_room" as const, id })));
  return { rooms: ids.length };
}

async function loadBuildStep(studioId: string, tourId: string) {
  "use step";
  return loadBuild(studioId, tourId);
}
async function markBuildStepState(studioId: string, tourId: string, key: TourBuildStepKey, state: TourBuild["steps"][number]["state"], note?: string | null) {
  "use step";
  await markBuild(studioId, tourId, key, state, note);
}
async function readPlanForBuildStep(studioId: string, tourId: string) {
  "use step";
  return readPlanForBuild(studioId, tourId);
}
async function placeFurnitureForBuildStep(studioId: string, tourId: string) {
  "use step";
  return placeFurnitureForBuild(studioId, tourId);
}
async function queueRoomsStep(studioId: string, tourId: string, mode: BuildMode) {
  "use step";
  return queueRoomsForBuild(studioId, tourId, mode);
}
async function roomsOutcomeStep(studioId: string, ids: string[]) {
  "use step";
  return roomsOutcome(studioId, ids);
}
// Create the Photo Tour: reads the plan if it has not been read, places the furniture if any is unplaced, then makes
// every room still missing, three at a time. Each step is marked on the tour as it goes, for the page's timeline.
export async function buildTourWorkflow(studioId: string, tourId: string) {
  "use workflow";
  const build = await loadBuildStep(studioId, tourId);
  if (!build) return { rooms: 0 };
  let ids: string[] = [];
  await runTourBuild(
    build.steps,
    async (key) => {
      if (key === "read_plan") {
        // A plan already being read by its own job is waited for, for up to five minutes.
        for (let i = 0; i < 20; i++) {
          const outcome = await readPlanForBuildStep(studioId, tourId);
          if (outcome.state === "failed") throw new Error(outcome.note ?? "The plan could not be read.");
          if (outcome.state === "done") return outcome.note;
          await sleep("15s");
        }
        throw new Error("The plan is taking too long to read. Try again in a moment.");
      }
      if (key === "place_furniture") return (await placeFurnitureForBuildStep(studioId, tourId)).note;
      ids = await queueRoomsStep(studioId, tourId, build.mode);
      for (let i = 0; i < ids.length; i += 3) await Promise.all(ids.slice(i, i + 3).map((id) => panoramaStep(studioId, id)));
      const outcome = await roomsOutcomeStep(studioId, ids);
      if (outcome.state === "failed") throw new Error(outcome.note ?? "The rooms could not be made.");
      return outcome.note;
    },
    (key, state, note) => markBuildStepState(studioId, tourId, key, state, note),
  );
  if (ids.length) await understandPicturesStep(studioId, ids.map((id) => ({ source: "tour_room" as const, id })));
  return { rooms: ids.length };
}

async function pendingImagesStep(studioId: string, projectId: string) {
  "use step";
  return listPendingItems(studioId, projectId, 60);
}
async function analyseImageStep(studioId: string, itemId: string) {
  "use step";
  await analyseItem(studioId, itemId);
}
// One step per image, a few at a time, so a large Pinterest board finishes even if it takes several minutes.
export async function analyseImagesWorkflow(studioId: string, projectId: string) {
  "use workflow";
  const ids = await pendingImagesStep(studioId, projectId);
  for (let i = 0; i < ids.length; i += 4) await Promise.all(ids.slice(i, i + 4).map((id) => analyseImageStep(studioId, id)));
  if (ids.length) await understandPicturesStep(studioId, ids.map((id) => ({ source: "inspiration" as const, id })));
  return { analysed: ids.length };
}

async function planSchemesStep(studioId: string, batchId: string) {
  "use step";
  return planBatch(studioId, batchId);
}
async function buildSchemeStep(studioId: string, schemeId: string, needs: PieceNeed[], steer: string | null) {
  "use step";
  await buildScheme(studioId, schemeId, needs, steer);
}
async function renderSchemeStep(studioId: string, schemeId: string) {
  "use step";
  return renderScheme(studioId, schemeId);
}
// Renders a scheme, then checks the render against the scheme's products.
async function renderAndCheckScheme(studioId: string, schemeId: string) {
  const renderId = await renderSchemeStep(studioId, schemeId);
  if (renderId) {
    await checkRenderStep(studioId, renderId);
    await understandPicturesStep(studioId, [{ source: "render", id: renderId }]);
  }
}
// Proposes a batch of room schemes: plans the room and its directions once, then builds and renders each scheme.
export async function proposeSchemesWorkflow(studioId: string, batchId: string) {
  "use workflow";
  const { schemeIds, needs } = await planSchemesStep(studioId, batchId);
  await Promise.all(schemeIds.map((id) => buildSchemeStep(studioId, id, needs, null)));
  await Promise.all(schemeIds.map((id) => renderAndCheckScheme(studioId, id)));
  return { schemes: schemeIds.length };
}

// Re-picks the unlocked pieces of one scheme, with the designer's request, then renders it again.
export async function repickSchemeWorkflow(studioId: string, schemeId: string, needs: PieceNeed[], steer: string | null) {
  "use workflow";
  await buildSchemeStep(studioId, schemeId, needs, steer);
  await renderAndCheckScheme(studioId, schemeId);
}

async function untranscribedStep(studioId: string, visitId: string) {
  "use step";
  return listUntranscribed(studioId, visitId);
}
async function transcribeStep(studioId: string, itemId: string) {
  "use step";
  await transcribeItem(studioId, itemId);
}
async function draftVisitStep(studioId: string, visitId: string) {
  "use step";
  await draftVisit(studioId, visitId);
}
// After a site visit: transcribe each voice note, a few at a time, then draft the brief and rooms for review.
export async function siteVisitWorkflow(studioId: string, visitId: string) {
  "use workflow";
  const ids = await untranscribedStep(studioId, visitId);
  for (let i = 0; i < ids.length; i += 4) await Promise.all(ids.slice(i, i + 4).map((id) => transcribeStep(studioId, id)));
  await draftVisitStep(studioId, visitId);
  return { transcribed: ids.length };
}
