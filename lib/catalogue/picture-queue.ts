import "server-only";
import { after } from "next/server";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { products } from "@/lib/db/schema";
import { missing } from "./ingest-plan";
import { queueIngest } from "./ingest-queue";
import { safeError } from "@/lib/log/safe-error";

// A screen that shows products with no stored picture yet asks for those pictures to be copied. The copy runs in the
// ingest pipeline for each product's supplier (one run per supplier at a time), after the page has answered. A
// supplier asked for in the last few minutes on this server is not asked for again, and a picture that could not
// be copied is only tried again after a week (the pipeline's own rule), so busy screens cost almost nothing.

const RECENT_MS = 10 * 60 * 1000;
const recent = new Map<string, number>();

/** Queues the picture copy for any of these products that has a supplier picture but no stored copy yet. */
export function queuePictureCopies(studioId: string, rows: { id: string; imageBlobPathname: string | null }[]): void {
  const ids = [...new Set(rows.filter((r) => !r.imageBlobPathname).map((r) => r.id))].slice(0, 500);
  if (!ids.length) return;
  const work = () => queueForProducts(studioId, ids).catch((error) => console.error("Picture copies could not be queued", safeError(error)));
  try {
    after(work);
  } catch {
    // Outside a request: there is no page to wait for.
    void work();
  }
}

async function queueForProducts(studioId: string, ids: string[]): Promise<void> {
  const rows = await db
    .selectDistinct({ supplierId: products.supplierId })
    .from(products)
    .where(and(eq(products.studioId, studioId), inArray(products.id, ids), missing.pictures));
  const now = Date.now();
  for (const [key, at] of recent) if (now - at > RECENT_MS) recent.delete(key);
  for (const { supplierId } of rows) {
    const key = `${studioId}:${supplierId}`;
    if (recent.has(key)) continue;
    recent.set(key, now);
    await queueIngest(studioId, { supplierId });
  }
}
