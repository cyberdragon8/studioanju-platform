import "server-only";
import { and, desc, eq, gt, ne } from "drizzle-orm";
import { db } from "@/lib/db";
import { scrapeRuns, suppliers } from "@/lib/db/schema";
import type { RoundRun } from "./rounds";
import { WAITING_NOTE } from "./schedule";

// The runs that make up update rounds, read for the Catalogue banner (updates.ts) and the round summary
// (round-notice-server.ts). On its own so neither has to import the other.

const hoursAgo = (hours: number) => new Date(Date.now() - hours * 60 * 60 * 1000);

/** Recent scheduled, Update All and Retry runs for the studio, newest first, enough to find the latest round. */
export async function recentRoundRuns(studioId: string): Promise<RoundRun[]> {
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
