import { ArrowRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { smallAction } from "@/components/projects/workspace/ui";
import { notFound } from "next/navigation";
import { z } from "zod";
import { BriefChangeCard, MeetingRecordControls, MeetingWatcher, PendingMeeting, SummaryEditor, TaskCard } from "@/components/meetings/meeting-review";
import { SectionHeader } from "@/components/shell/page-header";
import { Panel, PanelList, Pill } from "@/components/ui/panel";
import { formatDateTime, formatFileSize } from "@/lib/format";
import { meetingDraftSchema } from "@/lib/meetings/draft";
import { getMeeting, listAudioParts } from "@/lib/meetings/queries";
import { loadProject } from "@/lib/projects/load";
import { listRooms } from "@/lib/projects/queries";
import { meetingKindLabel } from "@/lib/validation/assistants";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Meeting Notes" };

const card = "rise max-w-2xl rounded-xl bg-card p-5 shadow-[var(--shadow-soft)] ring-1";
const minutes = (seconds: number) => (seconds < 60 ? `${seconds} seconds` : `${Math.round(seconds / 60)} ${Math.round(seconds / 60) === 1 ? "minute" : "minutes"}`);

export default async function MeetingPage({ params }: { params: Promise<{ projectId: string; meetingId: string }> }) {
  const { ctx, project } = await loadProject(params);
  const { meetingId } = await params;
  const meeting = z.uuid().safeParse(meetingId).success ? await getMeeting(ctx.studio.id, project.id, meetingId) : null;
  if (!meeting) notFound();
  const [parts, rooms] = await Promise.all([listAudioParts(ctx.studio.id, meeting.id), listRooms(ctx.studio.id, project.id)]);
  const base = `/projects/${project.id}`;
  const parsed = meeting.status === "ready" ? meetingDraftSchema.safeParse(meeting.draft) : null;
  const draft = parsed?.success ? parsed.data : null;
  const done = parts.filter((p) => p.transcribedAt).length;
  const audioSeconds = parts.reduce((sum, p) => sum + (p.durationSeconds ?? 0), 0);
  const audioBytes = parts.reduce((sum, p) => sum + p.sizeBytes, 0);
  // The text each brief change would be applied to, as it stands now.
  const currentFor = (target: string, roomName: string | null) => (target === "room" ? (rooms.find((r) => r.name.toLowerCase() === (roomName ?? "").toLowerCase())?.notes ?? null) : target === "scope" ? project.scope : target === "constraints" ? project.constraints : project.brief);
  const waiting = draft ? draft.briefChanges.filter((c) => c.status === "pending").length + draft.tasks.filter((t) => t.status === "pending").length : 0;

  return (
    <>
      <SectionHeader back={{ href: `${base}/meetings`, label: "Back to Meeting Notes" }} title={meeting.title} intro={`${meetingKindLabel(meeting.kind)}, ${formatDateTime(meeting.heldAt)}`} route="/projects/[projectId]/meetings/[meetingId]" />

      {meeting.status === "processing" ? (
        <div role="status" className={`${card} ring-foreground/[0.06]`}>
          <MeetingWatcher />
          <h2 className="text-[1.25rem]">Writing Up Your Meeting</h2>
          {parts.length ? (
            <>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                The recording is being turned into text one part at a time, then summarised. A long meeting can take several minutes. The page updates by itself, and you can leave and come back.
              </p>
              <p className="mt-4 text-sm font-medium">{done < parts.length ? `Transcribed ${done} of ${parts.length} ${parts.length === 1 ? "part" : "parts"}` : "Transcribed. Writing the summary"}</p>
              <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-muted" role="progressbar" aria-label="Transcription progress" aria-valuemin={0} aria-valuemax={parts.length} aria-valuenow={done}>
                <div className="h-full rounded-full bg-brand transition-[width]" style={{ width: `${Math.max(6, Math.round((done / parts.length) * 100))}%` }} />
              </div>
            </>
          ) : (
            <>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">Your notes are being read. This usually takes under a minute. The page updates by itself.</p>
              <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                <div className="h-full w-1/3 animate-pulse rounded-full bg-brand" />
              </div>
            </>
          )}
        </div>
      ) : null}

      {meeting.status === "capturing" ? (
        <div className={`${card} ring-foreground/[0.06]`}>
          <h2 className="text-[1.25rem]">Not Summarised Yet</h2>
          <p className="mb-4 mt-2 text-sm leading-relaxed text-muted-foreground">
            {parts.length ? `${parts.length} ${parts.length === 1 ? "part" : "parts"} of audio ${parts.length === 1 ? "was" : "were"} saved before the recording stopped. Add any notes of your own, then summarise what there is.` : "No audio was saved for this meeting. Type or paste your notes, then summarise them."}
          </p>
          <PendingMeeting meetingId={meeting.id} notes={meeting.notes ?? ""} action="Summarise Now" />
        </div>
      ) : null}

      {meeting.status === "failed" || (meeting.status === "ready" && !draft) ? (
        <div role="alert" className={`${card} ring-destructive/20`}>
          <h2 className="text-[1.25rem]">This Meeting Could Not Be Summarised</h2>
          <p className="mb-4 mt-2 text-sm">{meeting.error ?? "The draft came back in a form we could not use."}</p>
          <PendingMeeting meetingId={meeting.id} notes={meeting.notes ?? ""} action="Try Again" />
        </div>
      ) : null}

      {draft ? (
        <div className="grid gap-4">
          <p className="max-w-3xl text-sm text-muted-foreground">
            This is a draft written for you from the {parts.length || meeting.transcript ? "recording" : "notes"}. Nothing below changes the project until you accept it.{" "}
            {waiting ? `${waiting} ${waiting === 1 ? "item is" : "items are"} waiting for you.` : "You have dealt with every item."}
          </p>

          <Panel title="Summary" description="Edit this so it reads the way you would tell it.">
            <SummaryEditor key={meeting.summary ?? ""} meetingId={meeting.id} summary={meeting.summary ?? draft.summary} />
          </Panel>

          <Panel title="Decisions Made" description={draft.decisions.length ? undefined : "No firm decisions were picked up."}>
            {draft.decisions.length ? (
              <ul aria-label="Decisions made" className="grid list-disc gap-1 pl-5 leading-relaxed">
                {draft.decisions.map((d) => (
                  <li key={d}>{d}</li>
                ))}
              </ul>
            ) : null}
          </Panel>

          <Panel title="Changes to the Brief" description={draft.briefChanges.length ? "Each change shows the text before and after. Accept or reject them one by one." : "Nothing in the meeting changes the brief."} flush={draft.briefChanges.length > 0}>
            {draft.briefChanges.length ? (
              <PanelList label="Changes to the brief">
                {draft.briefChanges.map((change) => (
                  <BriefChangeCard key={`${change.id}-${change.status}`} meetingId={meeting.id} change={change} current={currentFor(change.target, change.roomName)} />
                ))}
              </PanelList>
            ) : null}
          </Panel>

          <Panel
            title="Tasks"
            description={draft.tasks.length ? "Check the owner and due date, then add each task to the project." : "No follow up tasks were picked up."}
            flush={draft.tasks.length > 0}
            action={
              <Link href={`${base}/tasks`} className={smallAction}>
                <ArrowRight aria-hidden />
                Open Tasks
              </Link>
            }
          >
            {draft.tasks.length ? (
              <PanelList label="Proposed tasks">
                {draft.tasks.map((task) => (
                  <TaskCard key={`${task.id}-${task.status}`} meetingId={meeting.id} task={task} />
                ))}
              </PanelList>
            ) : null}
          </Panel>

          <Panel title="Questions to Follow Up" description={draft.questions.length ? "Things left open that are worth asking the client." : "Nothing was left open."}>
            {draft.questions.length ? (
              <ul aria-label="Questions to follow up" className="grid list-disc gap-1 pl-5 leading-relaxed">
                {draft.questions.map((q) => (
                  <li key={q}>{q}</li>
                ))}
              </ul>
            ) : null}
          </Panel>
        </div>
      ) : null}

      {meeting.status !== "processing" ? (
        <Panel className="mt-4" title="Recording, Transcript and Notes" description="Kept privately with this project. Only your studio can open them, and you can delete them at any time.">
          <div className="grid gap-4">
            <section aria-label="Recording">
              <h3 className="eyebrow mb-2 font-sans">Recording</h3>
              {parts.length ? (
                <>
                  <p className="mb-2 text-[13px] text-muted-foreground">
                    {parts.length} {parts.length === 1 ? "part" : "parts"}
                    {audioSeconds ? `, about ${minutes(audioSeconds)}` : ""}, {formatFileSize(audioBytes)}
                  </p>
                  <ol className="grid gap-2">
                    {parts.map((part, i) => (
                      <li key={part.id} className="flex flex-wrap items-center gap-3">
                        <span className="w-14 text-sm text-muted-foreground">Part {i + 1}</span>
                        <audio controls preload="none" src={`/api/meetings/audio/${part.id}`} aria-label={`Recording part ${i + 1}`} className="h-11 min-w-0 max-w-full flex-1" />
                        {part.transcribedAt && !part.transcript && meeting.transcript ? <Pill tone="warn">Not Transcribed</Pill> : null}
                      </li>
                    ))}
                  </ol>
                </>
              ) : (
                <p className="text-muted-foreground">{meeting.source === "notes" ? "This meeting was written up from typed notes." : "No audio is stored for this meeting."}</p>
              )}
            </section>
            <section aria-label="Transcript">
              <h3 className="eyebrow mb-2 font-sans">Transcript</h3>
              {meeting.transcript ? (
                <details>
                  <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm font-medium underline underline-offset-4 pointer-fine:min-h-0">Show the Transcript</summary>
                  <p className="mt-3 max-h-96 overflow-y-auto rounded-xl bg-background/70 px-4 py-3 text-sm leading-relaxed whitespace-pre-line break-words ring-1 ring-foreground/[0.06]">{meeting.transcript}</p>
                </details>
              ) : (
                <p className="text-muted-foreground">No transcript is stored for this meeting.</p>
              )}
            </section>
            {meeting.notes && meeting.status === "ready" ? (
              <section aria-label="Typed notes">
                <h3 className="eyebrow mb-2 font-sans">Typed Notes</h3>
                <p className="max-h-96 overflow-y-auto text-sm leading-relaxed whitespace-pre-line break-words">{meeting.notes}</p>
              </section>
            ) : null}
            <MeetingRecordControls meetingId={meeting.id} projectId={project.id} hasAudio={parts.length > 0} hasTranscript={Boolean(meeting.transcript)} canResummarise={meeting.status === "ready"} />
          </div>
        </Panel>
      ) : null}
    </>
  );
}
