import { and, asc, eq, lte, ne } from "drizzle-orm";
import { db } from "@/lib/db";
import { scrapeConfigs, suppliers } from "@/lib/db/schema";
import { advanceSlot } from "@/lib/scraping/schedule";
import { dispatchWaiting, expireWaiting, queueRuns } from "@/lib/scraping/updates";

// Runs every five minutes from Vercel Cron. Queues an import for each supplier whose time slot has arrived and moves
// its next run on by whole days, so the slot never drifts. A supplier with a run already going or waiting is skipped
// for this slot. Then starts waiting imports, from the schedule, Update All or Retry, while fewer than three run.
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) return new Response("Unauthorized", { status: 401 });

  const now = new Date();
  const due = await db
    .select({ supplierId: scrapeConfigs.supplierId, studioId: scrapeConfigs.studioId, schedule: scrapeConfigs.schedule, nextRunAt: scrapeConfigs.nextRunAt, startUrls: scrapeConfigs.startUrls })
    .from(scrapeConfigs)
    .innerJoin(suppliers, eq(scrapeConfigs.supplierId, suppliers.id))
    .where(and(ne(scrapeConfigs.schedule, "off"), lte(scrapeConfigs.nextRunAt, now), eq(suppliers.active, true)))
    .orderBy(asc(scrapeConfigs.nextRunAt))
    .limit(200);

  let queued = 0;
  for (const config of due) {
    await db.update(scrapeConfigs).set({ nextRunAt: advanceSlot(config.schedule, config.nextRunAt, now) }).where(eq(scrapeConfigs.supplierId, config.supplierId));
    if (!config.startUrls.length) continue;
    queued += await queueRuns(config.studioId, [config.supplierId], "schedule");
  }
  const expired = await expireWaiting();
  const started = await dispatchWaiting();
  return Response.json({ due: due.length, queued, started, expired });
}
