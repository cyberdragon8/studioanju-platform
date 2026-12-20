import { authenticateClipper, CLIP_LIMIT, json, preflight, type ClipperContext } from "@/lib/clipper/auth";
import { audit } from "@/lib/db/audit";
import { ticketRefusal } from "@/lib/listings/import-ticket";
import { claimImportTicket, importTicketsReady, linkTicketToListing } from "@/lib/listings/import-tickets";
import { listingsReady } from "@/lib/listings/ready";
import { createListing } from "@/lib/listings/store";
import { domainListingId, listingSite } from "@/lib/listings/tags";
import { getProject } from "@/lib/projects/queries";
import { allowRequest } from "@/lib/security/rate-limit";
import { listingClipSchema, listingTicketSchema } from "@/lib/validation/listings";

// Starts a listing clipped from the page the designer has open in their own browser. Only the listing's facts
// arrive here. The extension then sends each photo and floor plan it fetched in the browser, one at a time, to
// ./[listingId]/file. The server never visits realestate.com.au or domain.com.au.
//
// With a ticket, it is the one click import from The Property: the ticket names the project, is used up here, and
// the listing is imported straight away once the files are in (./[listingId]/finish).

export const OPTIONS = preflight;

const reaListingId = (url: string) => new URL(url).pathname.match(/-(\d{6,12})\/?$/)?.[1] ?? null;

export async function POST(request: Request) {
  const auth = await authenticateClipper(request, "listing.clip", CLIP_LIMIT);
  if ("response" in auth) return auth.response;
  const { ctx } = auth;
  if (!ctx.canManageProjects) return json(request, 403, { error: "Your role cannot add photos to projects." });
  if (!(await listingsReady())) return json(request, 409, { error: "Site Photos is not switched on for your studio yet." });

  const body = await request.json().catch(() => null);
  if (body && typeof body === "object" && "ticket" in body) return startFromTicket(request, ctx, body);

  const parsed = listingClipSchema.safeParse(body);
  if (!parsed.success) return json(request, 400, { error: parsed.error.issues[0]?.message ?? "That listing could not be read." });
  const d = parsed.data;
  if (!(await getProject(ctx.studio.id, d.projectId))) return json(request, 404, { error: "That project no longer exists." });

  const site = listingSite(d.url);
  const externalId = site === "domain" ? domainListingId(d.url) : reaListingId(d.url);
  const listingId = await createListing({ studioId: ctx.studio.id, projectId: d.projectId, userId: ctx.user.id, source: "clipper", facts: { url: d.url, externalId, address: d.address, bedrooms: d.bedrooms, bathrooms: d.bathrooms, carSpaces: d.carSpaces, landSizeM2: d.landSizeM2 }, items: [] });
  await audit({ studioId: ctx.studio.id, userId: ctx.user.id, action: "listing.staged", targetType: "property_listing", targetId: listingId, meta: { projectId: d.projectId, source: "clipper", site, files: d.files } });
  return json(request, 201, { listingId, path: `/projects/${d.projectId}/photos?listing=${listingId}` });
}

async function startFromTicket(request: Request, ctx: ClipperContext, body: unknown) {
  if (!(await importTicketsReady())) return json(request, 409, { error: "One click import is not switched on for your studio yet." });
  // Tickets tried are counted, so they cannot be guessed at speed even with a working connection.
  if (!(await allowRequest(`import-ticket-use:${ctx.tokenId}`, 20, 600))) return json(request, 429, { error: "Too many imports were tried. Wait a few minutes and try again." });
  const parsed = listingTicketSchema.safeParse(body);
  if (!parsed.success) return json(request, 400, { error: parsed.error.issues[0]?.message ?? "That listing could not be read." });
  const d = parsed.data;

  const claim = await claimImportTicket(d.ticket, { studioId: ctx.studio.id, userId: ctx.user.id });
  if (!claim.ok) {
    const refusal = ticketRefusal[claim.reason];
    return json(request, refusal.status, { error: refusal.error });
  }
  if (!(await getProject(ctx.studio.id, claim.projectId))) return json(request, 404, { error: "That project no longer exists." });

  const listingId = await createListing({ studioId: ctx.studio.id, projectId: claim.projectId, userId: ctx.user.id, source: "clipper", facts: { url: d.url, externalId: reaListingId(d.url), address: d.address, bedrooms: d.bedrooms, bathrooms: d.bathrooms, carSpaces: d.carSpaces, landSizeM2: d.landSizeM2 }, items: [] });
  await linkTicketToListing(claim.id, listingId);
  await audit({ studioId: ctx.studio.id, userId: ctx.user.id, action: "listing.staged", targetType: "property_listing", targetId: listingId, meta: { projectId: claim.projectId, source: "clipper", site: "realestate", files: d.files, ticketId: claim.id } });
  return json(request, 201, { listingId, oneClick: true, path: `/projects/${claim.projectId}/brief` });
}
