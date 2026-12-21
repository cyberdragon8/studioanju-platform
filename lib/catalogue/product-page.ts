import "server-only";
import { and, asc, desc, eq, inArray, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { productImages, productKnowledge, products, productVariants, projects, rooms, roomSlots, scrapeRuns, slotOptions } from "@/lib/db/schema";
import { knowledgeReady } from "./knowledge";
import { matchProducts, productAsSource } from "./match";
import { pictureLink } from "./picture-links";
import { galleryPicture, productPicture, type ShownPicture } from "./picture-src";
import { parseStoredProfile, type ProductProfile } from "./profile";
import { loadProductCards, type ProductCard } from "./queries";
import { safeError } from "@/lib/log/safe-error";

// The extra reads behind a catalogue product's page: every picture in its sizes, its profile, the supplier's last
// update, more from the same supplier, products that go with it, and where the studio has used it. Each is an
// extra, so one that fails leaves its section out rather than stopping the page.

export type GalleryItem = {
  /** For the strip of small pictures. */
  thumb: ShownPicture;
  /** For the main picture, with a srcset of the 1600 and 2400 pixel copies. */
  main: ShownPicture;
  /** The largest copy, for zooming in. Falls back to the original. */
  zoom: string;
  /** The picture as it was stored, or the supplier's own address. */
  original: string;
};

type Main = Parameters<typeof productPicture>[0];

/** The main picture first, then the extra pictures in their order. */
export async function loadGallery(studioId: string, product: Main): Promise<GalleryItem[]> {
  const items: GalleryItem[] = [];
  const thumb = productPicture(product, "tile");
  const main = productPicture(product, "detail");
  if (thumb && main) {
    const original = `/api/products/${product.id}/image`;
    items.push({ thumb, main, zoom: pictureLink(product.imageLargePathname) ?? original, original });
  }
  const extra = await db
    .select({ id: productImages.id, thumbPathname: productImages.thumbPathname, mediumPathname: productImages.mediumPathname, largePathname: productImages.largePathname, width: productImages.width, height: productImages.height, blur: productImages.blur, colour: productImages.colour })
    .from(productImages)
    .where(and(eq(productImages.studioId, studioId), eq(productImages.productId, product.id)))
    .orderBy(asc(productImages.sortOrder))
    .catch(() => []);
  for (const image of extra) {
    const original = `/api/products/${product.id}/gallery/${image.id}`;
    items.push({ thumb: galleryPicture(product.id, image, "tile"), main: galleryPicture(product.id, image, "detail"), zoom: pictureLink(image.largePathname) ?? original, original });
  }
  return items;
}

/** The product's profile, or null before the migration, before it is profiled, or when the stored one is unreadable. */
export async function loadProfile(studioId: string, productId: string): Promise<ProductProfile | null> {
  try {
    if (!(await knowledgeReady())) return null;
    const [row] = await db.select({ profile: productKnowledge.profile }).from(productKnowledge).where(and(eq(productKnowledge.studioId, studioId), eq(productKnowledge.productId, productId))).limit(1);
    return parseStoredProfile(row?.profile);
  } catch (error) {
    console.error("Product profile could not be read", safeError(error));
    return null;
  }
}

/** When the supplier's catalogue was last updated: its last finished import, or the last time any product was seen. */
export async function lastSupplierUpdate(studioId: string, supplierId: string): Promise<Date | null> {
  try {
    const [[run], [seen]] = await Promise.all([
      db
        .select({ at: scrapeRuns.finishedAt })
        .from(scrapeRuns)
        .where(and(eq(scrapeRuns.studioId, studioId), eq(scrapeRuns.supplierId, supplierId), inArray(scrapeRuns.status, ["succeeded", "partial"]), isNotNull(scrapeRuns.finishedAt)))
        .orderBy(desc(scrapeRuns.finishedAt))
        .limit(1),
      db
        .select({ at: sql<Date | null>`max(${products.lastSeenAt})`.mapWith((v) => (v ? new Date(v) : null)) })
        .from(products)
        .where(and(eq(products.studioId, studioId), eq(products.supplierId, supplierId))),
    ]);
    const times = [run?.at, seen?.at].filter((d): d is Date => d instanceof Date && !Number.isNaN(d.getTime()));
    return times.length ? new Date(Math.max(...times.map((d) => d.getTime()))) : null;
  } catch {
    return null;
  }
}

async function cardsInOrder(studioId: string, ids: string[]): Promise<ProductCard[]> {
  if (!ids.length) return [];
  const cards = await loadProductCards(and(eq(products.studioId, studioId), inArray(products.id, ids)));
  const order = new Map(ids.map((id, i) => [id, i]));
  return cards.sort((a, b) => order.get(a.id)! - order.get(b.id)!);
}

/** Other current products from the same supplier, the most recently changed first. */
export async function alsoFromSupplier(studioId: string, supplierId: string, productId: string, limit = 8): Promise<ProductCard[]> {
  try {
    const rows = await db
      .select({ id: products.id })
      .from(products)
      .where(and(eq(products.studioId, studioId), eq(products.supplierId, supplierId), ne(products.id, productId), isNull(products.discontinuedAt)))
      .orderBy(desc(products.updatedAt))
      .limit(limit);
    return await cardsInOrder(studioId, rows.map((r) => r.id));
  } catch (error) {
    console.error("Also from this supplier could not be found", safeError(error));
    return [];
  }
}

/**
 * Shop the Look: pieces of other kinds that share this one's look, such as a side table and a lamp for a sofa,
 * through the one product matcher. Empty when the product has no look yet.
 */
export async function shopTheLook(studioId: string, productId: string, limit = 8): Promise<ProductCard[]> {
  try {
    const self = await productAsSource(studioId, productId);
    if (!self?.row.look) return [];
    const type = self.row.productType;
    const { results } = await matchProducts(studioId, {
      textEmbedding: self.row.look,
      imageEmbedding: self.imageEmbedding,
      filters: { excludeIds: [productId], placeableOnly: true },
      where: type ? or(isNull(products.productType), ne(products.productType, type)) : undefined,
      source: self.traits,
      keyword: false,
      limit: limit * 3,
    });
    // One of each kind first, so the row reads as a room rather than eight lamps.
    const ids = results.map((r) => r.productId);
    const cards = await cardsInOrder(studioId, ids);
    const seen = new Set<string>();
    const first: ProductCard[] = [];
    const rest: ProductCard[] = [];
    for (const c of cards) {
      const kind = c.productType ?? c.id;
      (seen.has(kind) ? rest : first).push(c);
      seen.add(kind);
    }
    return [...first, ...rest].slice(0, limit);
  } catch (error) {
    console.error("Shop the Look could not be found", safeError(error));
    return [];
  }
}

export type UsedIn = { projectId: string; projectName: string; roomName: string; itemName: string; option: string; selected: boolean };

/** Where the studio has this product on a project: each item that has one of its options, chosen ones first. */
export async function usedInProjects(studioId: string, productId: string): Promise<UsedIn[]> {
  try {
    return await db
      .select({ projectId: projects.id, projectName: projects.name, roomName: rooms.name, itemName: roomSlots.name, option: productVariants.name, selected: slotOptions.selected })
      .from(slotOptions)
      .innerJoin(productVariants, eq(slotOptions.variantId, productVariants.id))
      .innerJoin(roomSlots, eq(slotOptions.slotId, roomSlots.id))
      .innerJoin(rooms, eq(roomSlots.roomId, rooms.id))
      .innerJoin(projects, eq(roomSlots.projectId, projects.id))
      .where(and(eq(slotOptions.studioId, studioId), eq(productVariants.productId, productId)))
      .orderBy(desc(slotOptions.selected), desc(slotOptions.createdAt))
      .limit(24);
  } catch (error) {
    console.error("Used in projects could not be found", safeError(error));
    return [];
  }
}
