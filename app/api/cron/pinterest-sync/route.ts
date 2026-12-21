import { cronAuthorised } from "@/lib/security/cron-auth";
import { asc, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { pinterestBoards } from "@/lib/db/schema";
import { analysePending } from "@/lib/inspiration/analysis";
import { syncBoard } from "@/lib/inspiration/pinterest-sync";

export const maxDuration = 300;

// Runs daily from Vercel Cron. Brings new pins in from linked boards, least recently synced first.
export async function GET(request: Request) {
  if (!cronAuthorised(request)) return new Response("Unauthorized", { status: 401 });

  const boards = await db.select().from(pinterestBoards).orderBy(sql`${pinterestBoards.lastSyncedAt} asc nulls first`, asc(pinterestBoards.createdAt)).limit(40);
  let added = 0;
  const touched = new Map<string, string>();
  for (const board of boards) {
    const result = await syncBoard(board);
    if (result.ok && result.added) {
      added += result.added;
      touched.set(board.projectId, board.studioId);
    }
  }
  for (const [projectId, studioId] of touched) await analysePending(studioId, projectId, 25);
  return Response.json({ boards: boards.length, added });
}
