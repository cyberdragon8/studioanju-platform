import "server-only";
import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";
import { models } from "@/lib/ai/models";
import { renderRoom, type RenderImage } from "@/lib/ai/render-room";
import { db } from "@/lib/db";
import { products, productVariants, renders, schemePieces, suppliers, type RenderReference } from "@/lib/db/schema";
import { finishesForRender } from "@/lib/finishes/queries";
import { formatDimensions } from "@/lib/format";
import { getStyleProfile } from "@/lib/inspiration/queries";
import { storeImage } from "@/lib/inspiration/store";
import { getRoom } from "@/lib/projects/queries";
import { loadSchedule, type ScheduleSlot } from "@/lib/selection/queries";
import { readPrivateFile } from "@/lib/storage";
import { startCheck } from "./checks";
import { productPicture } from "./pictures";
import { buildEditPrompt, buildRemovePrompt, buildRenderPrompt, MAX_REFERENCE_IMAGES, textThenImages, type RenderItem } from "./prompt";

// Every query takes the studio id and filters on it.

export function listRenders(studioId: string, projectId: string) {
  return db
    .select()
    .from(renders)
    // Renders of proposed schemes are shown with their schemes, not here.
    .where(and(eq(renders.studioId, studioId), eq(renders.projectId, projectId), isNull(renders.schemeId)))
    .orderBy(desc(renders.createdAt));
}

export async function getRender(studioId: string, renderId: string) {
  const rows = await db.select().from(renders).where(and(eq(renders.studioId, studioId), eq(renders.id, renderId))).limit(1);
  return rows[0] ?? null;
}

const mm = (v: number | null) => (v ? `${v} mm` : null);

// Gathers everything for a render: the room, its style profile, the products selected for it and their images,
// then asks the image model and stores the result. Runs after the designer asks for a render.
export async function generateRender(studioId: string, renderId: string) {
  const where = and(eq(renders.studioId, studioId), eq(renders.id, renderId));
  try {
    const render = await getRender(studioId, renderId);
    if (!render || render.status !== "generating") return;
    const room = await getRoom(studioId, render.projectId, render.roomId);
    if (!room) throw new Error("Room no longer exists");

    const [roomProfile, projectProfile, schedule, finishes] = await Promise.all([
      getStyleProfile(studioId, render.projectId, room.id),
      getStyleProfile(studioId, render.projectId, null),
      loadSchedule(studioId, render.projectId),
      // Finishes are a style hint. A problem reading them never stops the render.
      finishesForRender(studioId, render.projectId, room.id).catch(() => [] as string[]),
    ]);
    // A render only ever shows real products: a scheme's pieces, or the room's selections that can still be bought.
    // With none, there is nothing real to show, so no render is made.
    const chosen = render.schemeId ? await schemeItems(studioId, render.schemeId) : selectedItems(schedule.rooms.find((r) => r.id === room.id)?.slots ?? []);
    if (!render.editOfPathname && !chosen.length) {
      await db.update(renders).set({ status: "failed", error: NOTHING_TO_SHOW }).where(where);
      return;
    }
    const details = chosen.length
      ? await db
          .select({ id: products.id, materials: products.materials, colour: products.colour })
          .from(products)
          .where(and(eq(products.studioId, studioId), inArray(products.id, chosen.map((c) => c.option.productId))))
      : [];
    const detailById = new Map(details.map((d) => [d.id, d]));

    // Product pictures come from our stored copy or the supplier's site. Any that cannot be read are described in words.
    const fetched: (RenderImage | null)[] = [];
    for (const [i, { option }] of chosen.entries()) {
      fetched.push(i < MAX_REFERENCE_IMAGES || chosen[i].slot.id === render.editSlotId ? await productPicture(option) : null);
    }

    const items: RenderItem[] = chosen.map(({ slot, option }, i) => ({
      slot: slot.name,
      quantity: slot.quantity,
      productName: option.productName,
      materials: detailById.get(option.productId)?.materials ?? null,
      colour: detailById.get(option.productId)?.colour ?? null,
      sizeText: [mm(option.widthMm) && `${mm(option.widthMm)} wide`, mm(option.depthMm) && `${mm(option.depthMm)} deep`, mm(option.heightMm) && `${mm(option.heightMm)} high`].filter(Boolean).join(", ") || null,
      hasImage: Boolean(fetched[i]),
    }));

    // Every piece the picture should show, with how many of each, so the check that follows knows what to look for.
    const references: RenderReference[] = chosen.map(({ slot, option }, i) => ({ label: slot.name, productName: option.productName, supplierName: option.supplierName, variantId: option.variantId, used: Boolean(fetched[i]), quantity: slot.quantity }));

    // Changing a finished render: one item redrawn from its product picture, or things that should not be there
    // taken out. Only the finished render (and that product's picture) go to the model.
    if (render.editOfPathname && render.editOfContentType) {
      const before: RenderImage = { data: await readPrivateFile(render.editOfPathname), contentType: render.editOfContentType };
      let editPrompt: string;
      const editImages: RenderImage[] = [before];
      if (render.editSlotId) {
        const index = chosen.findIndex((c) => c.slot.id === render.editSlotId);
        if (index < 0) throw new Error("The item to change no longer has a selected product");
        editPrompt = buildEditPrompt({ roomName: room.name, item: items[index], notes: render.notes });
        if (fetched[index]) editImages.push(fetched[index]!);
      } else {
        editPrompt = buildRemovePrompt({ roomName: room.name, notes: render.notes, items });
      }
      const edited = await renderRoom(textThenImages(editPrompt, editImages.length), editImages);
      const saved = await storeImage(studioId, render.projectId, edited);
      await startCheck(studioId, renderId);
      await db.update(renders).set({ status: "ready", prompt: editPrompt, model: models.render, references, resultPathname: saved.blobPathname, resultContentType: saved.contentType, error: null }).where(where);
      return;
    }

    const { prompt, parts } = buildRenderPrompt({ roomName: room.name, roomSize: formatDimensions(room.lengthMm, room.widthMm, room.heightMm), baseKind: render.baseKind, profile: (roomProfile ?? projectProfile)?.content ?? null, items, notes: render.notes, finishes });

    const images: RenderImage[] = [];
    if (render.baseKind !== "none") {
      if (!render.basePathname || !render.baseContentType) throw new Error("Starting image is missing");
      images.push({ data: await readPrivateFile(render.basePathname), contentType: render.baseContentType });
    }
    for (const image of fetched) if (image) images.push(image);

    const picture = await renderRoom(parts, images);
    const stored = await storeImage(studioId, render.projectId, picture);
    await startCheck(studioId, renderId);
    await db.update(renders).set({ status: "ready", prompt, model: models.render, references, resultPathname: stored.blobPathname, resultContentType: stored.contentType, error: null }).where(where);
  } catch (error) {
    console.error("Render failed", renderId, error);
    await db.update(renders).set({ status: "failed", error: "The render could not be made. Try again in a moment." }).where(where);
  }
}

export const NOTHING_TO_SHOW = "This room has no products chosen yet, so there is nothing real to show. Propose schemes for the room and choose one, or select products on the Selections page.";

type RenderSource = {
  slot: { id: string; name: string; quantity: number };
  option: { productId: string; variantId?: string; productName: string; supplierName: string; imageBlobPathname: string | null; imageUrl: string | null; widthMm: number | null; depthMm: number | null; heightMm: number | null };
};

// The room's selected products that can still be bought: in stock on the supplier's site and not discontinued.
function selectedItems(slots: ScheduleSlot[]): RenderSource[] {
  return slots.flatMap((slot) => {
    const option = slot.options.find((o) => o.selected && o.available && !o.discontinued);
    return option ? [{ slot: { id: slot.id, name: slot.name, quantity: slot.quantity }, option }] : [];
  });
}

// A proposed scheme's pieces that have a product.
async function schemeItems(studioId: string, schemeId: string): Promise<RenderSource[]> {
  const rows = await db
    .select({ piece: schemePieces, product: products, supplierName: suppliers.name })
    .from(schemePieces)
    .innerJoin(productVariants, eq(schemePieces.variantId, productVariants.id))
    .innerJoin(products, eq(productVariants.productId, products.id))
    .innerJoin(suppliers, eq(products.supplierId, suppliers.id))
    .where(and(eq(schemePieces.studioId, studioId), eq(schemePieces.schemeId, schemeId)))
    .orderBy(asc(schemePieces.sortOrder));
  return rows.map(({ piece, product, supplierName }) => ({
    slot: { id: piece.id, name: piece.name, quantity: piece.quantity },
    option: { productId: product.id, variantId: piece.variantId ?? undefined, productName: product.name, supplierName, imageBlobPathname: product.imageBlobPathname, imageUrl: product.imageUrl, widthMm: product.widthMm, depthMm: product.depthMm, heightMm: product.heightMm },
  }));
}
