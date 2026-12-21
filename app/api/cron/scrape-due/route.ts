import { cronAuthorised } from "@/lib/security/cron-auth";
import { and, asc, eq, lte, ne } from "drizzle-orm";
import { db } from "@/lib/db";
import { scrapeConfigs, suppliers } from "@/lib/db/schema";
import { announceFinishedRounds } from "@/lib/scraping/round-notice-server";
import { handleStalledRuns } from "@/lib/scraping/stalls-server";
import { advanceSlot, wantsFullRead } from "@/lib/scraping/schedule";
import { dispatchWaiting, expireWaiting, lastFullReads, queueRuns } from "@/lib/scraping/updates";
import { safeError } from "@/lib/log/safe-error";

// Runs every five minutes from Vercel Cron. Queues an import for each supplier whose time slot has arrived and moves
// its next run on by whole days, so the slot never drifts. A supplier with a run already going or waiting is skipped
// for this slot. Runs read only new and changed products, except on the first Sunday night of the month, when they read
// everything again (wantsFullRead in lib/scraping/schedule.ts). Then starts waiting imports, from the schedule, Update All or Retry, while fewer than three run, and sends
// the summary for any round that has just finished. Imports that stalled for 20 minutes are restarted once, then failed (lib/scraping/round-notice-server.ts).
export async function GET(request: Request) {
  if (!cronAuthorised(request)) return new Response("Unauthorized", { status: 401 });

  const now = new Date();
  const due = await db
    .select({ supplierId: scrapeConfigs.supplierId, studioId: scrapeConfigs.studioId, schedule: scrapeConfigs.schedule, nextRunAt: scrapeConfigs.nextRunAt, startUrls: scrapeConfigs.startUrls })
    .from(scrapeConfigs)
    .innerJoin(suppliers, eq(scrapeConfigs.supplierId, suppliers.id))
    .where(and(ne(scrapeConfigs.schedule, "off"), lte(scrapeConfigs.nextRunAt, now), eq(suppliers.active, true)))
    .orderBy(asc(scrapeConfigs.nextRunAt))
    .limit(200);

  let queued = 0;
  let full = 0;
  const lastFull = await lastFullReads(due.map((c) => c.supplierId));
  for (const config of due) {
    await db.update(scrapeConfigs).set({ nextRunAt: advanceSlot(config.schedule, config.nextRunAt, now) }).where(eq(scrapeConfigs.supplierId, config.supplierId));
    if (!config.startUrls.length) continue;
    const fullRead = wantsFullRead(now, lastFull.get(config.supplierId) ?? null);
    const added = await queueRuns(config.studioId, [config.supplierId], "schedule", { full: fullRead });
    queued += added;
    if (fullRead) full += added;
  }
  const expired = await expireWaiting();
  // Imports that stopped moving are started again once, then closed as failed (lib/scraping/stalls-server.ts).
  const stalled = await handleStalledRuns(now).catch((error: Error) => {
    console.error("Checking for stalled supplier imports failed", safeError(error));
    return { restarted: 0, failed: 0 };
  });
  const started = await dispatchWaiting();
  // Rounds that finished since the last check get their one summary. Never stops the schedule.
  const announced = await announceFinishedRounds(now).catch((error: Error) => {
    console.error("Supplier update summaries failed", safeError(error));
    return 0;
  });
  return Response.json({ due: due.length, queued, full, started, expired, stalled, announced });
}
