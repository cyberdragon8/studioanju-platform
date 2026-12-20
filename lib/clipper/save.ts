import "server-only";
import { and, asc, eq, sql } from "drizzle-orm";
import { catalogueSuppliersChanged } from "@/lib/catalogue/cached";
import { getSupplier } from "@/lib/catalogue/queries";
import { ingestAfterResponse } from "@/lib/catalogue/ingest-queue";
import { upsertProducts } from "@/lib/catalogue/upsert";
import { db } from "@/lib/db";
import { audit } from "@/lib/db/audit";
import { productClips, products, productVariants, slotOptions, suppliers } from "@/lib/db/schema";
import { parseMoney } from "@/lib/pricing/money";
import { getSlot } from "@/lib/selection/queries";
import { toInt } from "@/lib/validation/catalogue";
import type { ClipInput } from "@/lib/validation/clipper";
import { storeClipDocuments, storeClipImages } from "./files";
import { clipExternalId } from "./suppliers";

// Saves a product a designer has reviewed, from Add From a Link or from the Web Clipper. Everything is
// limited to the designer's own studio. Nothing here reads the supplier's page: that has already happened,
// either on the server for a signed-in designer or in the designer's own browser.

export type ClipActor = { studioId: string; userId: string; userName: string; canManageProjects: boolean };
export type ClipVia = "link" | "clipper";

type FieldErrors = Record<string, string[] | undefined>;
export type SaveClipResult =
  | { ok: true; productId: string; variantId: string; supplierId: string; created: boolean; addedToItem: boolean; itemName: string | null }
  | { ok: false; fieldErrors: FieldErrors }
  | { ok: false; formError: string };

const blank = (value: string) => (value.trim() ? value.trim() : null);
const slug = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 200);

async function resolveSupplier(actor: ClipActor, d: ClipInput): Promise<string | null> {
  if (d.supplierId) return (await getSupplier(actor.studioId, d.supplierId))?.id ?? null;
  // A supplier of the same name is used as it is, so a second clip from a new site does not double it up.
  const [existing] = await db
    .select({ id: suppliers.id })
    .from(suppliers)
    .where(and(eq(suppliers.studioId, actor.studioId), sql`lower(${suppliers.name}) = ${d.newSupplierName.toLowerCase()}`))
    .limit(1);
  if (existing) return existing.id;
  const [created] = await db.insert(suppliers).values({ studioId: actor.studioId, name: d.newSupplierName, website: new URL(d.url).origin }).returning({ id: suppliers.id });
  catalogueSuppliersChanged(actor.studioId);
  await audit({ studioId: actor.studioId, userId: actor.userId, action: "supplier.created", targetType: "supplier", targetId: created.id, meta: { from: "clip" } });
  return created.id;
}

export async function saveClip(actor: ClipActor, d: ClipInput, via: ClipVia): Promise<SaveClipResult> {
  // The item is checked before anything is written, so a bad choice never leaves a half-finished clip.
  let slot: Awaited<ReturnType<typeof getSlot>> | null = null;
  if (d.slotId) {
    if (!actor.canManageProjects) return { ok: false, formError: "Your role cannot add products to a project." };
    slot = await getSlot(actor.studioId, d.projectId, d.slotId);
    if (!slot) return { ok: false, fieldErrors: { slotId: ["That project item no longer exists. Choose another."] } };
  }

  // A page that is already in the catalogue is used as it is. Nothing is overwritten and no supplier is made.
  const pick = { id: products.id, supplierId: products.supplierId };
  const [known] = await db.select(pick).from(products).where(and(eq(products.studioId, actor.studioId), eq(products.url, d.url))).orderBy(asc(products.createdAt)).limit(1);

  const supplierId = known ? known.supplierId : await resolveSupplier(actor, d);
  if (!supplierId) return { ok: false, fieldErrors: { supplierId: ["Choose a supplier from the list"] } };

  const externalId = clipExternalId(d.url);
  const find = () => db.select(pick).from(products).where(and(eq(products.studioId, actor.studioId), eq(products.supplierId, supplierId), eq(products.externalId, externalId))).limit(1);

  let product = known ?? (await find())[0];
  const created = !product;
  if (!product) {
    await upsertProducts(
      actor.studioId,
      supplierId,
      [
        {
          externalId,
          name: d.name,
          brand: blank(d.brand),
          category: blank(d.category),
          description: blank(d.description),
          url: d.url,
          imageUrl: d.images[0] ?? null,
          extras: { widthMm: toInt(d.widthMm), depthMm: toInt(d.depthMm), heightMm: toInt(d.heightMm), materials: blank(d.materials), colour: blank(d.colour) },
          variants: [{ externalId: d.sku ? slug(d.sku) : "standard", sku: blank(d.sku), name: "Standard", retailCents: parseMoney(d.retail), tradeCents: parseMoney(d.trade), available: true }],
        },
      ],
      "manual",
    );
    [product] = await find();
    if (!product) return { ok: false, formError: "That did not save. Try again." };
    await db
      .insert(productClips)
      .values({ productId: product.id, studioId: actor.studioId, sourceUrl: d.url, via, addedByUserId: actor.userId, addedByName: actor.userName, finish: blank(d.finish), leadTime: blank(d.leadTime) })
      .onConflictDoNothing();
    await storeClipImages(actor.studioId, product.id, d.images);
    if (d.documents.length) await storeClipDocuments(actor.studioId, product.id, d.documents);
    await audit({ studioId: actor.studioId, userId: actor.userId, action: "product.clipped", targetType: "product", targetId: product.id, meta: { via, url: d.url, images: d.images.length, documents: d.documents.length } });
  }

  const [variant] = await db
    .select({ id: productVariants.id })
    .from(productVariants)
    .where(and(eq(productVariants.studioId, actor.studioId), eq(productVariants.productId, product.id)))
    .orderBy(asc(productVariants.name))
    .limit(1);
  if (!variant) return { ok: false, formError: "That product has no option to add. Open it in the catalogue and check its prices." };

  if (slot) {
    // A product the designer picked by hand is taken to be a strong fit, the same as one added from the catalogue.
    await db.insert(slotOptions).values({ studioId: actor.studioId, slotId: slot.slot.id, variantId: variant.id, fitScore: 85, source: "manual", reason: via === "clipper" ? "Clipped from the supplier's page by the designer." : "Added from a link by the designer." }).onConflictDoNothing();
    await audit({ studioId: actor.studioId, userId: actor.userId, action: "schedule.option_clipped", targetType: "project", targetId: slot.slot.projectId, meta: { slot: slot.slot.name, productId: product.id, via } });
  }

  // Its vectors and look, and its picture if it was not copied above, are prepared in the background.
  if (created) await ingestAfterResponse(actor.studioId, { productIds: [product.id] });
  return { ok: true, productId: product.id, variantId: variant.id, supplierId: product.supplierId, created, addedToItem: Boolean(slot), itemName: slot?.slot.name ?? null };
}
