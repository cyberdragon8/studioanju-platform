import "server-only";
import { after } from "next/server";
import { start } from "workflow/api";
import { HookConflictError } from "workflow/errors";
import type { PieceNeed } from "@/lib/schemes/propose";
import { knowledgeSweepWorkflow } from "@/workflows/knowledge";
import { pictureSweepWorkflow, picturesWorkflow } from "@/workflows/pictures";
import type { PictureKey } from "@/lib/pictures/indexer";
import { galleryBackfillWorkflow } from "@/workflows/gallery-backfill";
import { productKnowledgeWorkflow } from "@/workflows/product-knowledge";
import { monthlyTrendsWorkflow, trendBriefWorkflow } from "@/workflows/trends";
import { meetingNotesWorkflow, weeklySummariesWorkflow } from "@/workflows/assistants";
import { analyseImagesWorkflow, buildTourWorkflow, photoTourWorkflow, proposeSchemesWorkflow, readDocumentWorkflow, readPlanWorkflow, renderWorkflow, repickSchemeWorkflow, siteVisitWorkflow } from "@/workflows/jobs";
import { safeError } from "@/lib/log/safe-error";

// Starts a durable background job. If the job system cannot be reached, the same work is run straight
// after the response instead, so the person is never left waiting on something that did not start.
// A token keeps two copies of the same job from running at once: a second start while one runs returns "running".
async function launch<A extends unknown[]>(workflow: (...args: A) => Promise<unknown>, args: A, token?: { token: string; metadata: Record<string, string> }): Promise<"queued" | "running" | "inline"> {
  try {
    await start(workflow, args, token ? { hook: token } : undefined);
    return "queued";
  } catch (error) {
    if (token && HookConflictError.is(error)) return "running";
    console.error("Background job could not be queued, running it directly", safeError(error));
    after(() => workflow(...args).catch((inner) => console.error("Background job failed", inner)));
    return "inline";
  }
}

export const jobs = {
  readDocument: (studioId: string, documentId: string) => launch(readDocumentWorkflow, [studioId, documentId]),
  readPlan: (studioId: string, planId: string) => launch(readPlanWorkflow, [studioId, planId]),
  render: (studioId: string, renderId: string) => launch(renderWorkflow, [studioId, renderId]),
  photoTour: (studioId: string, tourId: string, only: string[] | null) => launch(photoTourWorkflow, [studioId, tourId, only]),
  // Create the Photo Tour: the steps are already saved on the tour's build.
  buildTour: (studioId: string, tourId: string) => launch(buildTourWorkflow, [studioId, tourId]),
  analyseImages: (studioId: string, projectId: string) => launch(analyseImagesWorkflow, [studioId, projectId]),
  proposeSchemes: (studioId: string, batchId: string) => launch(proposeSchemesWorkflow, [studioId, batchId]),
  processSiteVisit: (studioId: string, visitId: string) => launch(siteVisitWorkflow, [studioId, visitId]),
  processMeeting: (studioId: string, meetingId: string) => launch(meetingNotesWorkflow, [studioId, meetingId]),
  weeklySummaries: (weekStart: string) => launch(weeklySummariesWorkflow, [weekStart]),
  // The assistant's knowledge index: every studio when studioId is null (nightly), or one studio (Rebuild Search Index).
  knowledgeSweep: (studioId: string | null) => launch(knowledgeSweepWorkflow, [studioId]),
  // Project pictures: the named ones straight after they arrive, or every one of a project not yet understood.
  understandPictures: (studioId: string, keys: PictureKey[]) => (keys.length ? launch(picturesWorkflow, [studioId, null, keys]) : Promise.resolve()),
  understandProjectPictures: (studioId: string, projectId: string) => launch(picturesWorkflow, [studioId, projectId, null]),
  // Nightly for every studio when studioId is null.
  pictureSweep: (studioId: string | null) => launch(pictureSweepWorkflow, [studioId]),
  // The nightly product knowledge backfill: profiles and picture vectors, capped by products and budget.
  productKnowledge: () => launch(productKnowledgeWorkflow, []),
  repickScheme: (studioId: string, schemeId: string, needs: PieceNeed[], steer: string | null) => launch(repickSchemeWorkflow, [studioId, schemeId, needs, steer]),
  // A Trend Brief for one studio (Make This Month's Brief), and every studio collecting them (the monthly job).
  trendBrief: (studioId: string, briefId: string) => launch(trendBriefWorkflow, [studioId, briefId]),
  monthlyTrends: () => launch(monthlyTrendsWorkflow, []),
  // Get All Pictures: one supplier's full gallery lists, from its feed or its product pages (one run per supplier at a time).
  galleryBackfill: (studioId: string, supplierId: string, pageCap: number) => launch(galleryBackfillWorkflow, [studioId, supplierId, pageCap], { token: `gallery-backfill:${studioId}:${supplierId}`, metadata: { studioId } }),
};
