"use server";

import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { requirePermission } from "@/lib/auth/session";
import { productsFromCsv } from "@/lib/catalogue/csv";
import { getProduct, getSupplier } from "@/lib/catalogue/queries";
import { ingestInline } from "@/lib/catalogue/ingest";
import { ingestAfterResponse } from "@/lib/catalogue/ingest-queue";
import { clearedProductVariants } from "@/lib/catalogue/picture-store";
import { refreshProductRollups } from "@/lib/catalogue/rollups";
import { upsertProducts } from "@/lib/catalogue/upsert";
import { raiseAlertsSafely } from "@/lib/sourcing/alerts-server";
import { db } from "@/lib/db";
import { audit } from "@/lib/db/audit";
import { priceSnapshots, products, productVariants } from "@/lib/db/schema";
import { parseMoney } from "@/lib/pricing/money";
import { productSchema, toInt, variantPriceSchema } from "@/lib/validation/catalogue";
import { blank } from "@/lib/validation/projects";

const invalid = (error: z.ZodError) => ({ ok: false as const, fieldErrors: z.flattenError(error).fieldErrors as Record<string, string[] | undefined> });
const fail = (formError: string) => ({ ok: false as const, formError });
const uuid = z.uuid();
const slug = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 200);

// Adds a product by hand, or edits the details of an existing one.
export async function saveProduct(productId: string | null, input: unknown) {
  const ctx = await requirePermission("suppliers.manage");
  const parsed = productSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const d = parsed.data;
  if (!(await getSupplier(ctx.studio.id, d.supplierId))) return { ok: false as const, fieldErrors: { supplierId: ["Choose a supplier from the list"] } };
  const extras = { widthMm: toInt(d.widthMm), depthMm: toInt(d.depthMm), heightMm: toInt(d.heightMm), materials: blank(d.materials), colour: blank(d.colour) };
  const details = { name: d.name, brand: blank(d.brand), category: blank(d.category), description: blank(d.description), url: blank(d.url), imageUrl: blank(d.imageUrl) };

  if (productId) {
    if (!uuid.safeParse(productId).success) return fail("That product no longer exists.");
    const [current] = await db
      .select({ name: products.name, description: products.description, imageUrl: products.imageUrl })
      .from(products)
      .where(and(eq(products.studioId, ctx.studio.id), eq(products.id, productId)))
      .limit(1);
    if (!current) return fail("That product no longer exists.");
    // A new picture address means our stored copy is out of date, and a new name, description or picture means the
    // look is read again. Both are redone in the background by the ingest pipeline.
    const pictureChanged = current.imageUrl !== details.imageUrl;
    const lookChanged = pictureChanged || current.name !== details.name || current.description !== details.description;
    const updated = await db
      .update(products)
      .set({
        ...details,
        ...extras,
        embedding: null,
        updatedAt: new Date(),
        ...(pictureChanged ? { imageBlobPathname: null, imageContentType: null, imageCheckedAt: null, ...clearedProductVariants } : {}),
        ...(lookChanged ? { lookedAt: null, lookEmbedding: null } : {}),
      })
      .where(and(eq(products.studioId, ctx.studio.id), eq(products.id, productId)))
      .returning({ id: products.id });
    if (!updated[0]) return fail("That product no longer exists.");
    await ingestInline(ctx.studio.id, [productId]);
    await audit({ studioId: ctx.studio.id, userId: ctx.user.id, action: "product.updated", targetType: "product", targetId: productId });
    await ingestAfterResponse(ctx.studio.id, { productIds: [productId] });
    return { ok: true as const, id: productId };
  }

  const externalId = `manual:${d.sku ? slug(d.sku) : slug(d.name)}`;
  const existing = await db
    .select({ id: products.id })
    .from(products)
    .where(and(eq(products.studioId, ctx.studio.id), eq(products.supplierId, d.supplierId), eq(products.externalId, externalId)))
    .limit(1);
  if (existing[0]) return { ok: false as const, fieldErrors: { name: ["This supplier already has a product with that name or code. Open it from the catalogue to edit it."] } };

  await upsertProducts(
    ctx.studio.id,
    d.supplierId,
    [{ externalId, ...details, extras, variants: [{ externalId: d.sku ? slug(d.sku) : "standard", sku: blank(d.sku), name: "Standard", retailCents: parseMoney(d.retail), tradeCents: parseMoney(d.trade), available: true }] }],
    "manual",
  );
  const [row] = await db.select({ id: products.id }).from(products).where(and(eq(products.studioId, ctx.studio.id), eq(products.supplierId, d.supplierId), eq(products.externalId, externalId))).limit(1);
  await audit({ studioId: ctx.studio.id, userId: ctx.user.id, action: "product.created", targetType: "product", targetId: row.id });
  await ingestAfterResponse(ctx.studio.id, { productIds: [row.id] });
  return { ok: true as const, id: row.id };
}

// Sets retail and trade prices by hand. A trade price entered here is kept when the supplier is next imported.
export async function saveVariantPrices(productId: string, variantId: string, input: unknown) {
  const ctx = await requirePermission("suppliers.manage");
  const parsed = variantPriceSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const found = uuid.safeParse(productId).success && uuid.safeParse(variantId).success ? await getProduct(ctx.studio.id, productId) : null;
  const variant = found?.variants.find((v) => v.id === variantId);
  if (!found || !variant) return fail("That product option no longer exists.");
  const retailCents = parseMoney(parsed.data.retail);
  const tradeCents = parseMoney(parsed.data.trade);
  if (retailCents === variant.retailCents && tradeCents === variant.tradeCents) return { ok: true as const };
  await db.update(productVariants).set({ retailCents, tradeCents, updatedAt: new Date() }).where(and(eq(productVariants.studioId, ctx.studio.id), eq(productVariants.id, variantId)));
  await db.insert(priceSnapshots).values({ studioId: ctx.studio.id, variantId, retailCents, tradeCents, source: "manual" });
  await refreshProductRollups([productId]);
  await audit({ studioId: ctx.studio.id, userId: ctx.user.id, action: "product.price_changed", targetType: "product", targetId: productId, meta: { variantId, retailCents, tradeCents } });
  return { ok: true as const };
}

const MAX_CSV_BYTES = 2 * 1024 * 1024;

// With confirm false this only checks the file and reports what would happen. Nothing is saved until confirm is true.
export async function importCsv(supplierId: string, text: unknown, confirm: boolean) {
  const ctx = await requirePermission("suppliers.manage");
  if (!uuid.safeParse(supplierId).success || !(await getSupplier(ctx.studio.id, supplierId))) return fail("Choose a supplier from the list.");
  if (typeof text !== "string" || !text.trim()) return fail("That file is empty.");
  if (text.length > MAX_CSV_BYTES) return fail("That file is larger than 2 MB. Split it into smaller files.");

  const result = productsFromCsv(text);
  const options = result.products.reduce((sum, p) => sum + p.variants.length, 0);
  const summary = { products: result.products.length, options, rows: result.rowCount, errors: result.errors.slice(0, 50), moreErrors: Math.max(0, result.errors.length - 50) };
  if (!confirm || !result.products.length) return { ok: true as const, saved: false as const, ...summary };

  // A few seconds of slack, since prices are stamped by the database's clock.
  const importStarted = new Date(Date.now() - 5000);
  let created = 0;
  let pricesChanged = 0;
  for (let i = 0; i < result.products.length; i += 100) {
    const counts = await upsertProducts(ctx.studio.id, supplierId, result.products.slice(i, i + 100), "csv");
    created += counts.created;
    pricesChanged += counts.pricesChanged;
  }
  await audit({ studioId: ctx.studio.id, userId: ctx.user.id, action: "catalogue.csv_imported", targetType: "supplier", targetId: supplierId, meta: { products: summary.products, created, pricesChanged } });
  // Projects with a changed product selected get a price and stock alert. The import stands even if this fails.
  await raiseAlertsSafely(ctx.studio.id, supplierId, importStarted);
  // Pictures, vectors and looks for everything new or changed, in the background. The supplier's page shows progress.
  await ingestAfterResponse(ctx.studio.id, { supplierId });
  return { ok: true as const, saved: true as const, created, pricesChanged, ...summary };
}
