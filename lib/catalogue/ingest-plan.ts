import { and, eq, inArray, isNull, sql, type AnyColumn, type SQL } from "drizzle-orm";
import { productGalleries, productImages, products } from "@/lib/db/schema";
import { INGEST_STAGES, type IngestScope, type IngestStage } from "./ingest-driver";

export * from "./ingest-driver";

// What has to happen to a product after it enters or changes, so search, look-alikes, room schemes and the
// assistant all find it quickly. These are the query parts: which products a run covers and what counts as
// "not done yet" for each stage. The order and stopping rules are in ingest-driver.ts. The work itself is in lib/catalogue/ingest.ts.

const weekOld = (column: AnyColumn) => sql`(${column} is null or ${column} < now() - interval '7 days')`;

/** A product's main picture is stored but has no small copies yet, and making them was not tried in the last week. */
export const mainMissingVariants = sql`(${products.imageBlobPathname} is not null and ${products.imageThumbPathname} is null and ${weekOld(products.imageVariantsCheckedAt)})`;

/** A gallery picture with no small copies yet, not tried in the last week. */
export const galleryMissingVariants = and(isNull(productImages.thumbPathname), weekOld(productImages.variantsCheckedAt))!;

/**
 * A product's gallery list has pictures still to copy: never copied, listed again since, or with a picture that
 * failed more than a week ago. Reads product_galleries, so it is only used once the gallery migration has run.
 */
export const galleryPending = sql`exists (select 1 from ${productGalleries} g where g.product_id = ${products.id} and cardinality(g.source_urls) > 0 and (g.copied_at is null or g.copied_at < g.listed_at or (g.copy_failures > 0 and g.copied_at < now() - interval '7 days')))`;

/**
 * What "not done yet" means for each stage. A picture that could not be copied is tried again after a week, the
 * same as copyProductImages does, so a picture the supplier blocks does not show as waiting forever. Gallery is
 * always false here; missingOf gives the real test once the gallery migration has run (gallery.ts galleriesReady).
 */
export const missing: Record<IngestStage, SQL> = {
  rollups: sql`${products.searchText} is null`,
  pictures: sql`(${products.imageUrl} is not null and ${products.imageBlobPathname} is null and (${products.imageCheckedAt} is null or ${products.imageCheckedAt} < now() - interval '7 days'))`,
  gallery: sql`false`,
  // The main picture or any gallery picture still needs its small copies.
  variants: sql`(${mainMissingVariants} or exists (select 1 from ${productImages} where ${productImages.productId} = ${products.id} and ${galleryMissingVariants}))`,
  embeddings: sql`${products.embedding} is null`,
  looks: sql`(${products.lookedAt} is null or ${products.lookEmbedding} is null)`,
};

/**
 * A product's look is read from its stored picture, so it waits until the picture has been copied, or copying has
 * been tried, or there is no picture at all.
 */
export const readyForLook = sql`(${products.imageBlobPathname} is not null or ${products.imageCheckedAt} is not null or ${products.imageUrl} is null)`;

/** One stage's "not done yet", with the gallery test switched on once its migration has run. */
export const missingOf = (stage: IngestStage, galleries = false): SQL => (stage === "gallery" && galleries ? galleryPending : missing[stage]);

const isScope = (value: unknown): value is IngestScope =>
  Boolean(value) && typeof value === "object" && ("productIds" in (value as object) || "supplierId" in (value as object) || "studio" in (value as object));

/** Any stage's output missing, for any studio. The nightly safety net uses this to find suppliers with work waiting. */
export const anyMissing = (stages: readonly IngestStage[] = INGEST_STAGES, galleries = false): SQL => sql`(${sql.join(stages.map((s) => missingOf(s, galleries)), sql` or `)})`;

/** The products of one studio a scope covers. Always limited to the studio. */
export function scopeWhere(studioId: string, scope: IngestScope): SQL {
  if (!isScope(scope)) throw new Error("Unknown ingest scope");
  if ("productIds" in scope) {
    const ids = [...new Set(scope.productIds)];
    // No ids means no products, never every product.
    return ids.length ? and(eq(products.studioId, studioId), inArray(products.id, ids))! : sql`false`;
  }
  if ("supplierId" in scope) return and(eq(products.studioId, studioId), eq(products.supplierId, scope.supplierId))!;
  return eq(products.studioId, studioId);
}

/**
 * Products in the scope missing the output of any of the given stages. The nightly safety net and the
 * "still being prepared" counts use this, so both agree on what is waiting.
 */
export function missingOutputWhere(studioId: string, scope: IngestScope, stages: readonly IngestStage[] = INGEST_STAGES, galleries = false): SQL {
  if (!stages.length) return sql`false`;
  return and(scopeWhere(studioId, scope), anyMissing(stages, galleries))!;
}

/** The rows of one batch of one stage: in the scope, missing that stage's output, and after the run's cursor. */
export function batchWhere(studioId: string, scope: IngestScope, stage: IngestStage, after: string | null, galleries = false): SQL {
  return and(scopeWhere(studioId, scope), missingOf(stage, galleries), stage === "looks" ? readyForLook : undefined, after ? sql`${products.id} > ${after}::uuid` : undefined)!;
}
