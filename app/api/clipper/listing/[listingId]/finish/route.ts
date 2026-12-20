import { z } from "zod";
import { authenticateClipper, CLIP_LIMIT, json, preflight } from "@/lib/clipper/auth";
import { importEverything } from "@/lib/listings/import";
import { ticketForListing } from "@/lib/listings/import-tickets";
import { listingsReady } from "@/lib/listings/ready";
import { getListing } from "@/lib/listings/store";

// The last step of the one click import from The Property. Once the Web Clipper has sent every photo and floor plan
// it read from the home's page, this imports them all: photos to Site Photos, sorted by room where possible, and
// floor plans to Plans, where they are read for room sizes. Only for a listing started with a ticket, by the person
// who made the ticket. Clipped listings without a ticket still wait in the picker on Site Photos.

export const OPTIONS = preflight;
export const maxDuration = 60;

export async function POST(request: Request, { params }: { params: Promise<{ listingId: string }> }) {
  const auth = await authenticateClipper(request, "listing.clip", CLIP_LIMIT);
  if ("response" in auth) return auth.response;
  const { ctx } = auth;
  const { listingId } = await params;
  if (!ctx.canManageProjects || !z.uuid().safeParse(listingId).success || !(await listingsReady())) return json(request, 404, { error: "That listing no longer exists." });

  const [listing, ticket] = await Promise.all([getListing(ctx.studio.id, listingId), ticketForListing(ctx.studio.id, ctx.user.id, listingId)]);
  if (!listing || !ticket || listing.source !== "clipper") return json(request, 404, { error: "That listing no longer exists." });
  if (listing.status !== "staged") return json(request, 409, { error: "This listing has already been imported." });
  if (!listing.items.length) return json(request, 400, { error: "No photos or floor plans arrived." });

  const summary = await importEverything({ studioId: ctx.studio.id, userId: ctx.user.id }, listing);
  if (!summary) return json(request, 409, { error: "This listing has already been imported." });
  return json(request, 200, { photos: summary.photos, floorPlans: summary.floorPlans, path: `/projects/${listing.projectId}/brief` });
}
