import "server-only";
import { reindexNow } from "@/lib/knowledge/sync";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { summariseMeeting, transcribeMeetingAudio } from "@/lib/ai/meeting-notes";
import { db } from "@/lib/db";
import { meetingAudioParts, memberships, projectMeetings, projects, users } from "@/lib/db/schema";
import { listRooms } from "@/lib/projects/queries";
import { readPrivateFile } from "@/lib/storage";
import { meetingKindLabel } from "@/lib/validation/assistants";
import { getMeetingById, listAudioParts } from "./queries";
import { safeError } from "@/lib/log/safe-error";

// The background work for a meeting: transcribe each part of the recording, then draft the notes.
// Each function is one step of the workflow, records its own outcome and is safe to run again.

export async function listUntranscribedParts(studioId: string, meetingId: string) {
  const rows = await db
    .select({ id: meetingAudioParts.id })
    .from(meetingAudioParts)
    .where(and(eq(meetingAudioParts.studioId, studioId), eq(meetingAudioParts.meetingId, meetingId), isNull(meetingAudioParts.transcribedAt)));
  return rows.map((r) => r.id);
}

// A part that cannot be transcribed is marked done with no text, so one bad part never holds up the meeting.
export async function transcribePart(studioId: string, partId: string) {
  const where = and(eq(meetingAudioParts.studioId, studioId), eq(meetingAudioParts.id, partId));
  const [part] = await db.select().from(meetingAudioParts).where(where).limit(1);
  if (!part || part.transcribedAt) return;
  let transcript: string | null = null;
  try {
    transcript = (await transcribeMeetingAudio(await readPrivateFile(part.blobPathname))) || null;
  } catch (error) {
    console.error("Meeting audio transcription failed", safeError(error));
  }
  await db.update(meetingAudioParts).set({ transcript, transcribedAt: new Date() }).where(where);
}

const dayIn = new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Brisbane", year: "numeric", month: "2-digit", day: "2-digit" });
const weekdayIn = new Intl.DateTimeFormat("en-AU", { timeZone: "Australia/Brisbane", weekday: "long" });

class UserFacingError extends Error {}

// Joins the transcript, reads it with the typed notes and saves a draft for the designer. Nothing is applied here.
export async function draftMeeting(studioId: string, meetingId: string) {
  const where = and(eq(projectMeetings.studioId, studioId), eq(projectMeetings.id, meetingId));
  try {
    const meeting = await getMeetingById(studioId, meetingId);
    if (!meeting || meeting.status !== "processing") return;
    const [project] = await db.select().from(projects).where(and(eq(projects.studioId, studioId), eq(projects.id, meeting.projectId))).limit(1);
    if (!project) return;
    const [parts, rooms, team] = await Promise.all([
      listAudioParts(studioId, meetingId),
      listRooms(studioId, meeting.projectId),
      db
        .select({ id: users.id, name: users.name })
        .from(memberships)
        .innerJoin(users, eq(memberships.userId, users.id))
        .where(and(eq(memberships.studioId, studioId), inArray(memberships.role, ["studio_admin", "designer"]))),
    ]);

    const spoken = parts.map((p) => p.transcript?.trim()).filter(Boolean).join("\n\n");
    // A transcript deleted earlier stays deleted: it is only rebuilt when there is audio to rebuild it from.
    const transcript = parts.length ? spoken || null : meeting.transcript;
    const notes = meeting.notes?.trim() || null;
    if (!transcript && !notes) {
      throw new UserFacingError(parts.length ? "The recording could not be turned into text. Type or paste your notes below, then try again." : "There is nothing to read yet. Type or paste your notes, or add a recording.");
    }

    const owner = team.find((t) => t.id === meeting.createdBy)?.name ?? team[0]?.name ?? "The designer";
    const draft = await summariseMeeting({
      projectName: project.name,
      kind: meetingKindLabel(meeting.kind),
      heldOn: dayIn.format(meeting.heldAt),
      weekday: weekdayIn.format(meeting.heldAt),
      brief: project.brief,
      scope: project.scope,
      constraints: project.constraints,
      rooms: rooms.map((r) => ({ name: r.name, notes: r.notes })),
      team: team.map((t) => t.name),
      defaultOwner: owner,
      notes,
      transcript,
    });
    await db.update(projectMeetings).set({ transcript, draft, summary: draft.summary || null, status: "ready", error: null, updatedAt: new Date() }).where(where);
    await reindexNow(studioId, { type: "meeting", id: meetingId });
  } catch (error) {
    console.error("Meeting notes could not be drafted", safeError(error));
    const message = error instanceof UserFacingError ? error.message : "The meeting could not be summarised just now. Try again in a moment.";
    await db.update(projectMeetings).set({ status: "failed", error: message, updatedAt: new Date() }).where(where);
  }
}
