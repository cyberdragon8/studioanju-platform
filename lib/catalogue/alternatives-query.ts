import "server-only";
import { and, eq, inArray, isNotNull, ne, sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import { productClips, products, productVariants, suppliers } from "@/lib/db/schema";
import { leadTimeOf, savingText, similarFaster, similarForLess, soonerText } from "./alternatives";
import { catalogueConditions, hasRetail } from "./queries";
import { productImageSrc } from "./upsert";
import { formatMoney } from "@/lib/pricing/money";

// Finds the look-alikes for Similar for Less and Similar, Shorter Lead Time. The vector index hands over the nearest
// looks in a few milliseconds, the filters are applied to those, and the two rows are picked from what is left.

/** How many of the nearest looks the index hands over before the filters. */
const POOL = 300;
/** How many same-type look-alikes are compared for the two rows. */
const CANDIDATES = 80;
/** Fewer than this left after the filters, and every product of the type is compared directly instead (a short list). */
const ENOUGH = 24;

export type AlternativeTile = {
  id: string;
  name: string;
  supplierName: string;
  image: string | null;
  price: string;
  /** "$640 less", "In stock" or "3 weeks sooner". */
  note: string;
  productType: string | null;
};

export type Alternatives = { cheaper: AlternativeTile[]; faster: AlternativeTile[] };

const none: Alternatives = { cheaper: [], faster: [] };

const anyAvailable = sql<boolean>`exists (select 1 from ${productVariants} v where v.product_id = ${products.id} and v.available)`.mapWith(Boolean);

export async function findAlternatives(studioId: string, productId: string): Promise<Alternatives> {
  const [base] = await db
    .select({ vector: products.lookEmbedding, productType: products.productType, priceCents: products.minRetailCents, supplierDays: suppliers.leadTimeDays, noted: productClips.leadTime })
    .from(products)
    .innerJoin(suppliers, eq(products.supplierId, suppliers.id))
    .leftJoin(productClips, eq(productClips.productId, products.id))
    .where(and(eq(products.studioId, studioId), eq(products.id, productId)))
    .limit(1);
  if (!base?.vector || !base.productType) return none;

  const towards = sql`${products.lookEmbedding} <=> ${JSON.stringify(base.vector)}::vector`;
  const where = and(
    catalogueConditions(studioId, { status: "current" }),
    eq(suppliers.active, true),
    eq(products.productType, base.productType),
    ne(products.id, productId),
    isNotNull(products.lookEmbedding),
    hasRetail(),
  );
  const near = (filter: SQL | undefined) =>
    db
      .select({
        id: products.id,
        name: products.name,
        productType: products.productType,
        imageUrl: products.imageUrl,
        imageBlobPathname: products.imageBlobPathname,
        supplierName: suppliers.name,
        priceCents: products.minRetailCents,
        maxRetailCents: products.maxRetailCents,
        variantCount: products.variantCount,
        supplierDays: suppliers.leadTimeDays,
        noted: productClips.leadTime,
        available: anyAvailable,
        distance: sql<number>`${towards}`.mapWith(Number),
      })
      .from(products)
      .innerJoin(suppliers, eq(products.supplierId, suppliers.id))
      .leftJoin(productClips, eq(productClips.productId, products.id))
      .where(filter)
      .orderBy(towards)
      .limit(CANDIDATES);
  // The nearest looks by distance alone, through the vector index, then the filters on those.
  const pool = db.select({ id: products.id }).from(products).where(eq(products.studioId, studioId)).orderBy(towards).limit(POOL);
  const [, , , pooled] = await db.batch([
    db.execute(sql`set local hnsw.ef_search = ${sql.raw(String(POOL))}`),
    db.execute(sql`set local hnsw.iterative_scan = relaxed_order`),
    db.execute(sql`set local enable_seqscan = off`),
    near(and(where, inArray(products.id, pool))),
  ]);
  const rows = pooled.length >= ENOUGH ? pooled : await near(where);

  const candidates = rows.map((r) => ({ ...r, priceCents: r.priceCents == null ? null : Number(r.priceCents), ...leadTimeOf({ noted: r.noted, supplierDays: r.supplierDays }) }));
  const self = { priceCents: base.priceCents == null ? null : Number(base.priceCents), ...leadTimeOf({ noted: base.noted, supplierDays: base.supplierDays }) };
  const tile = (r: (typeof candidates)[number], note: string): AlternativeTile => ({
    id: r.id,
    name: r.name,
    supplierName: r.supplierName,
    image: productImageSrc(r) ?? null,
    price: `${r.variantCount > 1 && r.maxRetailCents !== r.priceCents ? "From " : ""}${formatMoney(r.priceCents)}`,
    note,
    productType: r.productType,
  });
  return {
    cheaper: similarForLess(self, candidates).map((r) => tile(r, savingText(r.savingCents))),
    faster: similarFaster(self, candidates).map((r) => tile(r, soonerText(r.soonerDays))),
  };
}
