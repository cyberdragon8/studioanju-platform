import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";

// The photo tour needs its own tables (migration 0034_photo_tour) and the build columns (0047_photo_tour_build).
// Until both migrations have run, every part of the feature stays hidden: the menu entry, the page, the
// presentation section and the client portal. Once they are found the answer is kept for the life of the server,
// so this costs one query per server start.
let known = false;

export async function photoTourReady(): Promise<boolean> {
  if (known) return true;
  try {
    const rows = await db.execute<{ ready: boolean }>(sql`select to_regclass('public.photo_tours') is not null and to_regclass('public.photo_tour_rooms') is not null and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'photo_tour_rooms' and column_name = 'source') as ready`);
    known = Boolean(rows.rows[0]?.ready);
  } catch {
    return false;
  }
  return known;
}
