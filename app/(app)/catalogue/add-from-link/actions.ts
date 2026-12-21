"use server";

import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { getProduct } from "@/lib/catalogue/queries";
import { diffProduct, hasChanges } from "@/lib/clipper/diff";
import { audPriceText, formatForeignPrice } from "@/lib/clipper/extract";
import { ClipFetchError, readProductPage } from "@/lib/clipper/fetch-page";
import { applyRefresh } from "@/lib/clipper/refresh";
import { saveClip } from "@/lib/clipper/save";
import { matchSupplierByDomain, supplierNameFromSite } from "@/lib/clipper/suppliers";
import { db } from "@/lib/db";
import { products, suppliers } from "@/lib/db/schema";
import { allowRequest } from "@/lib/security/rate-limit";
import { clipSchema, linkSchema, refreshSchema } from "@/lib/validation/clipper";
import { safeError } from "@/lib/log/safe-error";

const invalid = (error: z.ZodError) => ({ ok: false as const, fieldErrors: z.flattenError(error).fieldErrors as Record<string, string[] | undefined> });
const fail = (formError: string) => ({ ok: false as const, formError });

// Pages one person may ask the server to read in an hour, across Add From a Link and Refresh.
const READS_PER_HOUR = 60;
const tooMany = "You have read a lot of pages in the last hour. Wait a while, or enter the product by hand.";

// Reads the product on one page for a signed-in designer. Nothing is saved: the designer reviews it first.
export async function readLink(input: unknown) {
  const ctx = await requirePermission("suppliers.manage");
  const parsed = linkSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  if (!(await allowRequest(`clip-read:${ctx.user.id}`, READS_PER_HOUR, 3600))) return { ...fail(tooMany), blocked: false };

  let read: Awaited<ReturnType<typeof readProductPage>>;
  try {
    read = await readProductPage(parsed.data.url);
  } catch (error) {
    if (error instanceof ClipFetchError) return { ...fail(error.message), blocked: error.code === "robots" || error.code === "refused" };
    console.error("Reading a product link failed", safeError(error));
    return { ...fail("That page could not be read. Try again, or enter the product by hand."), blocked: false };
  }

  const { page, url } = read;
  const [list, [existing]] = await Promise.all([
    db.select({ id: suppliers.id, website: suppliers.website }).from(suppliers).where(eq(suppliers.studioId, ctx.studio.id)),
    db.select({ id: products.id, name: products.name }).from(products).where(and(eq(products.studioId, ctx.studio.id), eq(products.url, url))).limit(1),
  ]);
  return {
    ok: true as const,
    url,
    existing: existing ?? null,
    supplierId: matchSupplierByDomain(list, url)?.id ?? "",
    suggestedSupplierName: supplierNameFromSite(url),
    method: page.method,
    // A price in another currency is shown beside the field and left for the designer to convert.
    foreignPrice: page.currency && page.currency !== "AUD" ? formatForeignPrice(page) : null,
    images: page.images,
    documents: page.documents,
    fields: {
      name: page.name,
      brand: page.brand ?? "",
      category: page.category ?? "",
      description: page.description ?? "",
      sku: page.sku ?? "",
      retail: audPriceText(page),
      widthMm: page.widthMm == null ? "" : String(page.widthMm),
      depthMm: page.depthMm == null ? "" : String(page.depthMm),
      heightMm: page.heightMm == null ? "" : String(page.heightMm),
      materials: page.materials ?? "",
      colour: page.colour ?? "",
    },
  };
}

// Saves the reviewed product to the catalogue, and onto a project's item when one was chosen.
export async function saveLink(input: unknown) {
  const ctx = await requirePermission("suppliers.manage");
  const parsed = clipSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  return saveClip({ studioId: ctx.studio.id, userId: ctx.user.id, userName: ctx.user.name, canManageProjects: can({ platformRole: ctx.user.platformRole, role: ctx.role }, "projects.manage") }, parsed.data, "link");
}

// Reads a product's supplier page again and reports what is different. Nothing changes until the designer accepts.
export async function checkSupplierPage(productId: string) {
  const ctx = await requirePermission("suppliers.manage");
  const found = z.uuid().safeParse(productId).success ? await getProduct(ctx.studio.id, productId) : null;
  if (!found) return fail("That product no longer exists.");
  if (!found.product.url) return fail("This product has no link to its supplier page. Add one under Details first.");
  if (!(await allowRequest(`clip-read:${ctx.user.id}`, READS_PER_HOUR, 3600))) return fail(tooMany);

  try {
    const { page } = await readProductPage(found.product.url);
    const diff = diffProduct({ name: found.product.name, imageUrl: found.product.imageUrl, variants: found.variants }, page);
    return { ok: true as const, changed: hasChanges(diff), diff, foreignCurrency: page.currency && page.currency !== "AUD" ? page.currency : null };
  } catch (error) {
    if (error instanceof ClipFetchError) return fail(error.message);
    console.error("Refreshing a product failed", safeError(error));
    return fail("The supplier's page could not be read. Try again shortly.");
  }
}

export async function acceptRefresh(productId: string, input: unknown) {
  const ctx = await requirePermission("suppliers.manage");
  const parsed = refreshSchema.safeParse(input);
  if (!parsed.success || !z.uuid().safeParse(productId).success) return fail("Those changes could not be read. Refresh again.");
  return applyRefresh(ctx.studio.id, ctx.user.id, productId, parsed.data);
}
