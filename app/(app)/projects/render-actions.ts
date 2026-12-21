"use server";

import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray, isNotNull } from "drizzle-orm";
import { z } from "zod";
import { requirePermission, type StudioContext } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { audit } from "@/lib/db/audit";
import { floorPlans, presentations, products, productVariants, renders, schemePieces, suppliers } from "@/lib/db/schema";
import { sniffImage } from "@/lib/inspiration/image-type";
import { getInspirationItem } from "@/lib/inspiration/queries";
import { removeStoredFile } from "@/lib/inspiration/store";
import { listingsReady } from "@/lib/listings/ready";
import { getSitePhoto } from "@/lib/listings/store";
import { getProject, getRoom } from "@/lib/projects/queries";
import { loadSchedule } from "@/lib/selection/queries";
import { jobs } from "@/lib/jobs/start";
import { extrasNote, redrawNote } from "@/lib/renders/check-rules";
import { loadCheck } from "@/lib/renders/checks";
import { getRender, NOTHING_TO_SHOW } from "@/lib/renders/generate";
import { productPicture as shownProductPicture } from "@/lib/catalogue/picture-src";
import { findCandidates } from "@/lib/selection/queries";
import { matchProducts } from "@/lib/catalogue/match";
import { formatMoney } from "@/lib/pricing/money";
import { addSection } from "./presentation-actions";
import { baseKindOf, CANCELLED, MAX_VARIATIONS, startOf, type RenderSettings, type RenderStart } from "@/lib/renders/studio";
import { projectPrefix, readPrivateFile } from "@/lib/storage";
import { safeError } from "@/lib/log/safe-error";

const fail = (formError: string) => ({ ok: false as const, formError });
const missing = fail("That project, room or render no longer exists.");
const uuid = z.uuid();
const notes = z.string().trim().max(1000, "Keep the notes under 1,000 characters");
const log = (ctx: StudioContext, action: string, renderId: string, projectId: string) => audit({ studioId: ctx.studio.id, userId: ctx.user.id, action, targetType: "render", targetId: renderId, meta: { projectId } });

const ids = z.array(z.uuid()).max(60);

const createSchema = z.object({
  roomId: z.uuid("Choose a room"),
  notes,
  base: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("none") }),
    // A photo of the room already uploaded under Inspiration.
    z.object({ kind: z.literal("photo"), itemId: z.uuid("Choose a photo") }),
    // A site photo of the room, such as one from the property listing.
    z.object({ kind: z.literal("site"), photoId: z.uuid("Choose a photo") }),
    // A view captured from the 3D plan and uploaded to the project's folder.
    z.object({ kind: z.literal("view"), pathname: z.string().min(1).max(600) }),
    // A 3D view captured before, kept with the render it started.
    z.object({ kind: z.literal("savedView"), renderId: z.uuid("Choose a 3D view") }),
    // An uploaded floor plan picture, rendered from inside the room.
    z.object({ kind: z.literal("plan"), planId: z.uuid("Choose a floor plan") }),
    // An inspiration picture, for its mood only.
    z.object({ kind: z.literal("inspiration"), itemId: z.uuid("Choose an inspiration picture") }),
    // A finished render, to refine it.
    z.object({ kind: z.literal("render"), renderId: z.uuid("Choose a render") }),
  ]),
  variations: z.number().int().min(1).max(MAX_VARIATIONS).default(1),
  settings: z
    .object({
      aspect: z.enum(["landscape", "portrait", "square", "wide"]),
      light: z.enum(["morning", "midday", "golden", "evening"]),
      camera: z.enum(["eye", "corner", "detail"]),
      styleWords: z.array(z.string().trim().min(1).max(40)).max(12),
      excluded: ids,
      extras: ids,
    })
    .optional(),
});

async function scope(projectId: string) {
  const ctx = await requirePermission("projects.manage");
  const found = uuid.safeParse(projectId).success ? await getProject(ctx.studio.id, projectId) : null;
  return found ? { ctx, project: found.project } : null;
}

// A render only shows real products, so a room needs at least one chosen product that can still be bought, less any
// left out, or a real product added for this render.
async function hasProducts(ctx: StudioContext, projectId: string, roomId: string, excluded: string[] = [], extras = 0) {
  if (extras > 0) return true;
  const room = (await loadSchedule(ctx.studio.id, projectId)).rooms.find((r) => r.id === roomId);
  return Boolean(room?.slots.some((slot) => !excluded.includes(slot.id) && slot.options.some((o) => o.selected && o.available && !o.discontinued)));
}

// Up to four renders of one room can be made at once (variations run side by side). True when adding more would pass that.
async function busy(ctx: StudioContext, roomId: string, adding = 1) {
  const rows = await db
    .select({ id: renders.id, createdAt: renders.createdAt })
    .from(renders)
    .where(and(eq(renders.studioId, ctx.studio.id), eq(renders.roomId, roomId), eq(renders.status, "generating")))
    .limit(20);
  // A render that has been going for more than ten minutes has stopped. Close it so it does not block new ones.
  const stale = rows.filter((r) => Date.now() - r.createdAt.getTime() > 10 * 60 * 1000);
  for (const r of stale) await db.update(renders).set({ status: "failed", error: "This render stopped responding. Try again." }).where(eq(renders.id, r.id));
  return rows.length - stale.length + adding > MAX_VARIATIONS;
}
const busyMessage = "This room already has renders being made. Wait for them to finish, or cancel one.";

// Where a render's starting picture comes from, checked against the project. Null with a message when it cannot be used.
async function startingPicture(ctx: StudioContext, projectId: string, base: z.infer<typeof createSchema>["base"]): Promise<{ start: RenderStart; startId: string | null; pathname: string | null; contentType: string | null } | { refused: string }> {
  const gone = { refused: "That picture is no longer available. Choose another." };
  switch (base.kind) {
    case "none":
      return { start: "none", startId: null, pathname: null, contentType: null };
    case "photo": {
      const item = await getInspirationItem(ctx.studio.id, base.itemId);
      if (!item || item.projectId !== projectId || item.source !== "photo") return gone;
      return { start: "photo", startId: item.id, pathname: item.blobPathname, contentType: item.contentType };
    }
    case "inspiration": {
      const item = await getInspirationItem(ctx.studio.id, base.itemId);
      if (!item || item.projectId !== projectId || item.contentType === "image/gif") return gone;
      return { start: "inspiration", startId: item.id, pathname: item.blobPathname, contentType: item.contentType };
    }
    case "site": {
      const photo = (await listingsReady()) ? await getSitePhoto(ctx.studio.id, base.photoId) : null;
      if (!photo || photo.projectId !== projectId) return gone;
      return { start: "site", startId: photo.id, pathname: photo.blobPathname, contentType: photo.contentType };
    }
    case "view": {
      const fail = { refused: "That view could not be saved. Try again." };
      if (!base.pathname.startsWith(projectPrefix(ctx.studio.id, projectId)) || base.pathname.includes("..")) return fail;
      const bytes = await readPrivateFile(base.pathname).catch(() => null);
      const type = bytes ? sniffImage(bytes) : null;
      if (!bytes || !type || type.contentType === "image/gif") {
        await removeStoredFile(base.pathname);
        return fail;
      }
      return { start: "view", startId: null, pathname: base.pathname, contentType: type.contentType };
    }
    case "savedView": {
      const earlier = await getRender(ctx.studio.id, base.renderId);
      if (!earlier || earlier.projectId !== projectId || startOf(earlier) !== "view" || !earlier.basePathname || !earlier.baseContentType) return gone;
      return { start: "view", startId: earlier.id, pathname: earlier.basePathname, contentType: earlier.baseContentType };
    }
    case "plan": {
      const [plan] = await db.select().from(floorPlans).where(and(eq(floorPlans.studioId, ctx.studio.id), eq(floorPlans.id, base.planId))).limit(1);
      if (!plan || plan.projectId !== projectId || !plan.sourcePathname || !plan.sourceContentType?.startsWith("image/") || plan.sourceContentType === "image/gif") return { refused: "That floor plan has no picture to start from. Choose another." };
      return { start: "plan", startId: plan.id, pathname: plan.sourcePathname, contentType: plan.sourceContentType };
    }
    case "render": {
      const earlier = await getRender(ctx.studio.id, base.renderId);
      if (!earlier || earlier.projectId !== projectId || earlier.status !== "ready" || !earlier.resultPathname || !earlier.resultContentType) return { refused: "Only a finished render can be refined." };
      return { start: "render", startId: earlier.id, pathname: earlier.resultPathname, contentType: earlier.resultContentType };
    }
  }
}

export async function createRender(projectId: string, input: unknown) {
  const parsed = createSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, fieldErrors: z.flattenError(parsed.error).fieldErrors as Record<string, string[] | undefined> };
  const s = await scope(projectId);
  const room = s ? await getRoom(s.ctx.studio.id, projectId, parsed.data.roomId) : null;
  if (!s || !room) return missing;
  const chosen = parsed.data.settings;
  // Products added for this render must be in the studio's catalogue.
  const extras = chosen?.extras.length
    ? (await db.select({ id: productVariants.id }).from(productVariants).where(and(eq(productVariants.studioId, s.ctx.studio.id), inArray(productVariants.id, chosen.extras)))).map((v) => v.id)
    : [];
  if (!(await hasProducts(s.ctx, projectId, room.id, chosen?.excluded ?? [], extras.length))) return fail(NOTHING_TO_SHOW);
  const count = parsed.data.variations;
  if (await busy(s.ctx, room.id, count)) return fail(busyMessage);

  const picture = await startingPicture(s.ctx, projectId, parsed.data.base);
  if ("refused" in picture) return fail(picture.refused);

  const batchId = count > 1 ? randomUUID() : null;
  const settingsFor = (variation: number): RenderSettings | null =>
    chosen
      ? { start: picture.start, startId: picture.startId, aspect: chosen.aspect, light: chosen.light, camera: chosen.camera, styleWords: chosen.styleWords, excluded: chosen.excluded, extras, batchId, variation, variations: count }
      : picture.start === "view" || picture.start === "site" || picture.start === "photo" || picture.start === "none"
        ? null
        : { start: picture.start, startId: picture.startId, aspect: "landscape", light: "midday", camera: "eye", styleWords: [], excluded: [], extras: [] };
  const refined = picture.start === "render" ? await getRender(s.ctx.studio.id, picture.startId!) : null;

  const rows = await db
    .insert(renders)
    .values(
      Array.from({ length: count }, (_, i) => ({
        studioId: s.ctx.studio.id,
        projectId,
        roomId: room.id,
        baseKind: baseKindOf(picture.start),
        basePathname: picture.pathname,
        baseContentType: picture.contentType,
        notes: parsed.data.notes || null,
        settings: settingsFor(i + 1),
        parentId: refined ? (refined.parentId ?? refined.id) : null,
        createdBy: s.ctx.user.id,
      })),
    )
    .returning({ id: renders.id });
  for (const row of rows) {
    await log(s.ctx, "render.requested", row.id, projectId);
    await jobs.render(s.ctx.studio.id, row.id);
  }
  return { ok: true as const, renderId: rows[0].id, renderIds: rows.map((r) => r.id) };
}

// Stops a render that is still being made. It shows as cancelled, and its picture is thrown away if it arrives.
export async function cancelRender(projectId: string, renderId: string) {
  const s = await scope(projectId);
  const render = s && uuid.safeParse(renderId).success ? await getRender(s.ctx.studio.id, renderId) : null;
  if (!s || !render || render.projectId !== projectId) return missing;
  if (render.status !== "generating") return fail("This render has already finished.");
  await db.update(renders).set({ status: "failed", error: CANCELLED }).where(and(eq(renders.studioId, s.ctx.studio.id), eq(renders.id, renderId), eq(renders.status, "generating")));
  await log(s.ctx, "render.cancelled", renderId, projectId);
  return { ok: true as const };
}

export async function setRenderFavourite(projectId: string, renderId: string, favourite: boolean) {
  const s = await scope(projectId);
  const render = s && uuid.safeParse(renderId).success ? await getRender(s.ctx.studio.id, renderId) : null;
  if (!s || !render || render.projectId !== projectId) return missing;
  await db.update(renders).set({ favourite: Boolean(favourite) }).where(and(eq(renders.studioId, s.ctx.studio.id), eq(renders.id, renderId)));
  return { ok: true as const };
}

const searchSchema = z.object({ q: z.string().trim().min(2, "Type at least two letters").max(100) });

/** Quick product search for Add Product and Swap a Product: real catalogue products with a stored picture first. */
export async function searchRenderProducts(projectId: string, input: unknown) {
  const parsed = searchSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, formError: parsed.error.issues[0].message };
  const s = await scope(projectId);
  if (!s) return missing;
  const found = await findForRender(s.ctx.studio.id, parsed.data.q);
  if (!found.length) return { ok: true as const, results: [] };
  const rows = await db
    .select({
      id: products.id,
      imageUrl: products.imageUrl,
      imageBlobPathname: products.imageBlobPathname,
      imageThumbPathname: products.imageThumbPathname,
      imageWidth: products.imageWidth,
      imageHeight: products.imageHeight,
      imageBlur: products.imageBlur,
      imageColour: products.imageColour,
      supplierName: suppliers.name,
    })
    .from(products)
    .innerJoin(suppliers, eq(products.supplierId, suppliers.id))
    .where(and(eq(products.studioId, s.ctx.studio.id), inArray(products.id, found.map((f) => f.productId))));
  const byId = new Map(rows.map((r) => [r.id, r]));
  const results = found.map((f) => {
    const row = byId.get(f.productId);
    return {
      variantId: f.variantId,
      productId: f.productId,
      name: f.name,
      supplierName: row?.supplierName ?? "",
      price: formatMoney(f.retailCents),
      // Only a picture the studio has stored can be sent with a render.
      hasPicture: Boolean(row?.imageBlobPathname),
      thumb: row ? (shownProductPicture(row, "tile")?.src ?? null) : null,
    };
  });
  return { ok: true as const, results: results.sort((a, b) => Number(b.hasPicture) - Number(a.hasPicture)) };
}

// The studio's one product matcher (meaning, picture and keywords), each product with its cheapest option in stock.
// Falls back to a plain word search if the matcher cannot run.
async function findForRender(studioId: string, q: string): Promise<{ productId: string; variantId: string; name: string; retailCents: number }[]> {
  try {
    const { results } = await matchProducts(studioId, { text: q, filters: { inStock: true, placeableOnly: true }, limit: 12 });
    const productIds = results.map((r) => r.productId);
    if (!productIds.length) return [];
    const rows = await db
      .select({ id: productVariants.id, productId: productVariants.productId, retailCents: productVariants.retailCents, name: products.name })
      .from(productVariants)
      .innerJoin(products, eq(productVariants.productId, products.id))
      .where(and(eq(productVariants.studioId, studioId), inArray(productVariants.productId, productIds), isNotNull(productVariants.retailCents), eq(productVariants.available, true)))
      .orderBy(asc(productVariants.retailCents));
    const cheapest = new Map<string, (typeof rows)[number]>();
    for (const r of rows) if (!cheapest.has(r.productId)) cheapest.set(r.productId, r);
    return productIds.flatMap((id) => {
      const v = cheapest.get(id);
      return v ? [{ productId: id, variantId: v.id, name: v.name, retailCents: v.retailCents! }] : [];
    });
  } catch (error) {
    console.warn("Product matcher failed, using word search", safeError(error));
    return findCandidates(studioId, { words: q.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean), embedding: null, maxSizeMm: null, limit: 12 });
  }
}

const swapSchema = z.object({ label: z.string().trim().min(1).max(120), toVariantId: z.uuid("Choose the new product"), notes });

// Swap a Product: one item in a finished render replaced with another catalogue product, everything else kept. The
// room's selections are not changed.
export async function swapProduct(projectId: string, renderId: string, input: unknown) {
  const parsed = swapSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, fieldErrors: z.flattenError(parsed.error).fieldErrors as Record<string, string[] | undefined> };
  const s = await scope(projectId);
  const previous = s && uuid.safeParse(renderId).success ? await getRender(s.ctx.studio.id, renderId) : null;
  if (!s || !previous || previous.projectId !== projectId) return missing;
  if (previous.status !== "ready" || !previous.resultPathname || !previous.resultContentType) return fail("Only a finished render can be changed.");
  const from = previous.references.find((r) => r.label === parsed.data.label);
  if (!from) return fail("That item is not in this render.");
  const [to] = await db
    .select({ variantId: productVariants.id, productName: products.name, supplierName: suppliers.name })
    .from(productVariants)
    .innerJoin(products, eq(productVariants.productId, products.id))
    .innerJoin(suppliers, eq(products.supplierId, suppliers.id))
    .where(and(eq(productVariants.studioId, s.ctx.studio.id), eq(productVariants.id, parsed.data.toVariantId)))
    .limit(1);
  if (!to) return fail("That product is no longer in the catalogue.");
  if (await busy(s.ctx, previous.roomId)) return fail(busyMessage);

  const settings: RenderSettings = {
    ...(previous.settings ?? { aspect: "landscape", light: "midday", camera: "eye", styleWords: [], excluded: [], extras: [] }),
    start: "render",
    startId: previous.id,
    batchId: null,
    variation: 1,
    variations: 1,
    swap: { label: from.label, fromVariantId: from.variantId ?? null, toVariantId: to.variantId },
  };
  const [row] = await db
    .insert(renders)
    .values({
      studioId: s.ctx.studio.id,
      projectId,
      roomId: previous.roomId,
      baseKind: "view",
      basePathname: previous.resultPathname,
      baseContentType: previous.resultContentType,
      editOfPathname: previous.resultPathname,
      editOfContentType: previous.resultContentType,
      notes: parsed.data.notes || null,
      settings,
      // The same pieces, with this one swapped, so the check compares against the new product.
      references: previous.references.map((r) => (r.label === from.label ? { ...r, productName: to.productName, supplierName: to.supplierName, variantId: to.variantId } : r)),
      parentId: previous.parentId ?? previous.id,
      createdBy: s.ctx.user.id,
    })
    .returning({ id: renders.id });
  await log(s.ctx, "render.product_swapped", row.id, projectId);
  await jobs.render(s.ctx.studio.id, row.id);
  return { ok: true as const, renderId: row.id };
}

// Adds a finished render to one of the project's presentations, as its own section with the indicative caption.
export async function addRenderToPresentation(projectId: string, renderId: string, presentationId: string) {
  const s = await scope(projectId);
  if (!s || !uuid.safeParse(presentationId).success || !uuid.safeParse(renderId).success) return missing;
  const [presentation] = await db.select({ id: presentations.id, projectId: presentations.projectId }).from(presentations).where(and(eq(presentations.studioId, s.ctx.studio.id), eq(presentations.id, presentationId))).limit(1);
  if (!presentation || presentation.projectId !== projectId) return missing;
  const result = await addSection(presentationId, { kind: "render", title: "", body: "", roomId: "", renderId });
  if (!result.ok) return fail("fieldErrors" in result ? (Object.values(result.fieldErrors).flat()[0] ?? "That render could not be added.") : result.formError);
  return { ok: true as const };
}

// Makes a fresh version from the same starting image, using the room's current selections and any new notes.
export async function makeNewVersion(projectId: string, renderId: string, notesInput: unknown) {
  const parsed = notes.safeParse(notesInput);
  if (!parsed.success) return { ok: false as const, fieldErrors: { notes: [parsed.error.issues[0].message] } };
  const s = await scope(projectId);
  const previous = s && uuid.safeParse(renderId).success ? await getRender(s.ctx.studio.id, renderId) : null;
  if (!s || !previous || previous.projectId !== projectId) return missing;
  if (await busy(s.ctx, previous.roomId)) return fail(busyMessage);

  const [row] = await db
    .insert(renders)
    .values({
      studioId: s.ctx.studio.id,
      projectId,
      roomId: previous.roomId,
      baseKind: previous.baseKind,
      basePathname: previous.basePathname,
      baseContentType: previous.baseContentType,
      notes: parsed.data || null,
      // The same studio choices (start, style words, products, light, camera and shape), as a single render.
      settings: previous.settings ? { ...previous.settings, batchId: null, variation: 1, variations: 1, swap: null } : null,
      parentId: previous.parentId ?? previous.id,
      createdBy: s.ctx.user.id,
    })
    .returning({ id: renders.id });
  await log(s.ctx, "render.new_version", row.id, projectId);
  await jobs.render(s.ctx.studio.id, row.id);
  return { ok: true as const, renderId: row.id };
}

export async function deleteRender(projectId: string, renderId: string) {
  const s = await scope(projectId);
  const render = s && uuid.safeParse(renderId).success ? await getRender(s.ctx.studio.id, renderId) : null;
  if (!s || !render || render.projectId !== projectId) return missing;
  await db.delete(renders).where(and(eq(renders.studioId, s.ctx.studio.id), eq(renders.id, renderId)));
  // A picture is kept while another render still uses it as its starting point.
  const stillUsed = async (pathname: string) => (await db.select({ id: renders.id }).from(renders).where(and(eq(renders.studioId, s.ctx.studio.id), eq(renders.basePathname, pathname))).limit(1)).length > 0;
  if (render.resultPathname && !(await stillUsed(render.resultPathname))) await removeStoredFile(render.resultPathname);
  // A captured 3D view belongs to its renders. A room photo belongs to Inspiration or Site Photos and is left alone.
  const start = startOf(render);
  if ((start === "view" || start === "render") && render.basePathname && !(await stillUsed(render.basePathname))) {
    const asResult = await db.select({ id: renders.id }).from(renders).where(and(eq(renders.studioId, s.ctx.studio.id), eq(renders.resultPathname, render.basePathname))).limit(1);
    if (!asResult.length) await removeStoredFile(render.basePathname);
  }
  await log(s.ctx, "render.deleted", renderId, projectId);
  return { ok: true as const };
}

const changeSchema = z.object({ slotId: z.uuid("Choose the item to change"), notes });

// Changes one item in a finished render to the product now selected for it, leaving the rest of the picture alone.
export async function changeOneItem(projectId: string, renderId: string, input: unknown) {
  const parsed = changeSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, fieldErrors: z.flattenError(parsed.error).fieldErrors as Record<string, string[] | undefined> };
  const s = await scope(projectId);
  const previous = s && uuid.safeParse(renderId).success ? await getRender(s.ctx.studio.id, renderId) : null;
  if (!s || !previous || previous.projectId !== projectId) return missing;
  if (previous.status !== "ready" || !previous.resultPathname || !previous.resultContentType) return fail("Only a finished render can be changed.");
  const room = (await loadSchedule(s.ctx.studio.id, projectId)).rooms.find((r) => r.id === previous.roomId);
  const slot = room?.slots.find((x) => x.id === parsed.data.slotId);
  if (!slot?.options.some((o) => o.selected)) return { ok: false as const, fieldErrors: { slotId: ["That item has no product selected. Select one on the Selections page first."] } };
  if (await busy(s.ctx, previous.roomId)) return fail(busyMessage);

  const [row] = await db
    .insert(renders)
    .values({
      studioId: s.ctx.studio.id,
      projectId,
      roomId: previous.roomId,
      // The picture being changed is kept as this version's "before".
      baseKind: "view",
      basePathname: previous.resultPathname,
      baseContentType: previous.resultContentType,
      editOfPathname: previous.resultPathname,
      editOfContentType: previous.resultContentType,
      editSlotId: slot.id,
      notes: parsed.data.notes || null,
      parentId: previous.parentId ?? previous.id,
      createdBy: s.ctx.user.id,
    })
    .returning({ id: renders.id });
  await log(s.ctx, "render.item_changed", row.id, projectId);
  await jobs.render(s.ctx.studio.id, row.id);
  return { ok: true as const, renderId: row.id };
}

// A new version of a finished render that changes it: either one piece redrawn (slotId is the room item or scheme
// piece) or the extras taken out (slotId null). The finished render is kept as this version's "before".
async function editRender(ctx: StudioContext, previous: NonNullable<Awaited<ReturnType<typeof getRender>>>, slotId: string | null, notesText: string) {
  const [row] = await db
    .insert(renders)
    .values({
      studioId: ctx.studio.id,
      projectId: previous.projectId,
      roomId: previous.roomId,
      schemeId: previous.schemeId,
      baseKind: "view",
      basePathname: previous.resultPathname,
      baseContentType: previous.resultContentType,
      editOfPathname: previous.resultPathname,
      editOfContentType: previous.resultContentType,
      editSlotId: slotId,
      notes: notesText,
      parentId: previous.parentId ?? previous.id,
      createdBy: ctx.user.id,
    })
    .returning({ id: renders.id });
  return row.id;
}

// Loads a finished render and its product check for one of the Redraw buttons.
async function checkedRender(projectId: string, renderId: string) {
  const s = await scope(projectId);
  const render = s && uuid.safeParse(renderId).success ? await getRender(s.ctx.studio.id, renderId) : null;
  if (!s || !render || render.projectId !== projectId) return { refused: missing };
  if (render.status !== "ready" || !render.resultPathname || !render.resultContentType) return { refused: fail("Only a finished render can be redrawn.") };
  const check = await loadCheck(s.ctx.studio.id, render.id);
  if (!check?.result) return { refused: fail("This render has not been checked yet.") };
  if (await busy(s.ctx, render.roomId)) return { refused: fail(busyMessage) };
  return { refused: null, s, render, check: check.result };
}

// Redraws one piece the check found does not match its product, using that product's photo, and leaves the rest.
export async function redrawPiece(projectId: string, renderId: string, variantId: string) {
  if (!uuid.safeParse(variantId).success) return missing;
  const found = await checkedRender(projectId, renderId);
  if (found.refused) return found.refused;
  const { s, render, check } = found;
  const verdict = check.pieces.find((p) => p.variantId === variantId);
  const reference = render.references.find((r) => r.variantId === variantId);
  if (!verdict || !reference) return fail("That piece is not in this render.");
  // The item to redraw: the scheme piece with this product, or the room item with it selected.
  let slotId: string | null = null;
  if (render.schemeId) {
    const [piece] = await db
      .select({ id: schemePieces.id })
      .from(schemePieces)
      .where(and(eq(schemePieces.studioId, s.ctx.studio.id), eq(schemePieces.schemeId, render.schemeId), eq(schemePieces.variantId, variantId)))
      .limit(1);
    slotId = piece?.id ?? null;
  } else {
    const room = (await loadSchedule(s.ctx.studio.id, projectId)).rooms.find((r) => r.id === render.roomId);
    slotId = room?.slots.find((x) => x.options.some((o) => o.selected && o.variantId === variantId))?.id ?? null;
  }
  if (!slotId) return fail("That product is no longer chosen for this room. Make a new render instead.");
  const id = await editRender(s.ctx, render, slotId, redrawNote(verdict, reference.quantity ?? 1));
  await log(s.ctx, "render.piece_redrawn", id, projectId);
  await jobs.render(s.ctx.studio.id, id);
  return { ok: true as const, renderId: id };
}

// Takes out everything the check found that is not one of the render's products.
export async function redrawWithoutExtras(projectId: string, renderId: string) {
  const found = await checkedRender(projectId, renderId);
  if (found.refused) return found.refused;
  const { s, render, check } = found;
  if (!check.extras.length) return fail("Nothing extra was found in this render.");
  const id = await editRender(s.ctx, render, null, extrasNote(check.extras));
  await log(s.ctx, "render.extras_removed", id, projectId);
  await jobs.render(s.ctx.studio.id, id);
  return { ok: true as const, renderId: id };
}
