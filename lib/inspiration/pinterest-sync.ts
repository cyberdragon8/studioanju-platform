import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { inspirationItems, pinterestBoards } from "@/lib/db/schema";
import { FetchBlockedError, safeFetch } from "@/lib/net/safe-fetch";
import { mapLimit } from "./analysis";
import { MAX_IMAGE_BYTES } from "./image-type";
import { parseBoardFeed, parseBoardUrl } from "./pinterest";
import { storeImage } from "./store";
import { safeError } from "@/lib/log/safe-error";

type Board = typeof pinterestBoards.$inferSelect;

// Imports pins that are on the board's public feed and not yet in the project. Returns how many were added.
export async function syncBoard(board: Board): Promise<{ ok: true; added: number } | { ok: false; error: string }> {
  const where = eq(pinterestBoards.id, board.id);
  const fail = async (error: string) => {
    await db.update(pinterestBoards).set({ lastSyncError: error, lastSyncedAt: new Date() }).where(where);
    return { ok: false as const, error };
  };

  const ref = parseBoardUrl(board.url);
  if (!ref) return fail("This does not look like a Pinterest board link.");

  let feed;
  try {
    const response = await safeFetch(ref.feedUrl, { maxBytes: 2 * 1024 * 1024, accept: "application/rss+xml, text/xml" });
    feed = parseBoardFeed(response.body.toString("utf8"));
  } catch (error) {
    return fail(error instanceof FetchBlockedError ? "Pinterest did not return this board. Check the link, and that the board is public, not secret." : "Pinterest could not be reached. Try again later.");
  }

  const known = feed.pins.length
    ? await db
        .select({ externalId: inspirationItems.externalId })
        .from(inspirationItems)
        .where(and(eq(inspirationItems.projectId, board.projectId), inArray(inspirationItems.externalId, feed.pins.map((p) => p.externalId))))
    : [];
  const seen = new Set(known.map((k) => k.externalId));
  const fresh = feed.pins.filter((p) => !seen.has(p.externalId));

  let added = 0;
  await mapLimit(fresh, 4, async (pin) => {
    try {
      const image = await safeFetch(pin.imageUrl, { maxBytes: MAX_IMAGE_BYTES, accept: "image/*" });
      const stored = await storeImage(board.studioId, board.projectId, image.body);
      const inserted = await db
        .insert(inspirationItems)
        .values({ studioId: board.studioId, projectId: board.projectId, roomId: board.roomId, source: "pinterest", sourceUrl: pin.link, title: pin.title || null, pinterestBoardId: board.id, externalId: pin.externalId, ...stored })
        .onConflictDoNothing()
        .returning({ id: inspirationItems.id });
      if (inserted.length) added++;
    } catch (error) {
      console.error("Pin import failed", pin.externalId, safeError(error));
    }
  });

  await db.update(pinterestBoards).set({ title: feed.title || board.title, lastSyncedAt: new Date(), lastSyncError: null }).where(where);
  return { ok: true, added };
}
