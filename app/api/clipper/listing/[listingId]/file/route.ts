import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { authenticateClipper, json, preflight } from "@/lib/clipper/auth";
import { db } from "@/lib/db";
import { propertyListings } from "@/lib/db/schema";
import { removeStoredFile } from "@/lib/inspiration/store";
import { fromListingPictureServer } from "@/lib/listings/import-ticket";
import { ticketForListing } from "@/lib/listings/import-tickets";
import { listingsReady } from "@/lib/listings/ready";
import { getListing, NotAListingFileError, stagedItem, storeListingFile } from "@/lib/listings/store";
import { MAX_LISTING_FILES } from "@/lib/listings/tags";
import { listRooms } from "@/lib/projects/queries";
import { listingFileQuery } from "@/lib/validation/listings";

// Takes one photo or floor plan of a clipped listing. The designer's browser fetched it from the listing page they
// were viewing and sends the bytes here. The bytes decide whether it is kept: JPG, PNG, WebP or PDF only.

export const OPTIONS = preflight;
export const maxDuration = 30;

// A listing has up to 60 files, so the hourly allowance is larger than for product clips.
const FILE_LIMIT = { max: 900, windowSeconds: 3600 };
// Below the platform's request size limit. The extension makes larger pictures smaller before sending.
const MAX_BYTES = 4 * 1024 * 1024;
// Files are only taken for a listing started in the last two hours.
const OPEN_FOR_MS = 2 * 60 * 60 * 1000;

export async function POST(request: Request, { params }: { params: Promise<{ listingId: string }> }) {
  const auth = await authenticateClipper(request, "listing.clip", FILE_LIMIT);
  if ("response" in auth) return auth.response;
  const { ctx } = auth;
  const { listingId } = await params;
  if (!ctx.canManageProjects || !z.uuid().safeParse(listingId).success || !(await listingsReady())) return json(request, 404, { error: "That listing no longer exists." });

  const listing = await getListing(ctx.studio.id, listingId);
  if (!listing || listing.source !== "clipper" || listing.status !== "staged" || Date.now() - listing.createdAt.getTime() > OPEN_FOR_MS) return json(request, 404, { error: "That listing is closed. Clip it again." });
  if (listing.items.length >= MAX_LISTING_FILES) return json(request, 409, { error: `A listing can have up to ${MAX_LISTING_FILES} photos and floor plans.` });

  // A one click import only takes pictures the browser downloaded from realestate.com.au's own picture server.
  const search = new URL(request.url).searchParams;
  if ((await ticketForListing(ctx.studio.id, ctx.user.id, listingId)) && !fromListingPictureServer(search.get("from"))) return json(request, 422, { error: "Only photos from the listing's own picture server can be sent." });

  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > MAX_BYTES) return json(request, 413, { error: "That picture is too large to send." });
  const bytes = Buffer.from(await request.arrayBuffer().catch(() => new ArrayBuffer(0)));
  if (!bytes.byteLength) return json(request, 400, { error: "Nothing was sent." });
  if (bytes.byteLength > MAX_BYTES) return json(request, 413, { error: "That picture is too large to send." });

  const query = listingFileQuery.parse({ kind: search.get("kind") ?? undefined, caption: search.get("caption") ?? undefined });
  let stored;
  try {
    stored = await storeListingFile(ctx.studio.id, listing.projectId, bytes);
  } catch (error) {
    if (error instanceof NotAListingFileError) return json(request, 415, { error: error.message });
    throw error;
  }
  const rooms = (await listRooms(ctx.studio.id, listing.projectId)).map((r) => ({ id: r.id, name: r.name, type: r.type }));
  const item = stagedItem(stored, { caption: query.caption, floorPlan: query.kind === "floor_plan" }, rooms);
  // Added in one statement, so files sent side by side are all kept, and never past the limit.
  const [row] = await db
    .update(propertyListings)
    .set({ items: sql`${propertyListings.items} || ${JSON.stringify([item])}::jsonb` })
    .where(and(eq(propertyListings.id, listingId), eq(propertyListings.studioId, ctx.studio.id), eq(propertyListings.status, "staged"), sql`jsonb_array_length(${propertyListings.items}) < ${MAX_LISTING_FILES}::int`))
    .returning({ count: sql<number>`jsonb_array_length(${propertyListings.items})::int` });
  if (!row) {
    await removeStoredFile(stored.pathname);
    return json(request, 409, { error: `A listing can have up to ${MAX_LISTING_FILES} photos and floor plans.` });
  }
  return json(request, 201, { count: row.count });
}
