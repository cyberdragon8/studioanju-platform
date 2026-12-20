import "server-only";
import { after } from "next/server";
import { start } from "workflow/api";
import type { PieceNeed } from "@/lib/schemes/propose";
import { knowledgeSweepWorkflow } from "@/workflows/knowledge";
import { meetingNotesWorkflow, weeklySummariesWorkflow } from "@/workflows/assistants";
import { analyseImagesWorkflow, photoTourWorkflow, proposeSchemesWorkflow, readDocumentWorkflow, readPlanWorkflow, renderWorkflow, repickSchemeWorkflow, siteVisitWorkflow } from "@/workflows/jobs";

// Starts a durable background job. If the job system cannot be reached, the same work is run straight
// after the response instead, so the person is never left waiting on something that did not start.
async function launch<A extends unknown[]>(workflow: (...args: A) => Promise<unknown>, args: A) {
  try {
    await start(workflow, args);
  } catch (error) {
    console.error("Background job could not be queued, running it directly", error);
    after(() => workflow(...args).catch((inner) => console.error("Background job failed", inner)));
  }
}

export const jobs = {
  readDocument: (studioId: string, documentId: string) => launch(readDocumentWorkflow, [studioId, documentId]),
  readPlan: (studioId: string, planId: string) => launch(readPlanWorkflow, [studioId, planId]),
  render: (studioId: string, renderId: string) => launch(renderWorkflow, [studioId, renderId]),
  photoTour: (studioId: string, tourId: string, only: string[] | null) => launch(photoTourWorkflow, [studioId, tourId, only]),
  analyseImages: (studioId: string, projectId: string) => launch(analyseImagesWorkflow, [studioId, projectId]),
  proposeSchemes: (studioId: string, batchId: string) => launch(proposeSchemesWorkflow, [studioId, batchId]),
  processSiteVisit: (studioId: string, visitId: string) => launch(siteVisitWorkflow, [studioId, visitId]),
  processMeeting: (studioId: string, meetingId: string) => launch(meetingNotesWorkflow, [studioId, meetingId]),
  weeklySummaries: (weekStart: string) => launch(weeklySummariesWorkflow, [weekStart]),
  // The assistant's knowledge index: every studio when studioId is null (nightly), or one studio (Rebuild Search Index).
  knowledgeSweep: (studioId: string | null) => launch(knowledgeSweepWorkflow, [studioId]),
  repickScheme: (studioId: string, schemeId: string, needs: PieceNeed[], steer: string | null) => launch(repickSchemeWorkflow, [studioId, schemeId, needs, steer]),
};
