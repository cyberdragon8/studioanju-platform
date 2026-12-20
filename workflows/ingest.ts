import { getStepMetadata } from "workflow";
import { driveIngest, settleBatch, type IngestScope, type IngestStage, type IngestTotals } from "@/lib/catalogue/ingest-driver";
import { countPending, finishIngest, runIngestBatch } from "@/lib/catalogue/ingest";

// The ingest pipeline as a durable job: stored search figures, stored pictures, style matching vectors and the
// look read from each photo, one batch per step, so a range of thousands survives restarts and a batch that
// fails (the AI being busy, a supplier's site slow) is retried on its own. See lib/catalogue/ingest.ts.

async function pendingStep(studioId: string, scope: IngestScope) {
  "use step";
  return countPending(studioId, scope);
}

async function batchStep(studioId: string, scope: IngestScope, stage: IngestStage, after: string | null) {
  "use step";
  // On the last try, or straight away for small picture copies, a failure is logged and the batch skipped instead of
  // failing the step, so the stages after it (vectors and looks) always run.
  const { attempt, maxAttempts } = getStepMetadata();
  return settleBatch(stage, () => runIngestBatch(studioId, scope, stage, after), { lastAttempt: attempt >= maxAttempts });
}
// A failed batch is usually the AI or a supplier's site being busy. Two more tries, then the run moves on to the
// next stage and the nightly safety net picks the products up again.
batchStep.maxRetries = 2;

async function finishStep(studioId: string, scope: IngestScope, totals: IngestTotals) {
  "use step";
  await finishIngest(studioId, scope, totals);
}

export async function ingestProductsWorkflow(studioId: string, scope: IngestScope) {
  "use workflow";
  return driveIngest(scope, {
    pending: () => pendingStep(studioId, scope),
    batch: (stage, after) => batchStep(studioId, scope, stage, after),
    finish: (totals) => finishStep(studioId, scope, totals),
  });
}
