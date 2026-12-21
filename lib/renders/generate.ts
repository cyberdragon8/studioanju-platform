import "server-only";
import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";
import { models } from "@/lib/ai/models";
import { put } from "@vercel/blob";
import { randomUUID } from "node:crypto";
import { renderRoom, type RenderImage } from "@/lib/ai/render-room";
import { tryStoreVariants } from "@/lib/catalogue/picture-store";
import { productTypeName } from "@/lib/catalogue/product-types";
import { sniffImage } from "@/lib/inspiration/image-type";
import { db } from "@/lib/db";
import { products, productVariants, renders, schemePieces, suppliers, type RenderReference } from "@/lib/db/schema";
import { finishesForRender } from "@/lib/finishes/queries";
import { formatDimensions } from "@/lib/format";
import { getStyleProfile } from "@/lib/inspiration/queries";
import { removeStoredFile } from "@/lib/inspiration/store";
import { getRoom } from "@/lib/projects/queries";
import { loadSchedule, type ScheduleSlot } from "@/lib/selection/queries";
import { projectPrefix, readPrivateFile } from "@/lib/storage";
import { startCheck } from "./checks";
import { inputCopy, referencePicture } from "./pictures";
import { buildEditPrompt, buildRemovePrompt, buildRenderPrompt, MAX_REFERENCE_IMAGES, textThenImages, type RenderItem } from "./prompt";
import { aspectRatioOf, directionLines, startOf } from "./studio";
import { safeError } from "@/lib/log/safe-error";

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

/**
 * Stores a finished render at full size in the project's folder, then its resized WebP copies for the page. The
 * copies never stop a render: without them the page shows the original.
 */
async function storeRender(studioId: string, projectId: string, bytes: Buffer) {
  const type = sniffImage(bytes);
  if (!type) throw new Error("The image model returned something that is not a picture");
  const pathname = `${projectPrefix(studioId, projectId)}renders/${randomUUID()}.${type.extension}`;
  await put(pathname, bytes, { access: "private", contentType: type.contentType, addRandomSuffix: false });
  const variants = await tryStoreVariants(studioId, bytes);
  return {
    resultPathname: pathname,
    resultContentType: type.contentType,
    thumbPathname: variants?.thumb ?? null,
    mediumPathname: variants?.medium ?? null,
    largePathname: variants?.large ?? null,
    width: variants?.width ?? null,
    height: variants?.height ?? null,
    blur: variants?.blur ?? null,
  };
}

// Gathers everything for a render: the room, its style profile, the products chosen for it (less any left out, plus
// any added for this render) and their stored pictures, then asks the image model and stores the result. Runs after
// the designer asks for a render. A render cancelled while it runs is left cancelled.
export async function generateRender(studioId: string, renderId: string) {
  const where = and(eq(renders.studioId, studioId), eq(renders.id, renderId));
  const stillGenerating = and(where, eq(renders.status, "generating"));
  try {
    const render = await getRender(studioId, renderId);
    if (!render || render.status !== "generating") return;
    const room = await getRoom(studioId, render.projectId, render.roomId);
    if (!room) throw new Error("Room no longer exists");
    const settings = render.settings ?? null;

    const [roomProfile, projectProfile, schedule, finishes] = await Promise.all([
      getStyleProfile(studioId, render.projectId, room.id),
      getStyleProfile(studioId, render.projectId, null),
      loadSchedule(studioId, render.projectId),
      // Finishes are a style hint. A problem reading them never stops the render.
      finishesForRender(studioId, render.projectId, room.id).catch(() => [] as string[]),
    ]);
    // A render only ever shows real products: a scheme's pieces, or the room's selections that can still be bought,
    // less any the designer left out, plus any real products added for this render. With none, nothing is made.
    const excluded = new Set(settings?.excluded ?? []);
    const base = render.schemeId ? await schemeItems(studioId, render.schemeId) : selectedItems(schedule.rooms.find((r) => r.id === room.id)?.slots ?? []).filter((c) => !excluded.has(c.slot.id));
    const extras = settings?.extras?.length ? await extraItems(studioId, settings.extras) : [];
    const seen = new Set<string>();
    const chosen = [...base, ...extras].filter((c) => {
      const key = c.option.variantId ?? c.option.productId;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    if (!render.editOfPathname && !chosen.length) {
      await db.update(renders).set({ status: "failed", error: NOTHING_TO_SHOW }).where(stillGenerating);
      return;
    }
    const swapTo = render.editOfPathname && settings?.swap ? (await extraItems(studioId, [settings.swap.toVariantId]))[0] : undefined;
    const detailIds = [...chosen, ...(swapTo ? [swapTo] : [])].map((c) => c.option.productId);
    const details = detailIds.length
      ? await db
          .select({ id: products.id, materials: products.materials, colour: products.colour })
          .from(products)
          .where(and(eq(products.studioId, studioId), inArray(products.id, detailIds)))
      : [];
    const detailById = new Map(details.map((d) => [d.id, d]));
    const toItem = ({ slot, option }: RenderSource, hasImage: boolean): RenderItem => ({
      slot: slot.name,
      quantity: slot.quantity,
      productName: option.productName,
      materials: detailById.get(option.productId)?.materials ?? null,
      colour: detailById.get(option.productId)?.colour ?? null,
      sizeText: [mm(option.widthMm) && `${mm(option.widthMm)} wide`, mm(option.depthMm) && `${mm(option.depthMm)} deep`, mm(option.heightMm) && `${mm(option.heightMm)} high`].filter(Boolean).join(", ") || null,
      hasImage,
    });

    // Product pictures come from the studio's own stored copies only (the large resized copy first). Any without one
    // is described in words.
    const fetched: (RenderImage | null)[] = [];
    for (const [i, { option }] of chosen.entries()) {
      const picture = i < MAX_REFERENCE_IMAGES || chosen[i].slot.id === render.editSlotId ? await referencePicture(option) : null;
      fetched.push(picture ? await inputCopy(picture) : null);
    }
    const items: RenderItem[] = chosen.map((c, i) => toItem(c, Boolean(fetched[i])));

    // Every piece the picture should show, with how many of each, so the check that follows knows what to look for.
    let references: RenderReference[] = chosen.map(({ slot, option }, i) => ({ label: slot.name, productName: option.productName, supplierName: option.supplierName, variantId: option.variantId, used: Boolean(fetched[i]), quantity: slot.quantity }));

    // Changing a finished render: one item redrawn from its product picture, one product swapped for another, or
    // things that should not be there taken out. Only the finished render (and that product's picture) go to the model.
    if (render.editOfPathname && render.editOfContentType) {
      const before: RenderImage = await inputCopy({ data: await readPrivateFile(render.editOfPathname), contentType: render.editOfContentType });
      let editPrompt: string;
      const editImages: RenderImage[] = [before];
      if (settings?.swap) {
        if (!swapTo) throw new Error("The new product is no longer in the catalogue");
        const picture = await referencePicture(swapTo.option);
        const previous = render.references.find((r) => r.label === settings.swap!.label);
        const item = { ...toItem({ ...swapTo, slot: { ...swapTo.slot, name: settings.swap.label, quantity: previous?.quantity ?? 1 } }, Boolean(picture)) };
        editPrompt = buildEditPrompt({ roomName: room.name, item, notes: render.notes });
        if (picture) editImages.push(await inputCopy(picture));
        // The references were copied from the render being changed, with this one product swapped in.
        if (render.references.length) references = render.references.map((r) => (r.label === settings.swap!.label ? { ...r, used: Boolean(picture) } : r));
      } else if (render.editSlotId) {
        const index = chosen.findIndex((c) => c.slot.id === render.editSlotId);
        if (index < 0) throw new Error("The item to change no longer has a selected product");
        editPrompt = buildEditPrompt({ roomName: room.name, item: items[index], notes: render.notes });
        if (fetched[index]) editImages.push(fetched[index]!);
      } else {
        editPrompt = buildRemovePrompt({ roomName: room.name, notes: render.notes, items });
      }
      const edited = await renderRoom(textThenImages(editPrompt, editImages.length), editImages, { imageSize: "4K" });
      await finish(studioId, render.projectId, stillGenerating, renderId, edited, { prompt: editPrompt, references });
      return;
    }

    const start = startOf(render);
    const promptKind = start === "site" || start === "photo" ? "photo" : start;
    const { prompt, parts } = buildRenderPrompt({
      roomName: room.name,
      roomSize: formatDimensions(room.lengthMm, room.widthMm, room.heightMm),
      baseKind: promptKind,
      profile: (roomProfile ?? projectProfile)?.content ?? null,
      items,
      notes: render.notes,
      finishes,
      direction: settings ? directionLines({ start, light: settings.light, camera: settings.camera, aspect: settings.aspect, styleWords: settings.styleWords }) : undefined,
    });

    const images: RenderImage[] = [];
    if (promptKind !== "none") {
      if (!render.basePathname || !render.baseContentType) throw new Error("Starting image is missing");
      images.push(await inputCopy({ data: await readPrivateFile(render.basePathname), contentType: render.baseContentType }));
    }
    for (const image of fetched) if (image) images.push(image);

    const picture = await renderRoom(parts, images, { imageSize: "4K", ...(settings ? { aspectRatio: aspectRatioOf(settings.aspect) } : {}) });
    await finish(studioId, render.projectId, stillGenerating, renderId, picture, { prompt, references });
  } catch (error) {
    console.error("Render failed", renderId, safeError(error));
    await db.update(renders).set({ status: "failed", error: "The render could not be made. Try again in a moment." }).where(stillGenerating);
  }
}

// Stores the picture and marks the render ready, unless it was cancelled meanwhile, when the picture is thrown away.
async function finish(studioId: string, projectId: string, stillGenerating: ReturnType<typeof and>, renderId: string, result: { image: Buffer; costUsd: number | null }, values: { prompt: string; references: RenderReference[] }) {
  const stored = await storeRender(studioId, projectId, result.image);
  await startCheck(studioId, renderId);
  const updated = await db
    .update(renders)
    .set({ status: "ready", prompt: values.prompt, model: models.render, references: values.references, ...stored, costUsd: result.costUsd == null ? null : result.costUsd.toFixed(4), error: null })
    .where(stillGenerating)
    .returning({ id: renders.id });
  if (!updated.length) await removeStoredFile(stored.resultPathname);
}

export const NOTHING_TO_SHOW = "This room has no products chosen yet, so there is nothing real to show. Propose schemes for the room and choose one, or select products on the Selections page.";

type RenderSource = {
  slot: { id: string; name: string; quantity: number };
  option: {
    productId: string;
    variantId?: string;
    productName: string;
    supplierName: string;
    imageBlobPathname: string | null;
    imageMediumPathname?: string | null;
    imageLargePathname?: string | null;
    imageUrl: string | null;
    widthMm: number | null;
    depthMm: number | null;
    heightMm: number | null;
  };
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
    option: { productId: product.id, variantId: piece.variantId ?? undefined, productName: product.name, supplierName, imageBlobPathname: product.imageBlobPathname, imageMediumPathname: product.imageMediumPathname, imageLargePathname: product.imageLargePathname, imageUrl: product.imageUrl, widthMm: product.widthMm, depthMm: product.depthMm, heightMm: product.heightMm },
  }));
}

// Products added to one render only (by product option), one of each, named by their kind of piece.
async function extraItems(studioId: string, variantIds: string[]): Promise<RenderSource[]> {
  if (!variantIds.length) return [];
  const rows = await db
    .select({ variantId: productVariants.id, product: products, supplierName: suppliers.name })
    .from(productVariants)
    .innerJoin(products, eq(productVariants.productId, products.id))
    .innerJoin(suppliers, eq(products.supplierId, suppliers.id))
    .where(and(eq(productVariants.studioId, studioId), inArray(productVariants.id, variantIds)));
  const byId = new Map(rows.map((r) => [r.variantId, r]));
  return variantIds.flatMap((id) => {
    const row = byId.get(id);
    if (!row) return [];
    const { product, supplierName } = row;
    const kind = product.productType ? productTypeName(product.productType) : null;
    const name = kind && kind !== "Other" && kind !== "Not Yet Described" ? kind : (product.category ?? product.name);
    return [
      {
        slot: { id, name, quantity: 1 },
        option: { productId: product.id, variantId: id, productName: product.name, supplierName, imageBlobPathname: product.imageBlobPathname, imageMediumPathname: product.imageMediumPathname, imageLargePathname: product.imageLargePathname, imageUrl: product.imageUrl, widthMm: product.widthMm, depthMm: product.depthMm, heightMm: product.heightMm },
      },
    ];
  });
}
