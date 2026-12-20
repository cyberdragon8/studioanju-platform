import "server-only";
import { and, asc, eq, gt, isNull, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { listingImportTickets, projectPhotos, propertyListings } from "@/lib/db/schema";
import { checkImportTicket, hashImportTicket, looksLikeImportTicket, newImportTicket, type TicketCheck } from "./import-ticket";
import { listingsReady } from "./ready";

// Import tickets need their own table (migration 0041_listing_import_tickets). Until it has run, the one click
// import through the Web Clipper stays hidden and The Property offers the other ways in.
let known = false;

export async function importTicketsReady(): Promise<boolean> {
  if (known) return true;
  if (!(await listingsReady())) return false;
  try {
    const rows = await db.execute<{ ready: boolean }>(sql`select to_regclass('public.listing_import_tickets') is not null as ready`);
    known = Boolean(rows.rows[0]?.ready);
  } catch {
    return false;
  }
  return known;
}

export async function createImportTicket(input: { studioId: string; projectId: string; userId: string }) {
  const { ticket, hash, expiresAt } = newImportTicket();
  const [row] = await db.insert(listingImportTickets).values({ ...input, ticketHash: hash, expiresAt }).returning({ id: listingImportTickets.id });
  return { id: row.id, ticket, expiresAt };
}

/**
 * Uses a ticket up. One statement marks it used only if it is unused, in date and belongs to this person in this
 * studio, so a ticket sent twice side by side starts one import. Returns the ticket, or why it was refused.
 */
export async function claimImportTicket(ticket: unknown, who: { studioId: string; userId: string }): Promise<{ ok: true; id: string; projectId: string } | { ok: false; reason: Exclude<TicketCheck, "ok"> }> {
  if (!looksLikeImportTicket(ticket)) return { ok: false, reason: "missing" };
  const hash = hashImportTicket(ticket);
  const now = new Date();
  const [claimed] = await db
    .update(listingImportTickets)
    .set({ usedAt: now })
    .where(and(eq(listingImportTickets.ticketHash, hash), eq(listingImportTickets.studioId, who.studioId), eq(listingImportTickets.userId, who.userId), isNull(listingImportTickets.usedAt), gt(listingImportTickets.expiresAt, now)))
    .returning({ id: listingImportTickets.id, projectId: listingImportTickets.projectId });
  if (claimed) return { ok: true, ...claimed };
  const [row] = await db.select().from(listingImportTickets).where(eq(listingImportTickets.ticketHash, hash)).limit(1);
  const reason = checkImportTicket(row, who, now);
  return { ok: false, reason: reason === "ok" ? "used" : reason };
}

export const linkTicketToListing = (ticketId: string, listingId: string) => db.update(listingImportTickets).set({ listingId }).where(eq(listingImportTickets.id, ticketId));

/** The ticket that started this listing, for this person, if any. Only listings started from a ticket import by themselves. */
export async function ticketForListing(studioId: string, userId: string, listingId: string) {
  const [row] = await db
    .select({ id: listingImportTickets.id })
    .from(listingImportTickets)
    .where(and(eq(listingImportTickets.studioId, studioId), eq(listingImportTickets.userId, userId), eq(listingImportTickets.listingId, listingId)))
    .limit(1);
  return row ?? null;
}

export type ImportTicketStatus =
  | { state: "waiting" }
  | { state: "expired" }
  | { state: "receiving"; files: number }
  | { state: "done"; photos: number; floorPlans: number; photoIds: string[] }
  | { state: "missing" };

/** How an import is going, for The Property card while it waits. Only the person who started it can ask. */
export async function importTicketStatus(studioId: string, userId: string, projectId: string, ticketId: string): Promise<ImportTicketStatus> {
  const [row] = await db
    .select({ usedAt: listingImportTickets.usedAt, expiresAt: listingImportTickets.expiresAt, listingId: listingImportTickets.listingId, status: propertyListings.status, items: propertyListings.items, summary: propertyListings.summary })
    .from(listingImportTickets)
    .leftJoin(propertyListings, eq(propertyListings.id, listingImportTickets.listingId))
    .where(and(eq(listingImportTickets.id, ticketId), eq(listingImportTickets.studioId, studioId), eq(listingImportTickets.userId, userId), eq(listingImportTickets.projectId, projectId)))
    .limit(1);
  if (!row) return { state: "missing" };
  if (!row.usedAt) return row.expiresAt.getTime() <= Date.now() ? { state: "expired" } : { state: "waiting" };
  if (!row.listingId || row.status !== "imported") return { state: "receiving", files: row.items?.length ?? 0 };
  const photos = await db
    .select({ id: projectPhotos.id })
    .from(projectPhotos)
    .where(and(eq(projectPhotos.studioId, studioId), eq(projectPhotos.listingId, row.listingId)))
    .orderBy(asc(projectPhotos.sortOrder))
    .limit(8);
  return { state: "done", photos: row.summary?.photos ?? 0, floorPlans: row.summary?.floorPlans ?? 0, photoIds: photos.map((p) => p.id) };
}
