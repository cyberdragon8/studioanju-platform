import { backfillBatch } from "@/lib/catalogue/knowledge-backfill";
import { mayContinue, nextBatchSize, nightlyLimits, type BackfillProgress, type NightlyLimits } from "@/lib/catalogue/knowledge-plan";

// The nightly product knowledge backfill as a durable job: one batch of profiles and picture vectors per step, products
// on a project first, then the newest, then the rest, until the night's product cap or budget is reached or nothing is
// left. See lib/catalogue/knowledge-backfill.ts. A batch that fails is retried twice, then the run ends; the next
// night carries on.

async function limitsStep(): Promise<NightlyLimits> {
  "use step";
  return nightlyLimits(process.env);
}

async function batchStep(size: number) {
  "use step";
  const { tried, done, costUsd } = await backfillBatch(size);
  return { tried, done, costUsd };
}
batchStep.maxRetries = 2;

export async function productKnowledgeWorkflow() {
  "use workflow";
  const limits = await limitsStep();
  const progress: BackfillProgress = { tried: 0, done: 0, spentUsd: 0, batches: 0 };
  while (mayContinue(progress, limits)) {
    const size = nextBatchSize(progress, limits);
    let result: { tried: number; done: number; costUsd: number };
    try {
      result = await batchStep(size);
    } catch {
      break;
    }
    progress.batches++;
    progress.tried += result.tried;
    progress.done += result.done;
    progress.spentUsd += result.costUsd;
    // Fewer than asked for means nothing more is waiting. None done means the model is failing tonight.
    if (result.tried < size || result.done === 0) break;
  }
  return { ...progress, spentUsd: Math.round(progress.spentUsd * 100) / 100, limits };
}
