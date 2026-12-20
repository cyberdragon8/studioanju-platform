import "server-only";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { inspirationItems, moodboardLayouts, photoTourRooms, photoTours, presentationComments, presentationDecisions, presentationSections, products, renders, rooms, styleProfiles } from "@/lib/db/schema";
import { fitToAspect, type BoardDoc } from "@/lib/moodboards/layout";
import { loadSchedule, type ScheduleOption } from "@/lib/selection/queries";
import { loadTourView } from "@/lib/tour/queries";
import { photoTourReady } from "@/lib/tour/ready";
import type { TourView } from "@/lib/tour/view";
import { loadWalkLevels, sceneFinishes, type LevelData } from "@/lib/plans/scene-data";
import type { SceneFinish } from "@/lib/plans/scene";
import { presentationProductImageSrc } from "@/lib/catalogue/picture-address";
import { queuePictureCopies } from "@/lib/catalogue/picture-queue";
import { changeSinceApproval, type Change, type Shown } from "./summary";
import { WALKTHROUGH_KIND } from "./walkthrough";

// Builds exactly what a viewer is shown. Trade cost, supplier names, discounts and margin are never included here,
// so they cannot reach a client through this path.

export type ClientItem = {
  slotId: string;
  variantId: string;
  name: string;
  product: string;
  imageUrl: string | null;
  quantity: number;
  priceCents: number | null;
  totalCents: number | null;
  decision: Decision | null;
  // Set when the client approved a different product or price from what is shown now.
  change: Change | null;
  widthMm: number | null;
  depthMm: number | null;
  heightMm: number | null;
  materials: string | null;
  colour: string | null;
};
export type Decision = { decision: "approved" | "declined"; by: string; at: string; note: string | null; snapshot: Shown | null };
export type Comment = { id: string; author: string; fromStudio: boolean; body: string; at: string };

export type Section =
  | { id: string; kind: "note"; title: string; body: string | null; comments: Comment[]; decision: null }
  // The project's photo tour: a 360 degree picture of each finished room, served through the presentation's own
  // image route. Null when no room is finished.
  | { id: string; kind: "tour"; title: string; body: string | null; tour: TourView | null; comments: Comment[]; decision: null }
  // board is the arranged moodboard for the section's room or project, when the studio has arranged one.
  | { id: string; kind: "moodboard"; title: string; body: string | null; summary: string | null; keywords: string[]; palette: { hex: string; name: string }[]; materials: string[]; imageIds: string[]; board: { doc: BoardDoc; images: Record<string, string | null> } | null; comments: Comment[]; decision: Decision | null }
  | { id: string; kind: "render"; title: string; body: string | null; renderId: string | null; hasBefore: boolean; roomName: string | null; comments: Comment[]; decision: Decision | null }
  | { id: string; kind: "items"; title: string; body: string | null; roomName: string | null; items: ClientItem[]; totalCents: number; comments: Comment[]; decision: Decision | null }
  // A read only 3D walkthrough of the project's plans. Pieces carry names, sizes, colours and materials only.
  | { id: string; kind: "walkthrough"; title: string; body: string | null; levels: LevelData[]; finishes: SceneFinish[]; comments: Comment[]; decision: null };

export async function loadSections(studioId: string, projectId: string, presentationId: string): Promise<Section[]> {
  const sections = await db
    .select()
    .from(presentationSections)
    .where(and(eq(presentationSections.studioId, studioId), eq(presentationSections.presentationId, presentationId)))
    .orderBy(asc(presentationSections.sortOrder));
  if (!sections.length) return [];

  const tourWanted = sections.some((s) => s.kind === "tour") && (await photoTourReady());
  const [roomRows, profiles, images, renderRows, comments, decisions, schedule, layouts, tour] = await Promise.all([
    db.select({ id: rooms.id, name: rooms.name }).from(rooms).where(and(eq(rooms.studioId, studioId), eq(rooms.projectId, projectId))),
    db.select().from(styleProfiles).where(and(eq(styleProfiles.studioId, studioId), eq(styleProfiles.projectId, projectId))),
    db
      .select({ id: inspirationItems.id, roomId: inspirationItems.roomId })
      .from(inspirationItems)
      .where(and(eq(inspirationItems.studioId, studioId), eq(inspirationItems.projectId, projectId), eq(inspirationItems.onMoodboard, true), inArray(inspirationItems.source, ["link", "upload", "pinterest", "generated"])))
      .orderBy(desc(inspirationItems.createdAt)),
    db.select({ id: renders.id, status: renders.status, baseKind: renders.baseKind, basePathname: renders.basePathname }).from(renders).where(and(eq(renders.studioId, studioId), eq(renders.projectId, projectId))),
    db.select().from(presentationComments).where(and(eq(presentationComments.studioId, studioId), eq(presentationComments.presentationId, presentationId))).orderBy(asc(presentationComments.createdAt)),
    db.select().from(presentationDecisions).where(and(eq(presentationDecisions.studioId, studioId), eq(presentationDecisions.presentationId, presentationId))).orderBy(asc(presentationDecisions.createdAt)),
    sections.some((s) => s.kind === "items") ? loadSchedule(studioId, projectId) : null,
    sections.some((s) => s.kind === "moodboard") ? db.select().from(moodboardLayouts).where(and(eq(moodboardLayouts.studioId, studioId), eq(moodboardLayouts.projectId, projectId))) : [],
    tourWanted ? loadTourView(studioId, projectId, (row) => `/api/present/${presentationId}/image?panorama=${row.id}&v=${row.version}`, { products: true }) : null,
  ]);
  // A tour section added from one room's card opens in that room.
  const tourRooms =
    tour && sections.some((s) => s.kind === "tour" && s.roomId)
      ? await db
          .select({ planRoomId: photoTourRooms.planRoomId, roomId: photoTourRooms.roomId })
          .from(photoTourRooms)
          .innerJoin(photoTours, eq(photoTourRooms.tourId, photoTours.id))
          .where(and(eq(photoTourRooms.studioId, studioId), eq(photoTours.projectId, projectId)))
      : [];
  const tourFor = (roomId: string | null): TourView | null => {
    if (!tour || !roomId) return tour;
    const key = tourRooms.find((r) => r.roomId === roomId || r.planRoomId === `room:${roomId}`)?.planRoomId;
    return key && tour.rooms.some((r) => r.id === key) ? { ...tour, startId: key } : tour;
  };
  // The walkthrough, built only when the presentation has one, for a client: no product ids, pictures or prices.
  const walk = sections.some((s) => s.kind === WALKTHROUGH_KIND) ? await Promise.all([loadWalkLevels(studioId, projectId, "client"), sceneFinishes(studioId, projectId, "client")]) : null;

  // Materials and colour for the selected products, for the item details a client can open.
  const chosenIds = [...new Set((schedule?.rooms ?? []).flatMap((r) => r.slots.flatMap((slot) => slot.options.filter((o) => o.selected).map((o) => o.productId))))];
  const detailRows = chosenIds.length ? await db.select({ id: products.id, materials: products.materials, colour: products.colour }).from(products).where(and(eq(products.studioId, studioId), inArray(products.id, chosenIds))) : [];
  const details = new Map(detailRows.map((d) => [d.id, d]));

  // The latest decision for each section and each item wins.
  const latest = new Map<string, Decision>();
  for (const d of decisions) {
    const snapshot = d.variantId ? { variantId: d.variantId, product: d.productName, priceCents: d.clientPriceCents } : null;
    latest.set(`${d.sectionId}:${d.slotId ?? ""}`, { decision: d.decision, by: d.decidedByName, at: d.createdAt.toISOString(), note: d.note, snapshot });
  }
  const roomName = (id: string | null) => roomRows.find((r) => r.id === id)?.name ?? null;

  // Where each picture on an arranged board loads from. Only images the image route will agree to serve get an address.
  const boardProductIds = [...new Set(layouts.flatMap((l) => l.items.filter((i) => i.kind === "product" && i.refId).map((i) => i.refId!)))];
  const boardProducts = boardProductIds.length ? await db.select({ id: products.id, imageBlobPathname: products.imageBlobPathname }).from(products).where(and(eq(products.studioId, studioId), inArray(products.id, boardProductIds))) : [];
  // Pictures not copied yet show a plain placeholder and are queued for copying.
  queuePictureCopies(studioId, [...boardProducts, ...(schedule?.rooms ?? []).flatMap((r) => r.slots.flatMap((slot) => slot.options.filter((o) => o.selected).map((o) => ({ id: o.productId, imageBlobPathname: o.imageBlobPathname }))))]);
  const boardImages = (items: BoardDoc["items"], roomId: string | null) => {
    const out: Record<string, string | null> = {};
    for (const item of items) {
      if (!item.refId) continue;
      if (item.kind === "inspiration") {
        const image = images.find((i) => i.id === item.refId);
        out[item.refId] = image && (!roomId || image.roomId === roomId) ? `/api/present/${presentationId}/image?image=${item.refId}` : null;
      } else if (item.kind === "product") {
        const product = boardProducts.find((p) => p.id === item.refId);
        out[item.refId] = product ? presentationProductImageSrc(presentationId, product) : null;
      }
    }
    return out;
  };

  return sections.map((s): Section => {
    const base = {
      id: s.id,
      title: s.title,
      body: s.body,
      comments: comments.filter((c) => c.sectionId === s.id).map((c) => ({ id: c.id, author: c.authorName, fromStudio: c.fromStudio === "yes", body: c.body, at: c.createdAt.toISOString() })),
    };
    const decision = latest.get(`${s.id}:`) ?? null;

    if (s.kind === "moodboard") {
      const profile = (profiles.find((p) => p.roomId === s.roomId) ?? profiles.find((p) => p.roomId === null))?.content ?? null;
      const layout = layouts.find((l) => l.roomId === s.roomId);
      const board = layout ? { doc: { aspect: layout.aspect, background: layout.background, items: fitToAspect(layout.items, layout.aspect) }, images: boardImages(layout.items, s.roomId) } : null;
      return { ...base, kind: "moodboard", summary: profile?.summary ?? null, keywords: profile?.keywords ?? [], palette: profile?.palette ?? [], materials: profile?.materials ?? [], imageIds: images.filter((i) => !s.roomId || i.roomId === s.roomId).slice(0, 12).map((i) => i.id), board, decision };
    }
    if (s.kind === "render") {
      const ready = renderRows.find((r) => r.id === s.renderId && r.status === "ready");
      return { ...base, kind: "render", renderId: ready?.id ?? null, hasBefore: Boolean(ready && hasBeforePhoto(ready)), roomName: roomName(s.roomId), decision };
    }
    if (s.kind === "items") {
      const room = schedule?.rooms.find((r) => r.id === s.roomId);
      const items: ClientItem[] = (room?.slots ?? []).flatMap((slot) => {
        const chosen = slot.options.find((o) => o.selected);
        if (!chosen) return [];
        const price = chosen.figures.sellCents;
        const decision = latest.get(`${s.id}:${slot.id}`) ?? null;
        const product = productLabel(chosen);
        const more = details.get(chosen.productId);
        return [
          {
            slotId: slot.id,
            variantId: chosen.variantId,
            name: slot.name,
            product,
            // Only our stored copy, never the supplier's address, so the supplier's site never sees the client.
            imageUrl: presentationProductImageSrc(presentationId, { id: chosen.productId, imageBlobPathname: chosen.imageBlobPathname }),
            quantity: slot.quantity,
            priceCents: price,
            totalCents: price == null ? null : price * slot.quantity,
            decision,
            change: changeSinceApproval(decision, { variantId: chosen.variantId, product, priceCents: price }),
            widthMm: chosen.widthMm,
            depthMm: chosen.depthMm,
            heightMm: chosen.heightMm,
            materials: more?.materials ?? null,
            colour: more?.colour ?? null,
          },
        ];
      });
      return { ...base, kind: "items", roomName: roomName(s.roomId), items, totalCents: items.reduce((sum, i) => sum + (i.totalCents ?? 0), 0), decision };
    }
    if (s.kind === "tour") return { ...base, kind: "tour", tour: tourFor(s.roomId), decision: null };
    if (s.kind === WALKTHROUGH_KIND) return { ...base, kind: "walkthrough", levels: walk?.[0].levels ?? [], finishes: walk?.[1] ?? [], decision: null };
    return { ...base, kind: "note", decision: null };
  });
}

// How an item is named to the client: the product, and the variant unless it is the only one.
export const productLabel = (o: Pick<ScheduleOption, "productName" | "variantName">) => (o.variantName === "Standard" ? o.productName : `${o.productName}, ${o.variantName}`);

// Only a photo of the room as it is now is offered as the before view. A view from the 3D plan is not a before photo.
const hasBeforePhoto = (r: { baseKind: string; basePathname: string | null }) => r.baseKind === "photo" && Boolean(r.basePathname);

// What each slot in the project currently shows a client: the selected product and its price to the client.
// Used to record exactly what a client approved.
export async function shownItems(studioId: string, projectId: string): Promise<Map<string, { roomId: string; variantId: string; productId: string; product: string; priceCents: number | null }>> {
  const schedule = await loadSchedule(studioId, projectId);
  const shown = new Map<string, { roomId: string; variantId: string; productId: string; product: string; priceCents: number | null }>();
  for (const room of schedule.rooms) {
    for (const slot of room.slots) {
      const chosen = slot.options.find((o) => o.selected);
      if (chosen) shown.set(slot.id, { roomId: room.id, variantId: chosen.variantId, productId: chosen.productId, product: productLabel(chosen), priceCents: chosen.figures.sellCents });
    }
  }
  return shown;
}

// A product picture in a presentation: its large 2400 pixel WebP copy, sharp on a big screen or a TV at a fraction
// of the original's size, or the original until that copy is made.
const presentedPicture = (pathname: string, contentType: string, large: string | null | undefined) => (large ? { pathname: large, contentType: "image/webp" } : { pathname, contentType });

// Used by the image route: is this stored image part of what the presentation shows?
export async function imageBelongs(studioId: string, projectId: string, presentationId: string, kind: "render" | "before" | "inspiration" | "product" | "panorama", id: string): Promise<{ pathname: string; contentType: string } | null> {
  if (kind === "panorama") {
    // A room of the project's photo tour, when the presentation includes the tour.
    if (!(await photoTourReady())) return null;
    const [section] = await db
      .select({ id: presentationSections.id })
      .from(presentationSections)
      .where(and(eq(presentationSections.studioId, studioId), eq(presentationSections.presentationId, presentationId), eq(presentationSections.kind, "tour")))
      .limit(1);
    if (!section) return null;
    const [row] = await db
      .select({ pathname: photoTourRooms.resultPathname })
      .from(photoTourRooms)
      .innerJoin(photoTours, eq(photoTourRooms.tourId, photoTours.id))
      .where(and(eq(photoTourRooms.studioId, studioId), eq(photoTourRooms.id, id), eq(photoTours.projectId, projectId)))
      .limit(1);
    return row?.pathname ? { pathname: row.pathname, contentType: "image/jpeg" } : null;
  }
  const sections = await db
    .select({ kind: presentationSections.kind, renderId: presentationSections.renderId, roomId: presentationSections.roomId })
    .from(presentationSections)
    .where(and(eq(presentationSections.studioId, studioId), eq(presentationSections.presentationId, presentationId)));
  if (kind === "render") {
    if (!sections.some((s) => s.kind === "render" && s.renderId === id)) return null;
    const [row] = await db.select().from(renders).where(and(eq(renders.studioId, studioId), eq(renders.projectId, projectId), eq(renders.id, id))).limit(1);
    // The large resized copy when it has been made: sharp on any screen and far lighter than the 4K original.
    return row?.status === "ready" && row.resultPathname && row.resultContentType ? presentedPicture(row.resultPathname, row.resultContentType, row.largePathname) : null;
  }
  if (kind === "before") {
    // The photo a render was made from, shown beside it as the before view.
    if (!sections.some((s) => s.kind === "render" && s.renderId === id)) return null;
    const [row] = await db.select().from(renders).where(and(eq(renders.studioId, studioId), eq(renders.projectId, projectId), eq(renders.id, id))).limit(1);
    return row?.status === "ready" && hasBeforePhoto(row) && row.basePathname ? { pathname: row.basePathname, contentType: row.baseContentType ?? "image/jpeg" } : null;
  }
  if (kind === "product") {
    // A product placed on an arranged moodboard that this presentation shows.
    const boardScopes = sections.filter((s) => s.kind === "moodboard").map((s) => s.roomId);
    if (boardScopes.length) {
      const layouts = await db.select({ roomId: moodboardLayouts.roomId, items: moodboardLayouts.items }).from(moodboardLayouts).where(and(eq(moodboardLayouts.studioId, studioId), eq(moodboardLayouts.projectId, projectId)));
      const onBoard = layouts.some((l) => boardScopes.includes(l.roomId) && l.items.some((i) => i.kind === "product" && i.refId === id));
      if (onBoard) {
        const [row] = await db.select({ pathname: products.imageBlobPathname, contentType: products.imageContentType, large: products.imageLargePathname }).from(products).where(and(eq(products.studioId, studioId), eq(products.id, id))).limit(1);
        if (row?.pathname && row.contentType) return presentedPicture(row.pathname, row.contentType, row.large);
      }
    }
    // Only a product that is the selected choice in a room this presentation shows.
    const rooms = new Set(sections.filter((s) => s.kind === "items").map((s) => s.roomId));
    if (!rooms.size) return null;
    const schedule = await loadSchedule(studioId, projectId);
    for (const room of schedule.rooms) {
      if (!rooms.has(room.id)) continue;
      for (const slot of room.slots) {
        const chosen = slot.options.find((o) => o.selected);
        if (chosen?.productId === id && chosen.imageBlobPathname && chosen.imageContentType) return presentedPicture(chosen.imageBlobPathname, chosen.imageContentType, chosen.imageLargePathname);
      }
    }
    return null;
  }
  const boards = sections.filter((s) => s.kind === "moodboard");
  if (!boards.length) return null;
  const [item] = await db
    .select()
    .from(inspirationItems)
    .where(and(eq(inspirationItems.studioId, studioId), eq(inspirationItems.projectId, projectId), eq(inspirationItems.id, id)))
    .limit(1);
  // Room photos and images taken off the moodboard are never shown to clients.
  if (!item || !item.onMoodboard || item.source === "photo") return null;
  if (!boards.some((b) => !b.roomId || b.roomId === item.roomId)) return null;
  return { pathname: item.blobPathname, contentType: item.contentType };
}
