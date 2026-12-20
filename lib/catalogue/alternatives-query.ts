import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { productClips, products, productVariants, suppliers } from "@/lib/db/schema";
import { leadTimeOf, savingText, similarFaster, similarForLess, soonerText } from "./alternatives";
import { knowledgeOf } from "./knowledge";
import { matchProducts } from "./match";
import { productImageSrc } from "./upsert";
import { formatMoney } from "@/lib/pricing/money";

// Finds the look-alikes for Similar for Less and Similar, Shorter Lead Time, through the one product matcher
// (lib/catalogue/match.ts), and picks the two rows from them.

/** How many same-type look-alikes are compared for the two rows. */
const CANDIDATES = 80;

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

  // The closest same-type products by the one matcher: picture to picture and by look, blended.
  const picture = (await knowledgeOf(studioId, [productId])).get(productId);
  const { results } = await matchProducts(studioId, {
    textEmbedding: base.vector,
    imageEmbedding: picture?.galleryEmbedding ?? picture?.imageEmbedding ?? null,
    filters: { productTypes: [base.productType], excludeIds: [productId] },
    limit: CANDIDATES,
  });
  if (!results.length) return none;
  const order = new Map(results.map((r, i) => [r.productId, i]));
  const found = await db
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
    })
    .from(products)
    .innerJoin(suppliers, eq(products.supplierId, suppliers.id))
    .leftJoin(productClips, eq(productClips.productId, products.id))
    .where(and(eq(products.studioId, studioId), inArray(products.id, [...order.keys()])));
  // The blended order stands in for closeness: 0 is the closest.
  const rows = found.map((r) => ({ ...r, distance: order.get(r.id)! / results.length })).sort((a, b) => a.distance - b.distance);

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
