import "server-only";
import { and, asc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { products } from "@/lib/db/schema";
import { indexingEnabled, indexRecords } from "@/lib/knowledge/indexer";
import { catalogueTypesChanged } from "./cached";
import { anyMissing, batchWhere, BATCH_SIZE, driveIngest, settleBatch, missingOf, missingOutputWhere, scopeWhere, SHOWN_STAGES, type BatchResult, type IngestScope, type IngestStage, type IngestTotals, type PendingCounts } from "./ingest-plan";
import { describeLookBatch } from "./looks";
import { galleriesReady } from "./gallery";
import { copyGalleryWhere } from "./gallery-copy";
import { makeVariantsWhere } from "./picture-store";
import { refreshProductRollups } from "./rollups";
import { copyImagesWhere, embedProductBatch } from "./upsert";
import { safeError } from "@/lib/log/safe-error";

// The one ingest pipeline. Every way a product enters or changes (supplier imports, price lists, Add From a Link,
// the Web Clipper, Add One Product, edits and Refresh From the Supplier Page) ends by queueing it, so search,
// look-alikes, room schemes and the assistant are ready without anyone waiting. In order: stored search figures,
// stored pictures, their small copies for fast pages, style matching vectors, the look read from the photo, then
// cached lists are dropped.
// Every stage only picks products missing its output, so running it twice does nothing the second time and AI
// is never paid for twice. The durable version, one batch per step, is workflows/ingest.ts.

/**
 * How many products in the scope are still missing each stage's output, and how many products are still being
 * prepared in all (small picture copies are not counted there: see SHOWN_STAGES).
 */
export async function countPending(studioId: string, scope: IngestScope): Promise<PendingCounts> {
  const galleries = await galleriesReady();
  const f = (stage: IngestStage) => sql<number>`count(*) filter (where ${missingOf(stage, galleries)})::int`;
  const shown = sql.join(SHOWN_STAGES.map((s) => missingOf(s, galleries)), sql` or `);
  const [row] = await db
    .select({ products: sql<number>`count(*) filter (where ${shown})::int`, rollups: f("rollups"), pictures: f("pictures"), gallery: f("gallery"), variants: f("variants"), embeddings: f("embeddings"), looks: f("looks") })
    .from(products)
    .where(missingOutputWhere(studioId, scope, undefined, galleries));
  return {
    products: Number(row?.products ?? 0),
    rollups: Number(row?.rollups ?? 0),
    pictures: Number(row?.pictures ?? 0),
    gallery: Number(row?.gallery ?? 0),
    variants: Number(row?.variants ?? 0),
    embeddings: Number(row?.embeddings ?? 0),
    looks: Number(row?.looks ?? 0),
  };
}

/** Products still being prepared, per supplier, for the suppliers list. */
export async function pendingBySupplier(studioId: string): Promise<Map<string, number>> {
  const rows = await db
    .select({ supplierId: products.supplierId, n: sql<number>`count(*)::int` })
    .from(products)
    .where(missingOutputWhere(studioId, { studio: true }, SHOWN_STAGES))
    .groupBy(products.supplierId);
  return new Map(rows.map((r) => [r.supplierId, Number(r.n)]));
}

/** Every studio and supplier with products missing any stage's output. Used by the nightly safety net. */
export async function suppliersWithPendingIngest(limit = 500): Promise<{ studioId: string; supplierId: string; products: number }[]> {
  const rows = await db
    .select({ studioId: products.studioId, supplierId: products.supplierId, products: sql<number>`count(*)::int` })
    .from(products)
    .where(anyMissing(undefined, await galleriesReady()))
    .groupBy(products.studioId, products.supplierId)
    .limit(limit);
  return rows.map((r) => ({ ...r, products: Number(r.products) }));
}

/** One batch of one stage. `after` is the last product id of the batch before, for the stages that carry on from it. */
export async function runIngestBatch(studioId: string, scope: IngestScope, stage: IngestStage, after: string | null): Promise<BatchResult> {
  if (stage === "rollups") {
    // Products named by id are worked out again whatever their state, because an edit changes the figures without clearing them.
    if ("productIds" in scope) {
      const ids = await db.select({ id: products.id }).from(products).where(scopeWhere(studioId, scope));
      await refreshProductRollups(ids.map((r) => r.id));
      return { tried: ids.length, done: ids.length, last: null };
    }
    const rows = await db.select({ id: products.id }).from(products).where(batchWhere(studioId, scope, stage, after)).orderBy(asc(products.id)).limit(BATCH_SIZE.rollups);
    await refreshProductRollups(rows.map((r) => r.id));
    return { tried: rows.length, done: rows.length, last: rows.at(-1)?.id ?? null };
  }
  if (stage === "pictures") {
    const tried = await copyImagesWhere(studioId, batchWhere(studioId, scope, stage, null), BATCH_SIZE.pictures);
    // Every picture tried is stamped as checked, so the next batch picks new ones without a cursor. The empty
    // string only tells the loop there may be more.
    return { tried, done: tried, last: tried ? "" : null };
  }
  if (stage === "gallery") {
    // Before the gallery migration nothing is waiting here. Every product finished is stamped, so no cursor is needed.
    if (!(await galleriesReady())) return { tried: 0, done: 0, last: null };
    const { tried, done } = await copyGalleryWhere(studioId, batchWhere(studioId, scope, stage, null, true), BATCH_SIZE.gallery);
    return { tried, done, last: tried ? "" : null };
  }
  if (stage === "variants") {
    // Stamped like pictures, so no cursor is needed.
    const tried = await makeVariantsWhere(studioId, batchWhere(studioId, scope, stage, null), BATCH_SIZE.variants);
    return { tried, done: tried, last: tried ? "" : null };
  }
  if (stage === "embeddings") return embedProductBatch(batchWhere(studioId, scope, stage, after), BATCH_SIZE.embeddings);
  return describeLookBatch(batchWhere(studioId, scope, stage, after), BATCH_SIZE.looks);
}

/**
 * The end of every run: new product types reach the catalogue's Type filter straight away, and the supplier's
 * passage in the assistant's knowledge index (which gives its product count) is brought up to date.
 */
export async function finishIngest(studioId: string, scope: IngestScope, totals?: IngestTotals): Promise<void> {
  catalogueTypesChanged(studioId);
  if (!indexingEnabled() || "studio" in scope) return;
  try {
    const supplierIds =
      "supplierId" in scope
        ? [scope.supplierId]
        : scope.productIds.length
          ? (await db.selectDistinct({ id: products.supplierId }).from(products).where(and(scopeWhere(studioId, scope), isNotNull(products.supplierId)))).map((r) => r.id)
          : [];
    if (supplierIds.length) await indexRecords(studioId, "supplier", supplierIds);
  } catch (error) {
    // The nightly knowledge run catches anything missed here.
    console.error("Indexing suppliers after ingest failed", safeError(error));
  }
  if (totals && totals.batches) console.info("Ingest finished", { studioId, ...totals });
}

/** Runs the whole pipeline here and now, in batches until done. The workflow does the same with one step per batch. */
export async function ingestProducts(studioId: string, scope: IngestScope | string[]): Promise<IngestTotals> {
  const s: IngestScope = Array.isArray(scope) ? { productIds: scope } : scope;
  return driveIngest(s, {
    pending: () => countPending(studioId, s),
    batch: (stage, after) => settleBatch(stage, () => runIngestBatch(studioId, s, stage, after), { lastAttempt: true }),
    finish: (totals) => finishIngest(studioId, s, totals),
  });
}

/**
 * The quick part for one product changed by hand, done before the page answers: its search figures, and the
 * cached Type list. Its picture, vectors and look are queued (queueIngest) so the person is not kept waiting.
 */
export async function ingestInline(studioId: string, productIds: string[]): Promise<void> {
  if (!productIds.length) return;
  const ids = await db.select({ id: products.id }).from(products).where(and(eq(products.studioId, studioId), inArray(products.id, productIds)));
  await refreshProductRollups(ids.map((r) => r.id));
  catalogueTypesChanged(studioId);
}
