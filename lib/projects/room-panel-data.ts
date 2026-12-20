import "server-only";
import { and, desc, eq, inArray } from "drizzle-orm";
import { productImageSrc } from "@/lib/catalogue/upsert";
import { db } from "@/lib/db";
import { inspirationItems, renders } from "@/lib/db/schema";
import type { ScheduleRoom } from "@/lib/selection/queries";

/** What the open room panel on Rooms shows: chosen products, and the latest renders and inspiration. */
export type RoomPanel = {
  products: { id: string; name: string; priceCents: number | null; thumb: string | null }[];
  chosen: number;
  items: number;
  renders: string[];
  inspiration: string[];
};

const perRoom = 3;
const productsShown = 6;

export async function loadRoomPanels(studioId: string, projectId: string, rooms: ScheduleRoom[]): Promise<Map<string, RoomPanel>> {
  const ids = rooms.map((r) => r.id);
  const [shots, pins] = ids.length
    ? await Promise.all([
        db
          .select({ id: renders.id, roomId: renders.roomId })
          .from(renders)
          .where(and(eq(renders.studioId, studioId), eq(renders.projectId, projectId), eq(renders.status, "ready"), inArray(renders.roomId, ids)))
          .orderBy(desc(renders.createdAt))
          .limit(300),
        db
          .select({ id: inspirationItems.id, roomId: inspirationItems.roomId })
          .from(inspirationItems)
          .where(and(eq(inspirationItems.studioId, studioId), eq(inspirationItems.projectId, projectId), inArray(inspirationItems.roomId, ids)))
          .orderBy(desc(inspirationItems.createdAt))
          .limit(300),
      ])
    : [[], []];

  return new Map(
    rooms.map((room) => {
      const chosen = room.slots.flatMap((slot) => {
        const option = slot.options.find((o) => o.selected);
        return option ? [{ id: slot.id, name: option.productName, priceCents: option.figures.sellCents, thumb: productImageSrc({ id: option.productId, imageUrl: option.imageUrl, imageBlobPathname: option.imageBlobPathname }) }] : [];
      });
      return [
        room.id,
        {
          products: chosen.slice(0, productsShown),
          chosen: chosen.length,
          items: room.slots.length,
          renders: shots.filter((s) => s.roomId === room.id).slice(0, perRoom).map((s) => `/api/renders/${s.id}/image`),
          inspiration: pins.filter((p) => p.roomId === room.id).slice(0, perRoom).map((p) => `/api/inspiration/${p.id}/image`),
        },
      ];
    }),
  );
}
