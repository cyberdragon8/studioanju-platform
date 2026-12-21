// The order and the stopping rules of the ingest pipeline, with no database or AI in sight, so the same loop runs
// inside the durable workflow (workflows/ingest.ts, one step per batch) and straight in a process
// (ingestProducts in lib/catalogue/ingest.ts), and can be tested on its own. Keep this file free of imports:
// workflow code runs in a sandbox that only allows plain, deterministic code.

/**
 * The products a run covers: a few by id (a product added or edited by hand), every product of one supplier
 * (after an import), or the whole studio.
 */
export type IngestScope = { productIds: string[] } | { supplierId: string } | { studio: true };

/**
 * The stages, in the order they run. Pictures come before looks, because a look is read from the stored picture.
 * Variants makes the small WebP copies of stored pictures that pages show (lib/catalogue/picture-store.ts). New
 * pictures get them as they are copied; this stage catches pictures stored before, and any that failed. Gallery
 * copies a product's extra pictures (lib/catalogue/gallery-copy.ts), after its main picture.
 */
export const INGEST_STAGES = ["rollups", "pictures", "gallery", "variants", "embeddings", "looks"] as const;
export type IngestStage = (typeof INGEST_STAGES)[number];

/**
 * The stages a product counts as "still being prepared" for. Small picture copies are left out: a product without
 * them is already searchable and shows its original picture, so it should not show as waiting.
 */
export const SHOWN_STAGES: readonly IngestStage[] = INGEST_STAGES.filter((s) => s !== "variants" && s !== "gallery");

/** How many products each batch of a stage takes. Each batch is one durable step with its own retries. */
export const BATCH_SIZE: Record<IngestStage, number> = { rollups: 500, pictures: 40, gallery: 10, variants: 30, embeddings: 100, looks: 40 };

/**
 * Stages that carry on from the last product id of the batch before, so a product the AI could not handle is not
 * tried (and paid for) again in the same pass. Pictures and variants do not need it: every picture tried is stamped as checked.
 */
const CURSOR_STAGES: ReadonlySet<IngestStage> = new Set(["rollups", "embeddings", "looks"]);

/** Stages whose failed batch is skipped at once rather than retried. */
const NO_RETRY_STAGES: ReadonlySet<IngestStage> = new Set(["variants", "gallery"]);

/** A run never does more than this many batches, whatever is waiting, so a mistake can never run up AI costs. */
export const MAX_BATCHES = 400;

/** How many passes a run makes, for products that arrived while it was working. */
export const MAX_ROUNDS = 3;

export type PendingCounts = Record<IngestStage, number> & { products: number };
/** `failed` marks a batch that gave up: its stage ends for this pass and the next stage runs. */
export type BatchResult = { tried: number; done: number; last: string | null; failed?: boolean };

/** What a batch that gave up returns instead of throwing, so one stage can never stop the stages after it. */
export const FAILED_BATCH: BatchResult = { tried: 0, done: 0, last: null, failed: true };

/**
 * Runs one batch so a failure stays inside its stage. A stage in `noRetry` (or any stage on its last attempt) logs
 * the error and returns FAILED_BATCH; otherwise the error is thrown so the durable step tries again. Small picture
 * copies are never retried: they are an extra, and the next run or the nightly safety net picks them up.
 */
export async function settleBatch(stage: IngestStage, run: () => Promise<BatchResult>, opts: { lastAttempt: boolean; log?: (message: string, detail: object) => void }): Promise<BatchResult> {
  try {
    return await run();
  } catch (error) {
    if (!opts.lastAttempt && !NO_RETRY_STAGES.has(stage)) throw error;
    (opts.log ?? console.error)(`Ingest ${stage} batch failed; moving on to the next stage`, { error: error instanceof Error ? error.message : String(error) });
    return FAILED_BATCH;
  }
}
export type IngestTotals = Record<IngestStage, number> & { batches: number; rounds: number };

/**
 * Which stages a pass needs, in order. On the first pass, products named by id always have their stored figures
 * worked out again, because an edit changes them without clearing them. Everything else runs only where something
 * is missing.
 */
export function stagesToRun(pending: PendingCounts, scope: IngestScope, firstPass = true): IngestStage[] {
  return INGEST_STAGES.filter((stage) => (stage === "rollups" && firstPass && "productIds" in scope ? scope.productIds.length > 0 || pending.rollups > 0 : pending[stage] > 0));
}

/** The job token for a run, so the same supplier is never processed by two runs at once. Null where repeats are harmless. */
export function ingestToken(studioId: string, scope: IngestScope): string | null {
  if ("supplierId" in scope) return `ingest:${studioId}:supplier:${scope.supplierId}`;
  if ("studio" in scope) return `ingest:${studioId}:studio`;
  return null;
}

export type IngestDeps = {
  pending: () => Promise<PendingCounts>;
  batch: (stage: IngestStage, after: string | null) => Promise<BatchResult>;
  finish: (totals: IngestTotals) => Promise<void>;
};

/**
 * Runs the stages in order, one batch at a time, until nothing is left, a pass makes no progress, or the batch
 * limit is reached. A batch that still fails after its retries ends that stage for this pass, and the stages after
 * it still run; the next run or the nightly safety net picks the products up again. Always finishes with deps.finish, which drops cached lists.
 */
export async function driveIngest(scope: IngestScope, deps: IngestDeps): Promise<IngestTotals> {
  const totals: IngestTotals = { rollups: 0, pictures: 0, gallery: 0, variants: 0, embeddings: 0, looks: 0, batches: 0, rounds: 0 };
  for (let round = 0; round < MAX_ROUNDS && totals.batches < MAX_BATCHES; round++) {
    const stages = stagesToRun(await deps.pending(), scope, round === 0);
    if (!stages.length) break;
    totals.rounds++;
    let progressed = false;
    for (const stage of stages) {
      let after: string | null = null;
      while (totals.batches < MAX_BATCHES) {
        totals.batches++;
        let result: BatchResult;
        try {
          result = await deps.batch(stage, after);
        } catch {
          break;
        }
        totals[stage] += result.done;
        if (result.done > 0) progressed = true;
        if (result.failed) break;
        if (result.tried < BATCH_SIZE[stage] || result.last === null) break;
        if (CURSOR_STAGES.has(stage)) after = result.last;
      }
    }
    if (!progressed) break;
  }
  await deps.finish(totals);
  return totals;
}

const count = (n: number) => n.toLocaleString("en-AU");
const productsWord = (n: number) => (n === 1 ? "1 product" : `${count(n)} products`);

/** The line a supplier shows while its products are being prepared. */
export const preparingText = (n: number) => `Preparing ${productsWord(n)} for search and look-alikes`;

/** The line beside Finish Processing. */
export const stillPreparingText = (n: number) => `${productsWord(n)} still being prepared for search`;
