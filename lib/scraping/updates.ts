import "server-only";
import { and, asc, desc, eq, gt, inArray, isNull, lt, ne, or, sql } from "drizzle-orm";
import { start } from "workflow/api";
import { db } from "@/lib/db";
import { scrapeConfigs, scrapeRuns, suppliers } from "@/lib/db/schema";
import { scrapeSupplierWorkflow } from "@/workflows/scrape-supplier";
import { bannerState, bannerText, latestRound, type BannerState, type RoundRun, type RoundSummary } from "./rounds";
import { chooseRunsToStart, MAX_CONCURRENT_RUNS, STALE_RUN_HOURS, WAITING_EXPIRES_HOURS, WAITING_NOTE } from "./schedule";

// Queueing supplier imports so no more than three run at once, whatever started them: the Sunday night schedule
// (app/api/cron/scrape-due), Update All Suppliers and Retry (workflows/update-suppliers.ts). A queued run waits
// with WAITING_NOTE until a place is free, then is started as its own durable import, which queues the ingest
// pipeline for its new and changed products when it finishes. No new columns: see lib/scraping/rounds.ts.

const hoursAgo = (hours: number) => new Date(Date.now() - hours * 60 * 60 * 1000);

const isWaiting = and(eq(scrapeRuns.status, "queued"), eq(scrapeRuns.error, WAITING_NOTE));
const notWaiting = or(isNull(scrapeRuns.error), ne(scrapeRuns.error, WAITING_NOTE));

/** Runs that hold one of the places: running, or given a place and about to begin. Old ones are taken to have died. */
const holdsPlace = () => and(gt(scrapeRuns.startedAt, hoursAgo(STALE_RUN_HOURS)), or(eq(scrapeRuns.status, "running"), and(eq(scrapeRuns.status, "queued"), notWaiting)));

/** Suppliers with a run going or waiting. None of them is given another run. */
async function busySuppliers(): Promise<Set<string>> {
  const rows = await db
    .select({ supplierId: scrapeRuns.supplierId })
    .from(scrapeRuns)
    .where(or(holdsPlace(), and(isWaiting, gt(scrapeRuns.startedAt, hoursAgo(WAITING_EXPIRES_HOURS)))));
  return new Set(rows.map((r) => r.supplierId));
}

/**
 * Queues a run for each supplier that has nothing going or waiting already, with the trigger that names its
 * round. Returns how many were queued. The runs start as places come free (dispatchWaiting).
 */
export async function queueRuns(studioId: string, supplierIds: string[], trigger: string, options: { full?: boolean } = {}): Promise<number> {
  if (!supplierIds.length) return 0;
  const busy = await busySuppliers();
  const fresh = [...new Set(supplierIds)].filter((id) => !busy.has(id));
  if (!fresh.length) return 0;
  const inserted = await db
    .insert(scrapeRuns)
    .values(fresh.map((supplierId) => ({ studioId, supplierId, trigger, error: WAITING_NOTE, fullRefresh: options.full ?? false })))
    .returning({ id: scrapeRuns.id });
  return inserted.length;
}

/** Active suppliers of the studio that have somewhere to import from. */
export async function importableSuppliers(studioId: string, only?: string[]): Promise<string[]> {
  const rows = await db
    .select({ id: suppliers.id, startUrls: scrapeConfigs.startUrls })
    .from(scrapeConfigs)
    .innerJoin(suppliers, eq(scrapeConfigs.supplierId, suppliers.id))
    .where(and(eq(scrapeConfigs.studioId, studioId), eq(suppliers.active, true), only ? inArray(suppliers.id, only.length ? only : ["00000000-0000-0000-0000-000000000000"]) : undefined));
  return rows.filter((r) => r.startUrls.length > 0).map((r) => r.id);
}

/** When each supplier last finished a full read, for the first Sunday rule (wantsFullRead). */
export async function lastFullReads(supplierIds: string[]): Promise<Map<string, Date>> {
  if (!supplierIds.length) return new Map();
  const rows = await db
    .select({ supplierId: scrapeRuns.supplierId, at: sql<string | null>`max(${scrapeRuns.startedAt})` })
    .from(scrapeRuns)
    .where(and(inArray(scrapeRuns.supplierId, supplierIds), eq(scrapeRuns.fullRefresh, true), inArray(scrapeRuns.status, ["succeeded", "partial"])))
    .groupBy(scrapeRuns.supplierId);
  return new Map(rows.filter((r) => r.at).map((r) => [r.supplierId, new Date(r.at!)]));
}

/** Closes runs that waited a whole day without a place, so they never block their supplier for good. */
export async function expireWaiting(): Promise<number> {
  const closed = await db
    .update(scrapeRuns)
    .set({ status: "failed", error: "It did not get a turn to start. It will run again at its next time.", finishedAt: new Date() })
    .where(and(isWaiting, lt(scrapeRuns.startedAt, hoursAgo(WAITING_EXPIRES_HOURS))))
    .returning({ id: scrapeRuns.id });
  return closed.length;
}

/**
 * Starts waiting runs, oldest first, while fewer than three hold a place. Shared by every studio. Each start
 * claims its place in one statement that checks the count again, so two callers at once cannot go over by
 * more than the odd run. Returns how many were started.
 */
export async function dispatchWaiting(): Promise<number> {
  const [holding, waiting] = await Promise.all([
    db.select({ supplierId: scrapeRuns.supplierId }).from(scrapeRuns).where(holdsPlace()),
    db
      .select({ id: scrapeRuns.id, supplierId: scrapeRuns.supplierId })
      .from(scrapeRuns)
      .where(and(isWaiting, gt(scrapeRuns.startedAt, hoursAgo(WAITING_EXPIRES_HOURS))))
      .orderBy(asc(scrapeRuns.startedAt))
      .limit(100),
  ]);
  const chosen = chooseRunsToStart(waiting, holding.map((h) => h.supplierId), holding.length);
  let started = 0;
  for (const run of chosen) {
    const claimed = await db
      .update(scrapeRuns)
      .set({ error: null, startedAt: new Date() })
      .where(
        and(
          eq(scrapeRuns.id, run.id),
          isWaiting,
          sql`(select count(*) from ${scrapeRuns} where ${scrapeRuns.startedAt} > ${hoursAgo(STALE_RUN_HOURS).toISOString()}::timestamptz and (${scrapeRuns.status} = 'running' or (${scrapeRuns.status} = 'queued' and ${scrapeRuns.error} is distinct from ${WAITING_NOTE}))) < ${MAX_CONCURRENT_RUNS}`,
        ),
      )
      .returning({ id: scrapeRuns.id });
    if (!claimed.length) continue;
    try {
      await start(scrapeSupplierWorkflow, [run.id]);
      started++;
    } catch (error) {
      console.error("Supplier import could not start", run.supplierId, error);
      await db.update(scrapeRuns).set({ status: "failed", error: "The import could not be started. Try again.", finishedAt: new Date() }).where(eq(scrapeRuns.id, run.id));
    }
  }
  return started;
}

/** How many of a round's runs, by their trigger, are still waiting for a place. */
export async function countWaiting(trigger: string): Promise<number> {
  const rows = await db
    .select({ id: scrapeRuns.id })
    .from(scrapeRuns)
    .where(and(eq(scrapeRuns.trigger, trigger), isWaiting, gt(scrapeRuns.startedAt, hoursAgo(WAITING_EXPIRES_HOURS))));
  return rows.length;
}

/** Triggers whose waiting runs belong to a round. */
function triggersFor(roundKey: string): string[] {
  if (roundKey.startsWith("all:")) return [`update_all:${roundKey.slice(4)}`, `retry:${roundKey}`];
  return ["schedule", `retry:${roundKey}`];
}

/** Stop: removes the round's runs still waiting for a place. Runs already going finish on their own. */
export async function stopRound(studioId: string, roundKey: string): Promise<number> {
  const removed = await db
    .delete(scrapeRuns)
    .where(and(eq(scrapeRuns.studioId, studioId), isWaiting, inArray(scrapeRuns.trigger, triggersFor(roundKey))))
    .returning({ id: scrapeRuns.id });
  return removed.length;
}

/** Recent scheduled, Update All and Retry runs for the studio, newest first, enough to find the latest round. */
async function recentRoundRuns(studioId: string): Promise<RoundRun[]> {
  const rows = await db
    .select({
      id: scrapeRuns.id,
      supplierId: scrapeRuns.supplierId,
      supplierName: suppliers.name,
      trigger: scrapeRuns.trigger,
      status: scrapeRuns.status,
      error: scrapeRuns.error,
      startedAt: scrapeRuns.startedAt,
      finishedAt: scrapeRuns.finishedAt,
      productsNew: scrapeRuns.productsNew,
      productsChanged: scrapeRuns.productsChanged,
      productsUnchanged: scrapeRuns.productsUnchanged,
      fullRefresh: scrapeRuns.fullRefresh,
      pricesChanged: scrapeRuns.pricesChanged,
      discontinued: scrapeRuns.discontinued,
      pagesFetched: scrapeRuns.pagesFetched,
    })
    .from(scrapeRuns)
    .innerJoin(suppliers, eq(scrapeRuns.supplierId, suppliers.id))
    .where(and(eq(scrapeRuns.studioId, studioId), ne(scrapeRuns.trigger, "manual"), gt(scrapeRuns.startedAt, hoursAgo(24 * 21))))
    .orderBy(desc(scrapeRuns.startedAt))
    .limit(3000);
  return rows.map((r) => {
    const waiting = r.status === "queued" && r.error === WAITING_NOTE;
    return { ...r, status: waiting ? "waiting" : r.status, error: waiting ? null : r.error };
  });
}

export type UpdateStatus = { state: BannerState; text: string; round: RoundSummary | null };

/** The Catalogue banner and the Update All control: the latest round, what state it is in, and its one line. */
export async function loadUpdateStatus(studioId: string, now = new Date()): Promise<UpdateStatus> {
  const round = latestRound(await recentRoundRuns(studioId));
  return { state: bannerState(round), text: bannerText(round, now), round };
}
