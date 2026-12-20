import { FatalError, sleep } from "workflow";
import { queueIngest } from "@/lib/catalogue/ingest-queue";
import { announceFinishedRoundSafely } from "@/lib/scraping/round-notice-server";
import { beginRun, finishRun, noteTaskFailure, PermanentScrapeError, processTask, type ScrapePlan, type ScrapeTask } from "@/lib/scraping/run";

// A supplier import as a durable job. Each page is its own step, so the job can pause between pages,
// retry a page that fails, and carry on after a restart without starting again.

async function begin(runId: string) {
  "use step";
  return beginRun(runId);
}

async function work(runId: string, plan: ScrapePlan, task: ScrapeTask, remaining: number) {
  "use step";
  try {
    return await processTask(runId, plan, task, remaining);
  } catch (error) {
    if (error instanceof PermanentScrapeError) throw new FatalError(error.message);
    throw error;
  }
}

async function noteFailure(runId: string, task: ScrapeTask, message: string) {
  "use step";
  await noteTaskFailure(runId, task, message);
}

async function finish(runId: string, plan: ScrapePlan, outcome: { failures: number; capped: boolean; seen: number }) {
  "use step";
  await finishRun(runId, plan, outcome);
}

// Every product the import added or changed is then prepared for search and look-alikes by its own job
// (workflows/ingest.ts), so a long tail of pictures and looks never holds the import open.
async function queueIngestStep(studioId: string, supplierId: string) {
  "use step";
  await queueIngest(studioId, { supplierId });
}

// When this import was the last of its round to finish, the round's summary goes to the studio, once
// (lib/scraping/round-notice-server.ts). It never fails the import.
async function announceStep(studioId: string) {
  "use step";
  await announceFinishedRoundSafely(studioId);
}

export async function scrapeSupplierWorkflow(runId: string) {
  "use workflow";
  const plan = await begin(runId);
  if (!plan) return { started: false };

  const queue = [...plan.tasks];
  let seen = 0;
  let failures = 0;
  let capped = false;
  let steps = 0;

  while (queue.length) {
    if (seen >= plan.maxProducts || steps >= 400) {
      capped = true;
      break;
    }
    const task = queue.shift()!;
    steps++;
    try {
      const result = await work(runId, plan, task, plan.maxProducts - seen);
      seen += result.seen;
      queue.push(...result.newTasks);
    } catch (error) {
      failures++;
      await noteFailure(runId, task, error instanceof Error ? error.message : "Unknown problem");
    }
    // A short pause between pages keeps the load on the supplier's site low.
    if (queue.length) await sleep("1s");
  }

  await finish(runId, plan, { failures, capped, seen });
  await queueIngestStep(plan.studioId, plan.supplierId);
  await announceStep(plan.studioId);
  return { started: true, seen, failures, capped };
}
