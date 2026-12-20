import { planSweep, SWEEP_BUDGET_USD, sweepBatches, understandPictures, understandProject, type PictureKey } from "@/lib/pictures/indexer";

// Understanding project pictures as durable background jobs. Straight after pictures arrive, and nightly as a safety
// net that is batched, capped at a number of pictures and a dollar limit per run, and retried.

async function understandStep(studioId: string, keys: PictureKey[]) {
  "use step";
  return understandPictures(studioId, keys);
}
// A failure here is the job system or the database. Each picture's own failures are recorded on it and retried nightly.
understandStep.maxRetries = 2;

async function understandProjectStep(studioId: string, projectId: string) {
  "use step";
  return understandProject(studioId, projectId);
}
understandProjectStep.maxRetries = 2;

/** The named pictures, or every picture of a project not yet understood when `keys` is null. */
export async function picturesWorkflow(studioId: string, projectId: string | null, keys: PictureKey[] | null) {
  "use workflow";
  if (keys) {
    let done = 0;
    for (let i = 0; i < keys.length; i += 8) done += (await understandStep(studioId, keys.slice(i, i + 8))).done;
    return { done };
  }
  return projectId ? understandProjectStep(studioId, projectId) : { done: 0 };
}

async function planSweepStep(studioId: string | null) {
  "use step";
  const { removed, keys } = await planSweep(studioId);
  return { removed, batches: sweepBatches(keys), budgetUsd: SWEEP_BUDGET_USD };
}

/** Nightly, every studio: anything not yet understood, up to the run's limits. */
export async function pictureSweepWorkflow(studioId: string | null) {
  "use workflow";
  const { removed, batches, budgetUsd } = await planSweepStep(studioId);
  let done = 0;
  let spent = 0;
  for (const batch of batches) {
    if (spent >= budgetUsd) break;
    const result = await understandStep(batch.studioId, batch.keys);
    done += result.done;
    spent += result.costUsd;
  }
  return { removed, done, spentUsd: Math.round(spent * 100) / 100, stoppedAtLimit: spent >= budgetUsd };
}
