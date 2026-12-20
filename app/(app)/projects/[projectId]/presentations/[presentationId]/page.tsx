import { and, count, desc, eq } from "drizzle-orm";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { AddSection, PresentationForm, PublishControls, SectionsList, ShareLinks } from "@/components/presentations/builder";
import { SectionHeader } from "@/components/shell/page-header";
import { SignaturePanel } from "@/components/signatures/signature-panel";
import { FitNotice } from "@/components/sourcing/fit-notice";
import { Panel, Pill } from "@/components/ui/panel";
import { db } from "@/lib/db";
import { presentationComments, presentationDecisions, presentationEvents, presentations, shareLinks } from "@/lib/db/schema";
import { formatTimestamp } from "@/lib/format";
import { loadSections } from "@/lib/presentations/content";
import type { Change } from "@/lib/presentations/summary";
import { linkState, linkStateText } from "@/lib/presentations/tokens";
import { formatMoney } from "@/lib/pricing/money";
import { loadProject } from "@/lib/projects/load";
import { listRooms } from "@/lib/projects/queries";
import { listRenders } from "@/lib/renders/generate";
import { photoTourReady } from "@/lib/tour/ready";
import { walkthroughSupported } from "@/lib/presentations/walkthrough";
import { POA_LABEL } from "@/lib/pricing/poa";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Presentation" };

const kindText = { note: "Note", moodboard: "Moodboard and style", render: "Render", items: "Furniture and finishes", tour: "Photo tour", walkthrough: "Walk the Home" };
const eventText: Record<string, string> = { opened: "opened the presentation", commented: "left a comment", approved: "approved something", declined: "asked for changes" };
const priced = (side: { product: string | null; priceCents: number | null }) => `${side.product ?? "an earlier choice"} at ${side.priceCents == null ? POA_LABEL : formatMoney(side.priceCents)}`;
const changeText = (c: Change) => `Approved ${priced(c.before)}. Now ${priced(c.now)}.`;
const stamp = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Australia/Brisbane" });

export default async function PresentationPage({ params }: { params: Promise<{ projectId: string; presentationId: string }> }) {
  const { ctx, project } = await loadProject(params);
  const { presentationId } = await params;
  const [presentation] = z.uuid().safeParse(presentationId).success ? await db.select().from(presentations).where(and(eq(presentations.studioId, ctx.studio.id), eq(presentations.id, presentationId))).limit(1) : [];
  if (!presentation || presentation.projectId !== project.id) notFound();

  const [sections, rooms, renders, links, events, commentCounts, decisionCounts, canWalk] = await Promise.all([
    loadSections(ctx.studio.id, project.id, presentation.id),
    listRooms(ctx.studio.id, project.id),
    listRenders(ctx.studio.id, project.id),
    db.select().from(shareLinks).where(and(eq(shareLinks.studioId, ctx.studio.id), eq(shareLinks.presentationId, presentation.id))).orderBy(desc(shareLinks.createdAt)),
    db.select().from(presentationEvents).where(and(eq(presentationEvents.studioId, ctx.studio.id), eq(presentationEvents.presentationId, presentation.id))).orderBy(desc(presentationEvents.createdAt)).limit(30),
    // Everything removing a section would take with it, so the designer is told before it goes.
    db.select({ sectionId: presentationComments.sectionId, n: count() }).from(presentationComments).where(and(eq(presentationComments.studioId, ctx.studio.id), eq(presentationComments.presentationId, presentation.id))).groupBy(presentationComments.sectionId),
    db.select({ sectionId: presentationDecisions.sectionId, n: count() }).from(presentationDecisions).where(and(eq(presentationDecisions.studioId, ctx.studio.id), eq(presentationDecisions.presentationId, presentation.id))).groupBy(presentationDecisions.sectionId),
    walkthroughSupported(),
  ]);
  const published = presentation.status === "published";
  const roomName = (id: string) => rooms.find((r) => r.id === id)?.name ?? "Room";
  const decisions = sections.flatMap((s) => [
    ...(s.decision ? [{ what: s.title, ...s.decision, change: null as Change | null }] : []),
    ...(s.kind === "items" ? s.items.flatMap((i) => (i.decision ? [{ what: `${i.name} in ${s.title}`, ...i.decision, change: i.change }] : [])) : []),
  ]);

  return (
    <>
      <SectionHeader back={{ href: `/projects/${project.id}/presentations`, label: "Back to Presentations" }} title={presentation.title} intro={published && presentation.publishedAt ? `Published ${formatTimestamp(presentation.publishedAt)}. Clients can see this.` : "Draft. Clients cannot see this yet."} route="/projects/[projectId]/presentations/[presentationId]" />

      <Panel className="rise" data-guide="presentation.share">
        <PublishControls projectId={project.id} presentationId={presentation.id} published={published} hasSections={sections.length > 0} />
      </Panel>

      {/* Studio side only: selected pieces that are tight or will not fit through an opening on the way in. */}
      <FitNotice studioId={ctx.studio.id} projectId={project.id} />

      <div className="mt-4 grid gap-4 xl:grid-cols-[1.45fr_1fr]">
        <Panel title="Sections" flush className="rise self-start">
          {sections.length ? (
            <SectionsList
              presentationId={presentation.id}
              sections={sections.map((s) => ({
                id: s.id,
                title: s.title,
                kind: kindText[s.kind],
                detail: s.kind === "items" ? (s.items.length === 1 ? "1 item" : `${s.items.length} items`) : s.kind === "moodboard" ? (s.imageIds.length === 1 ? "1 image" : `${s.imageIds.length} images`) : s.kind === "render" && !s.renderId ? "render no longer available" : s.kind === "tour" ? (s.tour ? (s.tour.rooms.length === 1 ? "1 room" : `${s.tour.rooms.length} rooms`) : "no finished rooms yet") : s.kind === "walkthrough" ? (s.levels.length === 0 ? "no plan with walls yet" : s.levels.length === 1 ? "1 level" : `${s.levels.length} levels`) : "",
                comments: s.comments.map((c) => ({ id: c.id, author: c.author, fromStudio: c.fromStudio, body: c.body, when: stamp.format(new Date(c.at)) })),
                commentCount: commentCounts.find((c) => c.sectionId === s.id)?.n ?? 0,
                decisionCount: decisionCounts.find((d) => d.sectionId === s.id)?.n ?? 0,
              }))}
            />
          ) : (
            <p className="px-5 py-3 text-muted-foreground">No sections yet. Add the first one below.</p>
          )}
          <div className="rounded-b-xl border-t border-border/70 bg-background/50 px-5 pb-4 pt-4">
            <h3 className="mb-3 font-sans text-[15px] font-semibold tracking-normal">Add a Section</h3>
            <AddSection photoTour={await photoTourReady()} presentationId={presentation.id} walkthrough={canWalk} rooms={rooms.map((r) => ({ id: r.id, name: r.name }))} renders={renders.filter((r) => r.status === "ready").map((r) => ({ id: r.id, label: `${roomName(r.roomId)}, made ${formatTimestamp(r.createdAt)}` }))} />
          </div>
        </Panel>

        <div className="grid content-start gap-4">
          <Panel title="Client Decisions" data-guide="presentation.approvals" flush={decisions.length > 0} className="rise">
            {decisions.length ? (
              <ul className="divide-y divide-border/70">
                {decisions.map((d) => (
                  <li key={d.what} className="px-5 py-3 leading-relaxed">
                    <span className="font-medium">{d.what}:</span> <Pill tone={d.decision === "approved" ? "good" : "warn"}>{d.decision === "approved" ? "Approved" : "Changes asked for"}</Pill> by {d.by}, {stamp.format(new Date(d.at))}
                    {d.change ? (
                      <span className="mt-1 block text-[13px]">
                        <Pill tone="warn">Changed Since Approval</Pill> <span className="text-muted-foreground">{changeText(d.change)}</span>
                      </span>
                    ) : null}
                    {d.note ? <span className="mt-1 block text-[13px] text-muted-foreground">{d.note}</span> : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground">No decisions yet.</p>
            )}
          </Panel>

          <Panel title="Activity" flush={events.length > 0} className="rise">
            {events.length ? (
              <ul aria-label="Client activity" className="divide-y divide-border/70">
                {events.map((e) => (
                  <li key={e.id} className="flex items-baseline justify-between gap-4 px-5 py-2">
                    <span>
                      {e.viewerName} {eventText[e.kind] ?? e.kind}
                    </span>
                    <span className="shrink-0 text-[13px] tabular-nums text-muted-foreground">{stamp.format(e.createdAt)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground">No one has opened this yet.</p>
            )}
          </Panel>
        </div>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-[1.45fr_1fr]">
        <Panel title="One Time Links" description="A private link that opens this presentation once, with no sign in. Use it for someone who is not an invited client, or to present on a shared iPad." className="self-start">
          <ShareLinks
            presentationId={presentation.id}
            published={published}
            links={links.map((l) => {
              const state = linkState(l);
              return { id: l.id, recipient: l.recipient, status: state === "ok" ? `${linkStateText.ok}, expires ${formatTimestamp(l.expiresAt)}` : state === "used" && l.usedAt ? `Opened ${formatTimestamp(l.usedAt)}` : linkStateText[state], canCancel: state === "ok" || state === "used" };
            })}
          />
        </Panel>

        <Panel title="Details" className="self-start">
          <PresentationForm projectId={project.id} presentationId={presentation.id} initial={{ title: presentation.title, intro: presentation.intro ?? "" }} />
        </Panel>
      </div>

      <div className="mt-4">
        <SignaturePanel studioId={ctx.studio.id} projectId={project.id} kind="presentation" targetId={presentation.id} blocked={published ? null : "Publish the presentation first. Then the client can sign off its final selections."} />
      </div>
    </>
  );
}
