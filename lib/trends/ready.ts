import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";

let ready: { value: boolean; at: number } | null = null;

/**
 * Whether the Trends tables exist. Until their migration is run, the Trends page says it is not ready yet and
 * selection behaves exactly as before: nothing reads these tables. A yes is kept for good; a no is checked again
 * after five minutes.
 */
export async function trendsReady(): Promise<boolean> {
  if (ready && (ready.value || Date.now() - ready.at < 5 * 60_000)) return ready.value;
  try {
    const rows = await db.execute<{ ok: boolean }>(
      sql`select (to_regclass('public.trend_sources') is not null and to_regclass('public.trend_items') is not null and to_regclass('public.trend_briefs') is not null and to_regclass('public.trend_themes') is not null and to_regclass('public.studio_trend_settings') is not null and to_regclass('public.project_trend_settings') is not null and to_regclass('public.scheme_trend_notes') is not null) as ok`,
    );
    ready = { value: Boolean(rows.rows[0]?.ok), at: Date.now() };
  } catch {
    ready = { value: false, at: Date.now() };
  }
  return ready.value;
}
