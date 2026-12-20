import { and, eq } from "drizzle-orm";
import { authenticateClipper, json, preflight, READ_LIMIT } from "@/lib/clipper/auth";
import { matchSupplierByDomain, supplierNameFromSite } from "@/lib/clipper/suppliers";
import { db } from "@/lib/db";
import { products, suppliers } from "@/lib/db/schema";
import { listProjectsForPicker } from "@/lib/finishes/queries";
import { listingsReady } from "@/lib/listings/ready";
import { MAX_LISTING_FILES } from "@/lib/listings/tags";
import { isWebUrl, MAX_CLIP_DOCUMENTS, MAX_CLIP_IMAGES } from "@/lib/validation/clipper";

// What the Web Clipper needs when it opens on a page: who is signed in, the studio's suppliers (with the one
// that matches the page's website), and the projects a product can be sent to. Read only.

export const OPTIONS = preflight;

export async function GET(request: Request) {
  const auth = await authenticateClipper(request, "session.read", READ_LIMIT);
  if ("response" in auth) return auth.response;
  const { ctx } = auth;

  const page = new URL(request.url).searchParams.get("url")?.slice(0, 1000) ?? "";
  const pageUrl = isWebUrl(page) ? page : null;
  const [supplierRows, projects, [existing], listings] = await Promise.all([
    db.select({ id: suppliers.id, name: suppliers.name, website: suppliers.website }).from(suppliers).where(eq(suppliers.studioId, ctx.studio.id)).orderBy(suppliers.name),
    ctx.canManageProjects ? listProjectsForPicker(ctx.studio.id) : Promise.resolve([]),
    pageUrl ? db.select({ id: products.id, name: products.name }).from(products).where(and(eq(products.studioId, ctx.studio.id), eq(products.url, pageUrl))).limit(1) : Promise.resolve([]),
    // Listings can be clipped once Site Photos is switched on, by someone who can work on projects.
    ctx.canManageProjects ? listingsReady() : Promise.resolve(false),
  ]);

  return json(request, 200, {
    user: { name: ctx.user.name },
    studio: { name: ctx.studio.name },
    suppliers: supplierRows.map((s) => ({ id: s.id, name: s.name })),
    matchedSupplierId: pageUrl ? (matchSupplierByDomain(supplierRows, pageUrl)?.id ?? null) : null,
    suggestedSupplierName: pageUrl ? supplierNameFromSite(pageUrl) : "",
    projects,
    existing: existing ?? null,
    limits: { images: MAX_CLIP_IMAGES, documents: MAX_CLIP_DOCUMENTS, listingFiles: MAX_LISTING_FILES },
    listings,
  });
}
