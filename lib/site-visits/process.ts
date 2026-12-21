import "server-only";
import { reindexNow } from "@/lib/knowledge/sync";
import { and, eq, isNull } from "drizzle-orm";
import { draftSiteVisit, transcribeVoiceNote, type VisitAiItem } from "@/lib/ai/site-visit";
import { db } from "@/lib/db";
import { projects, siteVisitItems, siteVisits } from "@/lib/db/schema";
import { listRooms } from "@/lib/projects/queries";
import { readPrivateFile } from "@/lib/storage";
import { getVisitById, listVisitItems } from "./queries";
import { safeError } from "@/lib/log/safe-error";

// The most photos sent to the model in one go. Photos are resized on the phone to about 2000 pixels first.
const MAX_PHOTOS = 12;

export async function listUntranscribed(studioId: string, visitId: string) {
  const rows = await db
    .select({ id: siteVisitItems.id })
    .from(siteVisitItems)
    .where(and(eq(siteVisitItems.studioId, studioId), eq(siteVisitItems.visitId, visitId), eq(siteVisitItems.kind, "voice"), isNull(siteVisitItems.transcribedAt)));
  return rows.map((r) => r.id);
}

// Transcribes one voice note. A note that cannot be transcribed is marked done with no text, so one bad
// recording never holds up the rest of the visit.
export async function transcribeItem(studioId: string, itemId: string) {
  const where = and(eq(siteVisitItems.studioId, studioId), eq(siteVisitItems.id, itemId));
  const [item] = await db.select().from(siteVisitItems).where(where).limit(1);
  if (!item?.blobPathname) return;
  let text: string | null = null;
  try {
    text = (await transcribeVoiceNote(await readPrivateFile(item.blobPathname))) || null;
  } catch (error) {
    console.error("Voice note transcription failed", safeError(error));
  }
  await db.update(siteVisitItems).set({ text, transcribedAt: new Date() }).where(where);
}

// Reads everything captured on the visit and saves a draft for review. Nothing is applied to the project here.
export async function draftVisit(studioId: string, visitId: string) {
  const where = and(eq(siteVisits.studioId, studioId), eq(siteVisits.id, visitId));
  try {
    const visit = await getVisitById(studioId, visitId);
    if (!visit) return;
    const [project] = await db.select().from(projects).where(and(eq(projects.studioId, studioId), eq(projects.id, visit.projectId))).limit(1);
    if (!project) return;
    const [rooms, items] = await Promise.all([listRooms(studioId, visit.projectId), listVisitItems(studioId, visitId)]);
    const roomNames = new Map(rooms.map((r) => [r.id, r.name]));
    const roomOf = (i: { roomId: string | null; roomName: string | null }) => (i.roomId ? roomNames.get(i.roomId) ?? null : null) ?? i.roomName;

    const aiItems: VisitAiItem[] = items
      .filter((i) => i.kind !== "photo" && (i.text || i.measurement))
      .map((i) => ({ kind: i.kind as VisitAiItem["kind"], roomName: roomOf(i), text: i.text, measurement: i.measurement }));
    const photos = [];
    for (const p of items.filter((i) => i.kind === "photo" && i.blobPathname).slice(0, MAX_PHOTOS)) {
      const data = await readPrivateFile(p.blobPathname!).catch(() => null);
      if (data) photos.push({ roomName: roomOf(p), data, contentType: p.contentType ?? "image/jpeg" });
    }
    if (!aiItems.length && !photos.length) throw new UserFacingError("Nothing was captured on this visit. Add a note, measurement, photo or voice note first.");

    const draft = await draftSiteVisit({
      projectName: project.name,
      brief: project.brief,
      scope: project.scope,
      constraints: project.constraints,
      existingRooms: rooms.map((r) => r.name),
      items: aiItems,
      photos,
    });
    await db.update(siteVisits).set({ draft, summary: draft.summary || null, status: "ready", error: null }).where(where);
    await reindexNow(studioId, { type: "site_visit", id: visitId });
  } catch (error) {
    console.error("Site visit processing failed", safeError(error));
    const message = error instanceof UserFacingError ? error.message : "The visit could not be read just now. Try again, or add the details by hand.";
    await db.update(siteVisits).set({ status: "failed", error: message }).where(where);
  }
}

class UserFacingError extends Error {}
