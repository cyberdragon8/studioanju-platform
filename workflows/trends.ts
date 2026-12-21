import { collectForBrief, draftBrief, startBrief, studiosCollecting } from "@/lib/trends/brief";
import { safeError } from "@/lib/log/safe-error";

// Trend Briefs as durable workflows: one studio's brief when an admin chooses Make This Month's Brief Now, and every
// studio that has Collect Monthly Trend Briefs switched on, at 6am Brisbane time on the first of each month. Each step
// catches its own failures and records them on the brief, so a failure is never retried into a second AI bill.

async function collectStep(studioId: string, briefId: string) {
  "use step";
  await collectForBrief(studioId, briefId);
}

async function draftStep(studioId: string, briefId: string) {
  "use step";
  await draftBrief(studioId, briefId);
}

export async function trendBriefWorkflow(studioId: string, briefId: string) {
  "use workflow";
  await collectStep(studioId, briefId);
  await draftStep(studioId, briefId);
}

async function collectingStep() {
  "use step";
  return studiosCollecting();
}

async function startStep(studioId: string) {
  "use step";
  try {
    return await startBrief(studioId, null);
  } catch (error) {
    console.error("Starting a monthly trend brief failed", studioId, safeError(error));
    return null;
  }
}

export async function monthlyTrendsWorkflow() {
  "use workflow";
  const studios = await collectingStep();
  let made = 0;
  for (const studioId of studios) {
    const briefId = await startStep(studioId);
    if (!briefId) continue;
    await collectStep(studioId, briefId);
    await draftStep(studioId, briefId);
    made += 1;
  }
  return { studios: studios.length, made };
}
