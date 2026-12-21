import "server-only";
import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { schemeTrendNotes, trendThemes } from "@/lib/db/schema";
import { trendsReady } from "./ready";
import type { TrendContext } from "./rules";
import { schemeNoteText, schemeThemes } from "./scheme-note";
import { safeError } from "@/lib/log/safe-error";

// A scheme's studio note on the approved themes it leans to, such as "Leans to this month's trends: warm clay
// neutrals (rising) and honed travertine (steady)." Worked out from the scheme's direction vector, palette and
// materials, with no AI call. Shown on the scheme's card on the Schemes page, never to clients.

/**
 * Saves (or clears) a scheme's trend note. With trends off for the project the note is removed, so a scheme re-picked
 * with trends off never keeps an old one. Does nothing before the migration, and never fails the scheme.
 */
export async function saveSchemeTrendNote(studioId: string, schemeId: string, ctx: TrendContext | null, direction: { vector: number[]; palette: { hex: string }[]; materials: string[] }) {
  try {
    if (!(await trendsReady())) return;
    if (!ctx) {
      await db.delete(schemeTrendNotes).where(and(eq(schemeTrendNotes.studioId, studioId), eq(schemeTrendNotes.schemeId, schemeId)));
      return;
    }
    const sims = await db
      .select({ id: trendThemes.id, sim: sql<number>`1 - (${trendThemes.embedding} <=> ${JSON.stringify(direction.vector)}::vector)`.mapWith(Number) })
      .from(trendThemes)
      .where(and(eq(trendThemes.studioId, studioId), inArray(trendThemes.id, ctx.themes.map((t) => t.id)), isNotNull(trendThemes.embedding)));
    const note = schemeNoteText(schemeThemes(ctx.themes, { palette: direction.palette, materials: direction.materials, similarity: Object.fromEntries(sims.map((s) => [s.id, s.sim])) }));
    if (!note) {
      await db.delete(schemeTrendNotes).where(and(eq(schemeTrendNotes.studioId, studioId), eq(schemeTrendNotes.schemeId, schemeId)));
      return;
    }
    await db
      .insert(schemeTrendNotes)
      .values({ schemeId, studioId, briefId: ctx.briefId, note })
      .onConflictDoUpdate({ target: schemeTrendNotes.schemeId, set: { note, briefId: ctx.briefId, createdAt: new Date() } });
  } catch (error) {
    console.error("Saving a scheme's trend note failed", safeError(error));
  }
}
