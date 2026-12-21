import "server-only";
import { and, eq, inArray, lt, or, isNull, ne, sql } from "drizzle-orm";
import { start } from "workflow/api";
import { db } from "@/lib/db";
import { audit } from "@/lib/db/audit";
import { scrapeRuns } from "@/lib/db/schema";
import { scrapeSupplierWorkflow } from "@/workflows/scrape-supplier";
import { WAITING_NOTE } from "./schedule";
import { RESTART_NOTE, STALL_MINUTES, STALLED_ERROR, stallAction } from "./stalls";
import { safeError } from "@/lib/log/safe-error";

// The watchdog for supplier imports that stopped moving, run by the five minute cron (app/api/cron/scrape-due).
// A run that was given its place, or is running, with no new log line for 20 minutes is started again once, with
// "Restarted after stalling" in its log. If it stalls again it is closed as failed, so it frees its place, stops
// blocking its supplier, and shows as Failed with Retry in See Details. Each change is made only if the run is still
// exactly as it was read, so two crons at once act once. Every change is in the audit log.

export async function handleStalledRuns(now = new Date()): Promise<{ restarted: number; failed: number }> {
  const quiet = new Date(now.getTime() - STALL_MINUTES * 60 * 1000);
  const candidates = await db
    .select({ id: scrapeRuns.id, studioId: scrapeRuns.studioId, supplierId: scrapeRuns.supplierId, status: scrapeRuns.status, error: scrapeRuns.error, startedAt: scrapeRuns.startedAt, log: scrapeRuns.log, pagesFetched: scrapeRuns.pagesFetched })
    .from(scrapeRuns)
    .where(and(inArray(scrapeRuns.status, ["queued", "running"]), or(isNull(scrapeRuns.error), ne(scrapeRuns.error, WAITING_NOTE)), lt(scrapeRuns.startedAt, quiet)))
    .limit(100);

  let restarted = 0;
  let failed = 0;
  for (const run of candidates) {
    const action = stallAction(run, now);
    if (!action) continue;
    // Only if nothing has moved since it was read.
    const unchanged = and(eq(scrapeRuns.id, run.id), eq(scrapeRuns.status, run.status), sql`jsonb_array_length(${scrapeRuns.log}) = ${run.log.length}`, eq(scrapeRuns.pagesFetched, run.pagesFetched));
    const entry = JSON.stringify([{ at: now.toISOString(), message: action === "restart" ? RESTART_NOTE : STALLED_ERROR }]);
    if (action === "fail") {
      const closed = await db
        .update(scrapeRuns)
        .set({ status: "failed", error: STALLED_ERROR, finishedAt: now, log: sql`${scrapeRuns.log} || ${entry}::jsonb` })
        .where(unchanged)
        .returning({ id: scrapeRuns.id });
      if (!closed.length) continue;
      failed++;
      await audit({ studioId: run.studioId, userId: null, action: "suppliers.run_stalled", targetType: "scrape_run", targetId: run.id, meta: { supplierId: run.supplierId, status: run.status } });
      continue;
    }
    // Back to queued with its place kept, so the import's first step takes it up again.
    const claimed = await db
      .update(scrapeRuns)
      .set({ status: "queued", error: null, log: sql`${scrapeRuns.log} || ${entry}::jsonb` })
      .where(unchanged)
      .returning({ id: scrapeRuns.id });
    if (!claimed.length) continue;
    try {
      await start(scrapeSupplierWorkflow, [run.id]);
      restarted++;
      await audit({ studioId: run.studioId, userId: null, action: "suppliers.run_restarted", targetType: "scrape_run", targetId: run.id, meta: { supplierId: run.supplierId, status: run.status } });
    } catch (error) {
      console.error("Restarting a stalled supplier import failed", run.supplierId, safeError(error));
      await db.update(scrapeRuns).set({ status: "failed", error: STALLED_ERROR, finishedAt: new Date() }).where(eq(scrapeRuns.id, run.id));
      failed++;
      await audit({ studioId: run.studioId, userId: null, action: "suppliers.run_stalled", targetType: "scrape_run", targetId: run.id, meta: { supplierId: run.supplierId, restartFailed: true } });
    }
  }
  return { restarted, failed };
}
