import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";

// Site Photos and the property listing import need their own tables (migration 0037_property_listing). Until the
// migration has run, every part of the feature stays hidden: the menu entry, the page's import, the Property
// Listing tile on Add Inspiration and the From a Listing option on Floor Plans. Once the tables are found the
// answer is kept for the life of the server, so this costs one query per server start.
let known = false;

export async function listingsReady(): Promise<boolean> {
  if (known) return true;
  try {
    const rows = await db.execute<{ ready: boolean }>(sql`select to_regclass('public.property_listings') is not null and to_regclass('public.project_photos') is not null as ready`);
    known = Boolean(rows.rows[0]?.ready);
  } catch {
    return false;
  }
  return known;
}
