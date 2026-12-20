import "server-only";
import { and, eq } from "drizzle-orm";
import { getProduct } from "@/lib/catalogue/queries";
import { ingestInline } from "@/lib/catalogue/ingest";
import { ingestAfterResponse } from "@/lib/catalogue/ingest-queue";
import { clearedProductVariants } from "@/lib/catalogue/picture-store";
import { db } from "@/lib/db";
import { audit } from "@/lib/db/audit";
import { priceSnapshots, productClips, products, productVariants } from "@/lib/db/schema";
import type { RefreshInput } from "@/lib/validation/clipper";

// Applies the changes a designer accepted after the supplier's page was read again. Anything left unticked
// is passed as null and stays as it is. A changed price is written to the product's price history.
export async function applyRefresh(studioId: string, userId: string, productId: string, input: RefreshInput): Promise<{ ok: true; changed: number } | { ok: false; formError: string }> {
  const found = await getProduct(studioId, productId);
  if (!found) return { ok: false, formError: "That product no longer exists." };
  const now = new Date();
  let changed = 0;

  const details: Partial<typeof products.$inferInsert> = {};
  if (input.name && input.name !== found.product.name) {
    // New wording means the product is matched and described again.
    Object.assign(details, { name: input.name, embedding: null, lookedAt: null, lookEmbedding: null });
    changed++;
  }
  if (input.imageUrl && input.imageUrl !== found.product.imageUrl) {
    // A new picture means our stored copy is out of date. It is copied again in the background.
    Object.assign(details, { imageUrl: input.imageUrl, imageBlobPathname: null, imageContentType: null, imageCheckedAt: null, ...clearedProductVariants, lookedAt: null, lookEmbedding: null });
    changed++;
  }
  await db
    .update(products)
    .set({ ...details, lastSeenAt: now, ...(Object.keys(details).length ? { updatedAt: now } : {}) })
    .where(and(eq(products.studioId, studioId), eq(products.id, productId)));

  let pricesChanged = 0;
  for (const change of input.variants) {
    const variant = found.variants.find((v) => v.id === change.variantId);
    if (!variant) continue;
    const priceChanged = change.retailCents != null && change.retailCents !== variant.retailCents;
    const availabilityChanged = change.available != null && change.available !== variant.available;
    if (!priceChanged && !availabilityChanged) continue;
    await db
      .update(productVariants)
      .set({ ...(priceChanged ? { retailCents: change.retailCents } : {}), ...(availabilityChanged ? { available: change.available! } : {}), updatedAt: now })
      .where(and(eq(productVariants.studioId, studioId), eq(productVariants.id, variant.id)));
    // The trade price is the studio's own and is kept. A supplier's page only ever shows retail.
    if (priceChanged) {
      await db.insert(priceSnapshots).values({ studioId, variantId: variant.id, retailCents: change.retailCents, tradeCents: variant.tradeCents, source: "scrape" });
      pricesChanged++;
    }
    changed++;
  }

  if (changed) await ingestInline(studioId, [productId]);
  await db.update(productClips).set({ refreshedAt: now }).where(and(eq(productClips.studioId, studioId), eq(productClips.productId, productId)));
  if (changed) {
    await audit({ studioId, userId, action: "product.refreshed", targetType: "product", targetId: productId, meta: { changed, pricesChanged } });
    if (Object.keys(details).length) await ingestAfterResponse(studioId, { productIds: [productId] });
  }
  return { ok: true, changed };
}
