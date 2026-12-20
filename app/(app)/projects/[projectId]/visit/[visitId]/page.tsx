import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ExtractionWatcher } from "@/components/projects/draft-review";
import { SectionHeader } from "@/components/shell/page-header";
import { VisitCapture } from "@/components/site-visits/capture";
import { PhotoToInspiration, VisitItemBody, type TimelineItem } from "@/components/site-visits/timeline";
import { VisitReview, VisitStateButton } from "@/components/site-visits/visit-review";
import { AccessEditor } from "@/components/sourcing/access-editor";
import { Panel } from "@/components/ui/panel";
import { secondAction } from "@/components/projects/workspace/ui";
import { siteVisitDraftSchema } from "@/lib/ai/site-visit";
import { activityTime } from "@/lib/projects/activity-text";
import { loadProject } from "@/lib/projects/load";
import { listRooms } from "@/lib/projects/queries";
import { draftFromVisit } from "@/lib/site-visits/draft";
import { dimensionsByRoom } from "@/lib/site-visits/measure";
import { getVisit, listVisitItems } from "@/lib/site-visits/queries";
import { listAccessPoints } from "@/lib/sourcing/queries";
import { projectPrefix } from "@/lib/storage";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Site Visit" };

const card = "rise max-w-2xl rounded-xl bg-card p-5 shadow-[var(--shadow-soft)] ring-1";

export default async function SiteVisitPage({ params }: { params: Promise<{ projectId: string; visitId: string }> }) {
  const { ctx, project } = await loadProject(params);
  const { visitId } = await params;
  const visit = z.uuid().safeParse(visitId).success ? await getVisit(ctx.studio.id, project.id, visitId) : null;
  if (!visit) notFound();
  const [rooms, rows, access] = await Promise.all([listRooms(ctx.studio.id, project.id), listVisitItems(ctx.studio.id, visit.id), listAccessPoints(ctx.studio.id, project.id)]);
  const roomNames = new Map(rooms.map((r) => [r.id, r.name]));
  const items: TimelineItem[] = rows.map((i) => ({
    id: i.id,
    kind: i.kind,
    roomId: i.roomId,
    roomName: (i.roomId ? roomNames.get(i.roomId) : null) ?? i.roomName,
    text: i.text,
    measurement: i.measurement,
    transcribed: Boolean(i.transcribedAt),
    inInspiration: Boolean(i.inspirationItemId),
    time: activityTime.format(i.createdAt),
  }));
  const base = `/projects/${project.id}`;
  const back = (
    <Link href={base} className="underline underline-offset-4">
      Go to the Project
    </Link>
  );
  const draft = visit.status === "ready" ? siteVisitDraftSchema.safeParse(visit.draft) : null;

  return (
    <>
      <SectionHeader back={{ href: `${base}/visits`, label: "Back to Site Visits" }} title={visit.title} intro={visit.status === "capturing" ? "Capture photos, voice notes, notes and measurements. Tag each to a room." : undefined} route="/projects/[projectId]/visit/[visitId]">
        <Link href={`${base}/photos`} className={secondAction}>
          See All Site Photos
        </Link>
      </SectionHeader>

      {visit.status === "capturing" ? (
        <VisitCapture projectId={project.id} visitId={visit.id} uploadPrefix={projectPrefix(ctx.studio.id, project.id)} rooms={rooms.map((r) => ({ id: r.id, name: r.name }))} items={items} />
      ) : null}

      {visit.status === "processing" ? (
        <div role="status" className={`${card} ring-foreground/[0.06]`}>
          <ExtractionWatcher />
          <h2 className="text-base">Reading Your Visit</h2>
          <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">Voice notes are being transcribed and photos looked at. This usually takes a minute or two. The page updates by itself, and you can leave and come back.</p>
          <div className="mt-5 h-1.5 w-full overflow-hidden rounded-full bg-muted">
            <div className="h-full w-1/3 animate-pulse rounded-full bg-brand" />
          </div>
        </div>
      ) : null}

      {visit.status === "failed" || (visit.status === "ready" && !draft?.success) ? (
        <div role="alert" className={`${card} ring-destructive/20`}>
          <h2 className="text-base">This Visit Could Not Be Read</h2>
          <p className="mt-1.5 text-sm">{visit.error ?? "The draft came back in a form we could not use."}</p>
          <div className="mt-4 flex flex-wrap items-center gap-3 text-sm">
            <VisitStateButton visitId={visit.id} action="retry" />
            <VisitStateButton visitId={visit.id} action="reopen" />
            {back}
          </div>
        </div>
      ) : null}

      {visit.status === "applied" ? (
        <div className={`${card} mb-4 text-sm ring-foreground/[0.06]`}>
          <h2 className="text-base">Applied to the Project</h2>
          {visit.summary ? <p className="mt-1.5 leading-relaxed">{visit.summary}</p> : null}
          <p className="mb-3 mt-1.5 text-muted-foreground">The accepted parts of this visit have been added to the project.</p>
          {back}
        </div>
      ) : null}

      {visit.status === "ready" && draft?.success ? (
        <>
          <div className="rise mb-4 max-w-4xl rounded-xl bg-brand/[0.06] px-4 py-3 text-sm leading-relaxed ring-1 ring-brand/20">
            <p>
              <span className="font-semibold">Check this draft before applying it.</span> It was drafted from your notes, voice notes, measurements and photos, and can contain mistakes.
            </p>
          </div>
          {draft.data.style.tags.length || draft.data.style.materials.length || draft.data.style.light || draft.data.openQuestions.length ? (
            <div className="mb-4 grid max-w-4xl gap-4 lg:grid-cols-2">
              {draft.data.style.tags.length || draft.data.style.materials.length || draft.data.style.light ? (
                <Panel title="What the Photos Show" className="rise">
                  <dl className="grid gap-3 leading-relaxed">
                    {draft.data.style.tags.length ? <div><dt className="eyebrow mb-1 font-sans">Style Now</dt><dd>{draft.data.style.tags.join(", ")}</dd></div> : null}
                    {draft.data.style.materials.length ? <div><dt className="eyebrow mb-1 font-sans">Materials</dt><dd>{draft.data.style.materials.join(", ")}</dd></div> : null}
                    {draft.data.style.light ? <div><dt className="eyebrow mb-1 font-sans">Light</dt><dd>{draft.data.style.light}</dd></div> : null}
                  </dl>
                </Panel>
              ) : null}
              {draft.data.openQuestions.length ? (
                <Panel title="Worth Asking the Client" className="rise">
                  <ul className="list-disc space-y-1.5 pl-5 leading-relaxed marker:text-brand">
                    {draft.data.openQuestions.map((q) => (
                      <li key={q}>{q}</li>
                    ))}
                  </ul>
                </Panel>
              ) : null}
            </div>
          ) : null}
          <VisitReview projectId={project.id} visitId={visit.id} initial={draftFromVisit(draft.data, rooms, dimensionsByRoom(items))} />
          <div className="mt-4 max-w-4xl">
            <VisitStateButton visitId={visit.id} action="reopen" />
          </div>
        </>
      ) : null}

      {/* Door, hallway, stair and lift sizes measured while on site. They feed the project's Fit Check. */}
      <Panel className="mt-6 max-w-4xl" title="Access Sizes" description="Measure the front door, halls, stairs, lifts and each room's door and ceiling while you are here. Selected products are checked against them on Fit Check.">
        <AccessEditor
          projectId={project.id}
          visitId={visit.id}
          uploadPrefix={projectPrefix(ctx.studio.id, project.id)}
          rooms={rooms.map((r) => ({ id: r.id, name: r.name }))}
          points={access.map((p) => ({ id: p.id, kind: p.kind, label: p.label, roomId: p.roomId, widthMm: p.widthMm, heightMm: p.heightMm, depthMm: p.depthMm, diagonalMm: p.diagonalMm, turnMm: p.turnMm, notes: p.notes, photos: p.photos.map((path) => path.slice(-12).replace(/[^a-zA-Z0-9]/g, "")), fromVisit: Boolean(p.siteVisitId) }))}
        />
      </Panel>

      {visit.status !== "capturing" && items.length ? (
        <Panel className="mt-6 max-w-4xl" title="Captured on the Visit" description="Photos can be added to Inspiration as photos of the rooms as they are today." flush>
          <ol className="divide-y divide-border/70">
            {items.map((item) => (
              <li key={item.id} className="grid gap-1.5 px-5 py-3">
                <VisitItemBody item={item} />
                {item.kind === "photo" ? <PhotoToInspiration itemId={item.id} done={item.inInspiration} /> : null}
              </li>
            ))}
          </ol>
        </Panel>
      ) : null}
    </>
  );
}
