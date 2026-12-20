import "server-only";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { productImageSrc } from "@/lib/catalogue/upsert";
import { db } from "@/lib/db";
import { inspirationItems, moodboardLayouts, products } from "@/lib/db/schema";
import { getStyleProfile, listInspiration } from "@/lib/inspiration/queries";
import { loadSchedule } from "@/lib/selection/queries";
import { defaultBoard, fitToAspect, type BoardDoc } from "./layout";

export type TrayImage = { id: string; alt: string };
export type TrayProduct = { id: string; name: string; item: string; roomName: string; image: string | null; materials: string | null; colour: string | null };
export type BoardSources = {
  images: TrayImage[];
  products: TrayProduct[];
  palette: { hex: string; name: string }[];
  materials: string[];
  summary: string | null;
};

export async function getLayout(studioId: string, projectId: string, roomId: string | null) {
  const [row] = await db
    .select()
    .from(moodboardLayouts)
    .where(and(eq(moodboardLayouts.studioId, studioId), eq(moodboardLayouts.projectId, projectId), roomId ? eq(moodboardLayouts.roomId, roomId) : isNull(moodboardLayouts.roomId)))
    .limit(1);
  return row ?? null;
}

export function listLayouts(studioId: string, projectId: string) {
  return db.select().from(moodboardLayouts).where(and(eq(moodboardLayouts.studioId, studioId), eq(moodboardLayouts.projectId, projectId)));
}

// What can go on a board: the inspiration images shown on the moodboard (never photos of the room as it is),
// the products selected for the project or room, and the palette from the style profile.
export async function loadBoardSources(studioId: string, projectId: string, roomId: string | null): Promise<BoardSources> {
  const [items, roomProfile, projectProfile, schedule] = await Promise.all([
    listInspiration(studioId, projectId),
    roomId ? getStyleProfile(studioId, projectId, roomId) : null,
    getStyleProfile(studioId, projectId, null),
    loadSchedule(studioId, projectId),
  ]);
  const profile = (roomProfile ?? projectProfile)?.content ?? null;
  const images = items.filter((i) => i.onMoodboard && i.source !== "photo" && (!roomId || i.roomId === roomId)).map((i) => ({ id: i.id, alt: i.analysis?.description ?? i.title ?? "Inspiration image" }));

  const chosen = schedule.rooms
    .filter((r) => !roomId || r.id === roomId)
    .flatMap((room) => room.slots.flatMap((slot) => slot.options.filter((o) => o.selected).map((o) => ({ room, slot, option: o }))));
  const productIds = [...new Set(chosen.map((c) => c.option.productId))];
  const details = productIds.length ? await db.select({ id: products.id, materials: products.materials, colour: products.colour }).from(products).where(and(eq(products.studioId, studioId), inArray(products.id, productIds))) : [];
  const seen = new Set<string>();
  const productList: TrayProduct[] = [];
  for (const { room, slot, option } of chosen) {
    if (seen.has(option.productId)) continue;
    seen.add(option.productId);
    const more = details.find((d) => d.id === option.productId);
    productList.push({
      id: option.productId,
      name: option.variantName === "Standard" ? option.productName : `${option.productName}, ${option.variantName}`,
      item: slot.name,
      roomName: room.name,
      image: productImageSrc({ id: option.productId, imageBlobPathname: option.imageBlobPathname }),
      materials: more?.materials ?? null,
      colour: more?.colour ?? null,
    });
  }
  return { images, products: productList, palette: profile?.palette ?? [], materials: profile?.materials ?? [], summary: profile?.summary ?? null };
}

// The saved board, or a first arrangement built from the current inspiration when none has been saved yet.
export async function boardFor(studioId: string, projectId: string, roomId: string | null, title: string, sources: BoardSources): Promise<{ doc: BoardDoc; saved: boolean; updatedAt: Date | null }> {
  const layout = await getLayout(studioId, projectId, roomId);
  if (layout) return { doc: { aspect: layout.aspect, background: layout.background, items: fitToAspect(layout.items, layout.aspect) }, saved: true, updatedAt: layout.updatedAt };
  return { doc: defaultBoard({ title, imageIds: sources.images.map((i) => i.id), palette: sources.palette }), saved: false, updatedAt: null };
}

// Keeps only pictures that belong to this project (inspiration) or studio (products), so a board can never
// point at another studio's files.
export async function ownedRefs(studioId: string, projectId: string, doc: BoardDoc): Promise<BoardDoc> {
  const inspirationIds = [...new Set(doc.items.filter((i) => i.kind === "inspiration" && i.refId).map((i) => i.refId!))];
  const productIds = [...new Set(doc.items.filter((i) => i.kind === "product" && i.refId).map((i) => i.refId!))];
  const [okImages, okProducts] = await Promise.all([
    inspirationIds.length ? db.select({ id: inspirationItems.id }).from(inspirationItems).where(and(eq(inspirationItems.studioId, studioId), eq(inspirationItems.projectId, projectId), inArray(inspirationItems.id, inspirationIds))) : [],
    productIds.length ? db.select({ id: products.id }).from(products).where(and(eq(products.studioId, studioId), inArray(products.id, productIds))) : [],
  ]);
  const allowed = new Set([...okImages.map((r) => r.id), ...okProducts.map((r) => r.id)]);
  return { ...doc, items: doc.items.filter((i) => (i.kind === "inspiration" || i.kind === "product" ? allowed.has(i.refId ?? "") : true)) };
}
