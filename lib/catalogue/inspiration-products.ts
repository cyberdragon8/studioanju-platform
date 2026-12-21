import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { products, suppliers } from "@/lib/db/schema";
import { formatPriceRange } from "@/lib/pricing/poa";
import { matchInspiration } from "./inspiration-match";
import { productPicture } from "./picture-src";
import { safeError } from "@/lib/log/safe-error";

// Products Like This on an inspiration image's page: the closest catalogue products to the whole picture, through
// the one product matcher (picture to picture and by its description), as small tiles.

export type LikeThisProduct = { id: string; name: string; supplierName: string; image: string | null; price: string };

/** Up to `limit` placeable products that look like the image, closest first. Empty when nothing matches or on any error. */
export async function productsLikeInspiration(studioId: string, itemId: string, limit = 6): Promise<LikeThisProduct[]> {
  try {
    const found = await matchInspiration(studioId, itemId, { filters: { placeableOnly: true }, limit });
    const results = found?.results ?? [];
    if (!results.length) return [];
    const rows = await db
      .select({
        id: products.id,
        name: products.name,
        imageUrl: products.imageUrl,
        imageBlobPathname: products.imageBlobPathname,
        imageThumbPathname: products.imageThumbPathname,
        imageWidth: products.imageWidth,
        imageHeight: products.imageHeight,
        supplierName: suppliers.name,
        minCents: products.minRetailCents,
        maxCents: products.maxRetailCents,
        variantCount: products.variantCount,
      })
      .from(products)
      .innerJoin(suppliers, eq(products.supplierId, suppliers.id))
      .where(and(eq(products.studioId, studioId), inArray(products.id, results.map((r) => r.productId))));
    const byId = new Map(rows.map((r) => [r.id, r]));
    return results.flatMap((r) => {
      const p = byId.get(r.productId);
      if (!p) return [];
      return [{ id: p.id, name: p.name, supplierName: p.supplierName, image: productPicture(p, "tile")?.src ?? null, price: formatPriceRange(p.minCents == null ? null : Number(p.minCents), p.maxCents == null ? null : Number(p.maxCents), p.variantCount ?? 1) }];
    });
  } catch (error) {
    console.error("Products Like This failed", safeError(error));
    return [];
  }
}
