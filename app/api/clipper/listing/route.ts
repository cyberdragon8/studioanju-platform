import { authenticateClipper, CLIP_LIMIT, json, preflight } from "@/lib/clipper/auth";
import { audit } from "@/lib/db/audit";
import { listingsReady } from "@/lib/listings/ready";
import { createListing } from "@/lib/listings/store";
import { domainListingId, listingSite } from "@/lib/listings/tags";
import { getProject } from "@/lib/projects/queries";
import { listingClipSchema } from "@/lib/validation/listings";

// Starts a listing clipped from the page the designer has open in their own browser. Only the listing's facts
// arrive here. The extension then sends each photo and floor plan it fetched in the browser, one at a time, to
// ./[listingId]/file. The server never visits realestate.com.au or domain.com.au.

export const OPTIONS = preflight;

export async function POST(request: Request) {
  const auth = await authenticateClipper(request, "listing.clip", CLIP_LIMIT);
  if ("response" in auth) return auth.response;
  const { ctx } = auth;
  if (!ctx.canManageProjects) return json(request, 403, { error: "Your role cannot add photos to projects." });
  if (!(await listingsReady())) return json(request, 409, { error: "Site Photos is not switched on for your studio yet." });

  const body = await request.json().catch(() => null);
  const parsed = listingClipSchema.safeParse(body);
  if (!parsed.success) return json(request, 400, { error: parsed.error.issues[0]?.message ?? "That listing could not be read." });
  const d = parsed.data;
  if (!(await getProject(ctx.studio.id, d.projectId))) return json(request, 404, { error: "That project no longer exists." });

  const site = listingSite(d.url);
  const externalId = site === "domain" ? domainListingId(d.url) : (new URL(d.url).pathname.match(/-(\d{6,12})\/?$/)?.[1] ?? null);
  const listingId = await createListing({ studioId: ctx.studio.id, projectId: d.projectId, userId: ctx.user.id, source: "clipper", facts: { url: d.url, externalId, address: d.address, bedrooms: d.bedrooms, bathrooms: d.bathrooms, carSpaces: d.carSpaces, landSizeM2: d.landSizeM2 }, items: [] });
  await audit({ studioId: ctx.studio.id, userId: ctx.user.id, action: "listing.staged", targetType: "property_listing", targetId: listingId, meta: { projectId: d.projectId, source: "clipper", site, files: d.files } });
  return json(request, 201, { listingId, path: `/projects/${d.projectId}/photos?listing=${listingId}` });
}
