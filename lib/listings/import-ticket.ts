import { createHash, randomBytes } from "node:crypto";

// The one time ticket behind Import Photos and Floor Plan. Pure, so it is covered by unit tests. The ticket is 32
// random bytes, shown to the designer's own browser once. Only its hash is stored, so a copy of the database cannot
// be used to send photos into a project.

export const TICKET_PREFIX = "sai_";
export const TICKET_MINUTES = 15;
const TICKET_PATTERN = /^sai_[A-Za-z0-9_-]{43}$/;

export function newImportTicket(now: Date = new Date()): { ticket: string; hash: string; expiresAt: Date } {
  const ticket = `${TICKET_PREFIX}${randomBytes(32).toString("base64url")}`;
  return { ticket, hash: hashImportTicket(ticket), expiresAt: new Date(now.getTime() + TICKET_MINUTES * 60_000) };
}

export const hashImportTicket = (ticket: string) => createHash("sha256").update(ticket, "utf8").digest("hex");

export const looksLikeImportTicket = (value: unknown): value is string => typeof value === "string" && TICKET_PATTERN.test(value);

export type TicketRow = { studioId: string; projectId: string; userId: string; expiresAt: Date; usedAt: Date | null };
export type TicketCheck = "ok" | "missing" | "used" | "expired" | "not_yours";

/** Whether a stored ticket may be used now by this person in this studio. The claim in the database checks the same. */
export function checkImportTicket(row: TicketRow | null | undefined, who: { studioId: string; userId: string }, now: Date = new Date()): TicketCheck {
  if (!row) return "missing";
  if (row.studioId !== who.studioId || row.userId !== who.userId) return "not_yours";
  if (row.usedAt) return "used";
  if (row.expiresAt.getTime() <= now.getTime()) return "expired";
  return "ok";
}

/** What the Web Clipper shows when a ticket is refused. */
export const ticketRefusal: Record<Exclude<TicketCheck, "ok">, { status: number; error: string }> = {
  missing: { status: 403, error: "This import was not started from Studio Anju. Choose Import Photos and Floor Plan on The Property again." },
  not_yours: { status: 403, error: "This import was started by someone else. Choose Import Photos and Floor Plan on The Property again." },
  used: { status: 410, error: "This import has already been used. Choose Import Photos and Floor Plan on The Property again." },
  expired: { status: 410, error: "This import ran out of time. Choose Import Photos and Floor Plan on The Property again." },
};

// realestate.com.au's picture server. The one click import only takes pictures the browser downloaded from it.
const PICTURE_SERVER = /^([a-z0-9-]+\.)*reastatic\.net$/i;

/** Whether the address a picture was downloaded from is on the listing site's own picture server. */
export function fromListingPictureServer(url: string | null | undefined): boolean {
  try {
    const u = new URL(url ?? "");
    return u.protocol === "https:" && PICTURE_SERVER.test(u.hostname);
  } catch {
    return false;
  }
}
