import "server-only";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { can, type StudioRole } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { clipperTokens, memberships, productClips, products, projectPhotos, projects, propertyListings, studios, suppliers, users } from "@/lib/db/schema";
import { listingsReady } from "@/lib/listings/ready";
import { allowRequest, clientIp } from "@/lib/security/rate-limit";
import { bearerToken, corsHeaders, hashToken, isExtensionOrigin, sameHash, scopeAllows, type ClipperAction } from "./token-format";
import { productImageSrc } from "@/lib/catalogue/picture-address";

// Signs the Web Clipper extension in. A request carries a personal token. The token leads to one person in
// one studio, and what they may do is checked again on every request: a person who has left the studio, or
// whose role no longer covers the catalogue, is refused even with a token that was never revoked.

export type ClipperContext = {
  tokenId: string;
  user: { id: string; name: string; platformRole: string | null };
  studio: { id: string; name: string };
  role: StudioRole;
  canManageProjects: boolean;
};

export const json = (request: Request, status: number, body: unknown) => Response.json(body, { status, headers: { ...corsHeaders(request.headers.get("origin")), "Cache-Control": "no-store" } });

// Answers the browser's question before a cross-site request: only an extension's own pages are allowed.
export const preflight = (request: Request) => new Response(null, { status: isExtensionOrigin(request.headers.get("origin")) ? 204 : 403, headers: corsHeaders(request.headers.get("origin")) });

type Limit = { max: number; windowSeconds: number };
export const READ_LIMIT: Limit = { max: 600, windowSeconds: 3600 };
export const CLIP_LIMIT: Limit = { max: 120, windowSeconds: 3600 };

// Returns the signed-in clipper, or the response to send back when the request is refused.
export async function authenticateClipper(request: Request, action: ClipperAction, limit: Limit): Promise<{ ctx: ClipperContext } | { response: Response }> {
  const origin = request.headers.get("origin");
  // A web page other than the extension may not use a token, even a valid one.
  if (origin && !isExtensionOrigin(origin)) return { response: json(request, 403, { error: "The Web Clipper can only be used from the Studio Anju browser extension." }) };

  const token = bearerToken(request.headers.get("authorization"));
  const ip = await clientIp();
  // Wrong tokens are counted by address. Past the limit the answer is the same whatever was sent, so tokens
  // cannot be tried at speed.
  const refuse = async () =>
    (await allowRequest(`clipper-auth:${ip}`, 30, 600))
      ? { response: json(request, 401, { error: "This connection has ended. Connect the Web Clipper again from Catalogue, Web Clipper." }) }
      : { response: json(request, 429, { error: "Too many attempts. Wait a few minutes and try again." }) };
  if (!token) return refuse();
  if (!(await allowRequest(`clipper-gate:${ip}`, 900, 600))) return { response: json(request, 429, { error: "Too many requests. Wait a few minutes and try again." }) };

  const hash = hashToken(token);
  const [row] = await db
    .select({ id: clipperTokens.id, hash: clipperTokens.tokenHash, scope: clipperTokens.scope, lastUsedAt: clipperTokens.lastUsedAt, userId: users.id, userName: users.name, platformRole: users.platformRole, studioId: studios.id, studioName: studios.name, role: memberships.role })
    .from(clipperTokens)
    .innerJoin(users, eq(clipperTokens.userId, users.id))
    .innerJoin(studios, eq(clipperTokens.studioId, studios.id))
    .innerJoin(memberships, and(eq(memberships.studioId, clipperTokens.studioId), eq(memberships.userId, clipperTokens.userId)))
    .where(and(eq(clipperTokens.tokenHash, hash), isNull(clipperTokens.revokedAt)))
    .limit(1);
  if (!row || !sameHash(row.hash, hash)) return refuse();

  const actor = { platformRole: row.platformRole, role: row.role };
  if (row.role === "client" || !can(actor, "suppliers.manage")) return { response: json(request, 403, { error: "Your role cannot add products to the catalogue." }) };
  if (!scopeAllows(row.scope, action)) return { response: json(request, 403, { error: "This connection cannot do that." }) };
  if (!(await allowRequest(`clipper:${row.id}:${limit.max}`, limit.max, limit.windowSeconds))) return { response: json(request, 429, { error: "This connection has been used a lot in the last hour. Wait a while and try again." }) };

  // Last used is shown on the Web Clipper page. Written at most once a minute.
  if (!row.lastUsedAt || Date.now() - row.lastUsedAt.getTime() > 60_000) await db.update(clipperTokens).set({ lastUsedAt: new Date() }).where(eq(clipperTokens.id, row.id));

  return { ctx: { tokenId: row.id, user: { id: row.userId, name: row.userName, platformRole: row.platformRole }, studio: { id: row.studioId, name: row.studioName }, role: row.role, canManageProjects: can(actor, "projects.manage") } };
}

export function listTokens(studioId: string, userId: string) {
  return db
    .select({ id: clipperTokens.id, name: clipperTokens.name, prefix: clipperTokens.tokenPrefix, createdAt: clipperTokens.createdAt, lastUsedAt: clipperTokens.lastUsedAt })
    .from(clipperTokens)
    .where(and(eq(clipperTokens.studioId, studioId), eq(clipperTokens.userId, userId), isNull(clipperTokens.revokedAt)))
    .orderBy(desc(clipperTokens.createdAt));
}

export async function countTokens(studioId: string, userId: string) {
  const [row] = await db.select({ n: sql<number>`count(*)::int` }).from(clipperTokens).where(and(eq(clipperTokens.studioId, studioId), eq(clipperTokens.userId, userId), isNull(clipperTokens.revokedAt)));
  return row?.n ?? 0;
}

/** One line under Recent Clips: a product or a property listing saved with the Web Clipper. */
export type RecentClip = { key: string; kind: "Product" | "Listing"; title: string; detail: string; href: string; image: string | null; by: string; at: Date };

/** The studio's most recent products and listings saved with the Web Clipper, newest first, for the Web Clipper page. */
export async function listRecentClips(studioId: string, limit = 8): Promise<RecentClip[]> {
  const productRows = db
    .select({ productId: products.id, name: products.name, imageBlobPathname: products.imageBlobPathname, supplier: suppliers.name, addedByName: productClips.addedByName, createdAt: productClips.createdAt })
    .from(productClips)
    .innerJoin(products, eq(products.id, productClips.productId))
    .innerJoin(suppliers, eq(suppliers.id, products.supplierId))
    .where(and(eq(productClips.studioId, studioId), eq(productClips.via, "clipper")))
    .orderBy(desc(productClips.createdAt))
    .limit(limit);
  const listingRows = (async () => {
    if (!(await listingsReady())) return [];
    return db
      .select({
        id: propertyListings.id,
        address: propertyListings.address,
        projectId: projects.id,
        projectName: projects.name,
        items: propertyListings.items,
        by: users.name,
        createdAt: propertyListings.createdAt,
        photoId: sql<string | null>`(select ${projectPhotos.id} from ${projectPhotos} where ${projectPhotos.listingId} = ${propertyListings.id} order by ${projectPhotos.sortOrder} limit 1)`,
      })
      .from(propertyListings)
      .innerJoin(projects, eq(projects.id, propertyListings.projectId))
      .leftJoin(users, eq(users.id, propertyListings.createdBy))
      .where(and(eq(propertyListings.studioId, studioId), eq(propertyListings.source, "clipper")))
      .orderBy(desc(propertyListings.createdAt))
      .limit(limit);
  })();
  const [productList, listingList] = await Promise.all([productRows, listingRows]);
  const clips: RecentClip[] = [
    ...productList.map((p) => ({ key: `product-${p.productId}`, kind: "Product" as const, title: p.name, detail: p.supplier, href: `/catalogue/${p.productId}`, image: productImageSrc({ id: p.productId, imageBlobPathname: p.imageBlobPathname }), by: p.addedByName, at: p.createdAt })),
    ...listingList.map((l) => {
      const staged = l.items.find((i) => i.tag !== "floor_plan" && i.contentType.startsWith("image/"));
      const image = l.photoId ? `/api/site-photos/${l.photoId}/image` : staged ? `/api/listings/${l.id}/file?key=${encodeURIComponent(staged.key)}` : null;
      return { key: `listing-${l.id}`, kind: "Listing" as const, title: l.address ?? "Property Listing", detail: l.projectName, href: `/projects/${l.projectId}/photos`, image, by: l.by ?? "A former member", at: l.createdAt };
    }),
  ];
  return clips.sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, limit);
}
