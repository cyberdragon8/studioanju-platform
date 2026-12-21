import "server-only";
import { after } from "next/server";
import { start } from "workflow/api";
import { HookConflictError } from "workflow/errors";
import { ingestProductsWorkflow } from "@/workflows/ingest";
import { ingestToken, type IngestScope } from "./ingest-plan";
import { safeError } from "@/lib/log/safe-error";

export type QueueResult = "queued" | "running" | "inline" | "failed";

/**
 * Starts the ingest pipeline as a durable job. A supplier already being prepared is left to the run that has it
 * (that run checks again for new products before it stops). If the job system cannot be reached, the work runs
 * straight after the response instead; outside a request it is left for the nightly safety net.
 */
export async function queueIngest(studioId: string, scope: IngestScope): Promise<QueueResult> {
  if ("productIds" in scope && !scope.productIds.length) return "failed";
  const token = ingestToken(studioId, scope);
  try {
    await start(ingestProductsWorkflow, [studioId, scope], token ? { hook: { token, metadata: { studioId } } } : undefined);
    return "queued";
  } catch (error) {
    if (HookConflictError.is(error)) return "running";
    console.error("Ingest could not be queued, running it after the response", safeError(error));
    try {
      after(() => ingestProductsWorkflow(studioId, scope).catch((inner) => console.error("Ingest failed", inner)));
      return "inline";
    } catch {
      return "failed";
    }
  }
}

/**
 * Queues the pipeline once the page has answered, so an import or a save never waits on the job system.
 * Outside a request (inside a background step) it is queued straight away.
 */
export async function ingestAfterResponse(studioId: string, scope: IngestScope): Promise<void> {
  try {
    after(() => queueIngest(studioId, scope).catch((error) => console.error("Ingest could not be queued", safeError(error))));
  } catch {
    await queueIngest(studioId, scope);
  }
}
