import "server-only";
import { and, asc, count, desc, eq, inArray, isNotNull, lt, sql } from "drizzle-orm";
import { cache } from "react";
import { loadProductCards, type ProductCard } from "@/lib/catalogue/queries";
import { db } from "@/lib/db";
import { finishImageSrc } from "@/lib/finishes/queries";
import {
  accessPoints,
  clients,
  favouriteCollectionProducts,
  favouriteCollections,
  finishes,
  librarySampleEvents,
  librarySamples,
  productFavourites,
  products,
  productVariants,
  projects,
  rooms,
  roomTemplateItems,
  roomTemplates,
  suppliers,
  users,
} from "@/lib/db/schema";
import { checkFit, openingsFor, type FitResult, type Opening, type Size } from "./fit";
import type { SampleLocation } from "./sample-library";
import { productImageSrc } from "@/lib/catalogue/picture-address";
import { safeError } from "@/lib/log/safe-error";

// Reads for Fit Check, favourites, room templates and the sample library. Every query takes the studio id and filters on it.

// ----- Fit Check -----

export type AccessPointRow = typeof accessPoints.$inferSelect;

export function listAccessPoints(studioId: string, projectId: string) {
  return db
    .select()
    .from(accessPoints)
    .where(and(eq(accessPoints.studioId, studioId), eq(accessPoints.projectId, projectId)))
    .orderBy(asc(accessPoints.sortOrder), asc(accessPoints.createdAt));
}

export async function getAccessPoint(studioId: string, id: string) {
  const [row] = await db.select().from(accessPoints).where(and(eq(accessPoints.studioId, studioId), eq(accessPoints.id, id))).limit(1);
  return row ?? null;
}

const toOpening = (a: AccessPointRow): Opening => ({ id: a.id, kind: a.kind, label: a.label, roomId: a.roomId, widthMm: a.widthMm, heightMm: a.heightMm, depthMm: a.depthMm, diagonalMm: a.diagonalMm, turnMm: a.turnMm });

export type FitChecker = {
  /** How many openings are recorded for the project. Zero means nothing can be checked yet. */
  recorded: number;
  check: (roomId: string | null, size: Size) => FitResult;
};

/** A project's access sizes, ready to check any product against. Read once per request. */
export const loadFitChecker = cache(async (studioId: string, projectId: string): Promise<FitChecker> => {
  // Fit warnings are an extra on other screens, so a failure here leaves those screens working without them.
  const openings = (await listAccessPoints(studioId, projectId).catch((error) => {
    console.error("Loading access sizes failed", safeError(error));
    return [];
  })).map(toOpening);
  return { recorded: openings.length, check: (roomId, size) => checkFit(size, openingsFor(openings, roomId)) };
});

// ----- Favourites -----

/** Which of these products are starred. */
export async function favouriteIds(studioId: string, productIds: string[]): Promise<Set<string>> {
  if (!productIds.length) return new Set();
  const rows = await db.select({ id: productFavourites.productId }).from(productFavourites).where(and(eq(productFavourites.studioId, studioId), inArray(productFavourites.productId, productIds)));
  return new Set(rows.map((r) => r.id));
}

export async function isFavourite(studioId: string, productId: string) {
  return (await favouriteIds(studioId, [productId])).has(productId);
}

export function listCollections(studioId: string) {
  return db
    .select({ id: favouriteCollections.id, name: favouriteCollections.name, products: count(favouriteCollectionProducts.id) })
    .from(favouriteCollections)
    .leftJoin(favouriteCollectionProducts, eq(favouriteCollectionProducts.collectionId, favouriteCollections.id))
    .where(eq(favouriteCollections.studioId, studioId))
    .groupBy(favouriteCollections.id)
    .orderBy(asc(favouriteCollections.name));
}

export async function getCollection(studioId: string, id: string) {
  const [row] = await db.select().from(favouriteCollections).where(and(eq(favouriteCollections.studioId, studioId), eq(favouriteCollections.id, id))).limit(1);
  return row ?? null;
}

/** The collections a product is in. */
export async function collectionsOf(studioId: string, productId: string): Promise<Set<string>> {
  const rows = await db.select({ id: favouriteCollectionProducts.collectionId }).from(favouriteCollectionProducts).where(and(eq(favouriteCollectionProducts.studioId, studioId), eq(favouriteCollectionProducts.productId, productId)));
  return new Set(rows.map((r) => r.id));
}

/** Starred products as catalogue cards, newest star first. With a collection, only the products in it. */
export async function listFavouriteCards(studioId: string, collectionId: string | null): Promise<(ProductCard & { collectionIds: string[] })[]> {
  const starred = collectionId
    ? await db.select({ id: favouriteCollectionProducts.productId, at: favouriteCollectionProducts.createdAt }).from(favouriteCollectionProducts).where(and(eq(favouriteCollectionProducts.studioId, studioId), eq(favouriteCollectionProducts.collectionId, collectionId))).orderBy(desc(favouriteCollectionProducts.createdAt)).limit(300)
    : await db.select({ id: productFavourites.productId, at: productFavourites.createdAt }).from(productFavourites).where(eq(productFavourites.studioId, studioId)).orderBy(desc(productFavourites.createdAt)).limit(300);
  if (!starred.length) return [];
  const ids = starred.map((s) => s.id);
  const [cards, memberships] = await Promise.all([
    loadProductCards(and(eq(products.studioId, studioId), inArray(products.id, ids))),
    db.select({ productId: favouriteCollectionProducts.productId, collectionId: favouriteCollectionProducts.collectionId }).from(favouriteCollectionProducts).where(and(eq(favouriteCollectionProducts.studioId, studioId), inArray(favouriteCollectionProducts.productId, ids))),
  ]);
  const order = new Map(ids.map((id, i) => [id, i]));
  return cards.sort((a, b) => order.get(a.id)! - order.get(b.id)!).map((c) => ({ ...c, collectionIds: memberships.filter((m) => m.productId === c.id).map((m) => m.collectionId) }));
}

// ----- Room templates -----

export type TemplateItemView = {
  id: string;
  name: string;
  searchTerms: string | null;
  quantity: number;
  notes: string | null;
  variantId: string | null;
  productName: string | null;
  productId: string | null;
  image: string | null;
  supplierName: string | null;
  retailCents: number | null;
  discontinued: boolean;
  available: boolean;
};
export type TemplateView = { id: string; name: string; description: string | null; roomType: string | null; styleTags: string[]; source: string; createdAt: Date; items: TemplateItemView[] };

async function templateItems(studioId: string, templateIds: string[]): Promise<Map<string, TemplateItemView[]>> {
  const out = new Map<string, TemplateItemView[]>();
  if (!templateIds.length) return out;
  const rows = await db
    .select({ item: roomTemplateItems, variant: productVariants, product: products, supplierName: suppliers.name })
    .from(roomTemplateItems)
    .leftJoin(productVariants, and(eq(roomTemplateItems.variantId, productVariants.id), eq(productVariants.studioId, studioId)))
    .leftJoin(products, eq(productVariants.productId, products.id))
    .leftJoin(suppliers, eq(products.supplierId, suppliers.id))
    .where(and(eq(roomTemplateItems.studioId, studioId), inArray(roomTemplateItems.templateId, templateIds)))
    .orderBy(asc(roomTemplateItems.sortOrder));
  for (const { item, variant, product, supplierName } of rows) {
    const list = out.get(item.templateId) ?? [];
    list.push({
      id: item.id,
      name: item.name,
      searchTerms: item.searchTerms,
      quantity: item.quantity,
      notes: item.notes,
      variantId: variant?.id ?? null,
      productName: product?.name ?? item.productName,
      productId: product?.id ?? null,
      image: product ? productImageSrc(product) : null,
      supplierName,
      retailCents: variant?.retailCents ?? null,
      discontinued: Boolean(product?.discontinuedAt),
      available: variant?.available ?? false,
    });
    out.set(item.templateId, list);
  }
  return out;
}

export async function listTemplates(studioId: string): Promise<TemplateView[]> {
  const rows = await db.select().from(roomTemplates).where(eq(roomTemplates.studioId, studioId)).orderBy(asc(roomTemplates.name)).limit(200);
  const items = await templateItems(studioId, rows.map((r) => r.id));
  return rows.map((r) => ({ id: r.id, name: r.name, description: r.description, roomType: r.roomType, styleTags: r.styleTags, source: r.source, createdAt: r.createdAt, items: items.get(r.id) ?? [] }));
}

export async function getTemplate(studioId: string, id: string): Promise<TemplateView | null> {
  const [r] = await db.select().from(roomTemplates).where(and(eq(roomTemplates.studioId, studioId), eq(roomTemplates.id, id))).limit(1);
  if (!r) return null;
  const items = await templateItems(studioId, [r.id]);
  return { id: r.id, name: r.name, description: r.description, roomType: r.roomType, styleTags: r.styleTags, source: r.source, createdAt: r.createdAt, items: items.get(r.id) ?? [] };
}

// ----- Sample library -----

export type LibrarySampleView = {
  id: string;
  name: string;
  label: string | null;
  location: SampleLocation;
  notes: string | null;
  finishId: string | null;
  finishName: string | null;
  finishSwatch: { colourHex: string | null; imageSrc: string | null } | null;
  productId: string | null;
  productName: string | null;
  supplierName: string | null;
  projectId: string | null;
  projectName: string | null;
  clientName: string | null;
  checkedOutAt: Date | null;
  dueBackOn: string | null;
  createdAt: Date;
};

export async function listLibrarySamples(studioId: string, options: { projectId?: string; location?: SampleLocation } = {}): Promise<LibrarySampleView[]> {
  const rows = await db
    .select({ sample: librarySamples, projectName: projects.name, clientName: clients.name, finish: finishes, productName: products.name, supplierName: suppliers.name })
    .from(librarySamples)
    .leftJoin(projects, and(eq(librarySamples.projectId, projects.id), eq(projects.studioId, studioId)))
    .leftJoin(clients, and(eq(librarySamples.clientId, clients.id), eq(clients.studioId, studioId)))
    .leftJoin(finishes, and(eq(librarySamples.finishId, finishes.id), eq(finishes.studioId, studioId)))
    .leftJoin(products, and(eq(librarySamples.productId, products.id), eq(products.studioId, studioId)))
    .leftJoin(suppliers, and(eq(librarySamples.supplierId, suppliers.id), eq(suppliers.studioId, studioId)))
    .where(and(eq(librarySamples.studioId, studioId), options.projectId ? eq(librarySamples.projectId, options.projectId) : undefined, options.location ? eq(librarySamples.location, options.location) : undefined))
    .orderBy(sql`${librarySamples.dueBackOn} asc nulls last`, desc(librarySamples.updatedAt))
    .limit(500);
  return rows.map(({ sample, projectName, clientName, finish, productName, supplierName }) => ({
    id: sample.id,
    name: sample.name,
    label: sample.label,
    location: sample.location,
    notes: sample.notes,
    finishId: sample.finishId,
    finishName: finish ? [finish.brand, finish.name].filter(Boolean).join(" ") : null,
    finishSwatch: finish ? { colourHex: finish.colourHex, imageSrc: finishImageSrc(finish) } : null,
    productId: sample.productId,
    productName,
    supplierName,
    projectId: sample.projectId,
    projectName,
    clientName,
    checkedOutAt: sample.checkedOutAt,
    dueBackOn: sample.dueBackOn,
    createdAt: sample.createdAt,
  }));
}

export async function getLibrarySample(studioId: string, id: string) {
  const [row] = await db.select().from(librarySamples).where(and(eq(librarySamples.studioId, studioId), eq(librarySamples.id, id))).limit(1);
  return row ?? null;
}

export type SampleEventView = { id: string; sampleId: string; action: string; location: SampleLocation; projectName: string | null; dueBackOn: string | null; note: string | null; by: string | null; at: Date };

/** The history of these samples, newest first. */
export async function listSampleEvents(studioId: string, sampleIds: string[]): Promise<Map<string, SampleEventView[]>> {
  const out = new Map<string, SampleEventView[]>();
  if (!sampleIds.length) return out;
  const rows = await db
    .select({ event: librarySampleEvents, projectName: projects.name, by: users.name })
    .from(librarySampleEvents)
    .leftJoin(projects, and(eq(librarySampleEvents.projectId, projects.id), eq(projects.studioId, studioId)))
    .leftJoin(users, eq(librarySampleEvents.userId, users.id))
    .where(and(eq(librarySampleEvents.studioId, studioId), inArray(librarySampleEvents.sampleId, sampleIds)))
    .orderBy(desc(librarySampleEvents.createdAt))
    .limit(2000);
  for (const { event, projectName, by } of rows) {
    const list = out.get(event.sampleId) ?? [];
    list.push({ id: event.id, sampleId: event.sampleId, action: event.action, location: event.location, projectName, dueBackOn: event.dueBackOn, note: event.note, by, at: event.createdAt });
    out.set(event.sampleId, list);
  }
  return out;
}

export async function sampleLabels(studioId: string): Promise<(string | null)[]> {
  const rows = await db.select({ label: librarySamples.label }).from(librarySamples).where(and(eq(librarySamples.studioId, studioId), isNotNull(librarySamples.label)));
  return rows.map((r) => r.label);
}

/** Samples that are out and past their due date, for the inbox. */
export function overdueSamplesForInbox(studioId: string, today: string, limit: number) {
  return db
    .select({ id: librarySamples.id, name: librarySamples.name, label: librarySamples.label, location: librarySamples.location, dueBackOn: librarySamples.dueBackOn, projectId: projects.id, projectName: projects.name, supplierName: suppliers.name })
    .from(librarySamples)
    .leftJoin(projects, and(eq(librarySamples.projectId, projects.id), eq(projects.studioId, studioId)))
    .leftJoin(suppliers, and(eq(librarySamples.supplierId, suppliers.id), eq(suppliers.studioId, studioId)))
    .where(and(eq(librarySamples.studioId, studioId), inArray(librarySamples.location, ["with_client", "with_supplier"]), lt(librarySamples.dueBackOn, today)))
    .orderBy(asc(librarySamples.dueBackOn))
    .limit(limit);
}

export function listRoomsOf(studioId: string, projectId: string) {
  return db.select({ id: rooms.id, name: rooms.name, type: rooms.type }).from(rooms).where(and(eq(rooms.studioId, studioId), eq(rooms.projectId, projectId))).orderBy(asc(rooms.sortOrder), asc(rooms.createdAt));
}
