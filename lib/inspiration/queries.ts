import "server-only";
import { and, asc, desc, eq, isNull } from "drizzle-orm";
import { db } from "@/lib/db";
import { inspirationItems, pinterestBoards, styleProfiles } from "@/lib/db/schema";

// As with projects, every query takes the studio id and filters on it.

const itemColumns = {
  id: inspirationItems.id,
  projectId: inspirationItems.projectId,
  roomId: inspirationItems.roomId,
  source: inspirationItems.source,
  sourceUrl: inspirationItems.sourceUrl,
  title: inspirationItems.title,
  note: inspirationItems.note,
  prompt: inspirationItems.prompt,
  blobPathname: inspirationItems.blobPathname,
  contentType: inspirationItems.contentType,
  onMoodboard: inspirationItems.onMoodboard,
  status: inspirationItems.status,
  analysis: inspirationItems.analysis,
  createdAt: inspirationItems.createdAt,
};

export function listInspiration(studioId: string, projectId: string) {
  return db
    .select(itemColumns)
    .from(inspirationItems)
    .where(and(eq(inspirationItems.studioId, studioId), eq(inspirationItems.projectId, projectId)))
    .orderBy(desc(inspirationItems.createdAt));
}

export async function getInspirationItem(studioId: string, id: string) {
  const rows = await db.select(itemColumns).from(inspirationItems).where(and(eq(inspirationItems.studioId, studioId), eq(inspirationItems.id, id))).limit(1);
  return rows[0] ?? null;
}

export function listBoards(studioId: string, projectId: string) {
  return db
    .select()
    .from(pinterestBoards)
    .where(and(eq(pinterestBoards.studioId, studioId), eq(pinterestBoards.projectId, projectId)))
    .orderBy(asc(pinterestBoards.createdAt));
}

export async function getBoard(studioId: string, projectId: string, id: string) {
  const rows = await db
    .select()
    .from(pinterestBoards)
    .where(and(eq(pinterestBoards.studioId, studioId), eq(pinterestBoards.projectId, projectId), eq(pinterestBoards.id, id)))
    .limit(1);
  return rows[0] ?? null;
}

export async function getStyleProfile(studioId: string, projectId: string, roomId: string | null) {
  const rows = await db
    .select({ id: styleProfiles.id, content: styleProfiles.content, updatedAt: styleProfiles.updatedAt })
    .from(styleProfiles)
    .where(and(eq(styleProfiles.studioId, studioId), eq(styleProfiles.projectId, projectId), roomId ? eq(styleProfiles.roomId, roomId) : isNull(styleProfiles.roomId)))
    .limit(1);
  return rows[0] ?? null;
}

/**
 * The style profile to show for a project or one room. A room without its own profile shows the whole project's,
 * so Inspiration and Moodboard always show the same look. `own` is the saved row for this scope, if any.
 */
export async function getShownStyleProfile(studioId: string, projectId: string, roomId: string | null) {
  const [own, project] = await Promise.all([getStyleProfile(studioId, projectId, roomId), roomId ? getStyleProfile(studioId, projectId, null) : Promise.resolve(null)]);
  const shown = own ?? project;
  return { own, content: shown?.content ?? null, fromProject: !own && Boolean(project) };
}
