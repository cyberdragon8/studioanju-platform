import { ArrowRight } from "lucide-react";
import { and, desc, eq } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { SectionHeader } from "@/components/shell/page-header";
import { emptyLine, quiet, smallAction } from "@/components/projects/workspace/ui";
import { Panel, PanelList, PanelRow } from "@/components/ui/panel";
import { db } from "@/lib/db";
import { variations } from "@/lib/db/schema";
import { proposalState, proposalStateDetail, proposalStateLabels } from "@/lib/leads/pipeline";
import { loadProjectFlow } from "@/lib/projects/flow";
import { loadProject } from "@/lib/projects/load";
import { latestRequestByAgreement, listAgreements, requestsForAgreements } from "@/lib/proposals/queries";
import { proposalTypeLabels } from "@/lib/proposals/types";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Approvals" };

/**
 * Everything the client is asked to say yes to, in one place: the signed proposal, the items shown in
 * presentations, and changes to scope. Each row goes to where it is followed up.
 */
export default async function ApprovalsPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { ctx, project } = await loadProject(params);
  const base = `/projects/${project.id}`;
  const [flow, agreements, changes] = await Promise.all([
    loadProjectFlow(ctx.studio.id, project.id),
    listAgreements(ctx.studio.id, { projectIds: [project.id] }),
    db
      .select({ id: variations.id, number: variations.number, title: variations.title, status: variations.status })
      .from(variations)
      .where(and(eq(variations.studioId, ctx.studio.id), eq(variations.projectId, project.id)))
      .orderBy(desc(variations.number)),
  ]);
  const requests = latestRequestByAgreement(await requestsForAgreements(ctx.studio.id, agreements.map((a) => a.id)));
  const now = new Date();

  // The items the client has not answered yet, by room.
  const waiting = new Set(flow.waitingSlotIds);
  const waitingByRoom = flow.schedule.rooms.map((r) => ({ id: r.id, name: r.name, items: r.slots.filter((s) => waiting.has(s.id)).map((s) => s.name) })).filter((r) => r.items.length);
  const { approved, declined, items } = flow.approvals;
  const openChanges = changes.filter((v) => v.status === "sent");

  return (
    <>
      <SectionHeader title="Approvals" intro="Everything the client is asked to approve: the proposal, the pieces in each presentation, and any change to scope." route="/projects/[projectId]/approvals" />

      <div className="rise grid gap-5">
        <Panel
          title="Presentation Items"
          description={items ? `${approved} approved, ${declined} declined and ${flow.approvals.waiting} waiting, out of ${items === 1 ? "1 item" : `${items} items`} shown to the client.` : undefined}
          action={
            <Link href={`${base}/presentations`} className={smallAction}>
              <ArrowRight aria-hidden />
              Open Presentations
            </Link>
          }
          flush={waitingByRoom.length > 0}
        >
          {waitingByRoom.length ? (
            <PanelList label="Items waiting on the client">
              {waitingByRoom.map((room) => (
                <PanelRow key={room.id}>
                  <span className="min-w-0">
                    <span className="block font-medium">{room.name}</span>
                    <span className={quiet}>{room.items.join(", ")}</span>
                  </span>
                  <span className={quiet}>{room.items.length === 1 ? "1 waiting" : `${room.items.length} waiting`}</span>
                </PanelRow>
              ))}
            </PanelList>
          ) : (
            <p className={emptyLine}>{items ? "The client has answered every item shown to them." : "Nothing has been shown to the client yet. Publish a presentation to ask for approvals."}</p>
          )}
        </Panel>

        <Panel
          title="Proposal"
          action={
            <Link href={`${base}/proposal`} className={smallAction}>
              <ArrowRight aria-hidden />
              Open Proposal
            </Link>
          }
          flush={agreements.length > 0}
        >
          {agreements.length ? (
            <PanelList label="Proposals">
              {agreements.map((a) => {
                const request = requests.get(a.id) ?? null;
                const state = proposalState(a.status, request, now);
                return (
                  <PanelRow key={a.id}>
                    <span className="min-w-0">
                      <Link href={`/proposals/${a.id}`} className="font-medium underline-offset-4 hover:underline">
                        {proposalTypeLabels[a.type]}, Version {a.version}
                      </Link>
                      <span className={`block ${quiet}`}>{proposalStateDetail(state, request) || proposalStateLabels[state]}</span>
                    </span>
                    <span className="text-sm">{proposalStateLabels[state]}</span>
                  </PanelRow>
                );
              })}
            </PanelList>
          ) : (
            <p className={emptyLine}>No proposal yet. Write one to set out your fee, the scope and your terms, then send it to sign.</p>
          )}
        </Panel>

        <Panel
          title="Variations"
          description={openChanges.length ? `${openChanges.length === 1 ? "1 change is" : `${openChanges.length} changes are`} waiting on the client.` : undefined}
          action={
            <Link href={`${base}/variations`} className={smallAction}>
              <ArrowRight aria-hidden />
              Open Variations
            </Link>
          }
          flush={openChanges.length > 0}
        >
          {openChanges.length ? (
            <PanelList label="Variations waiting on the client">
              {openChanges.map((v) => (
                <PanelRow key={v.id}>
                  <Link href={`${base}/variations/${v.id}`} className="font-medium underline-offset-4 hover:underline">
                    Variation {v.number}: {v.title}
                  </Link>
                  <span className={quiet}>Sent</span>
                </PanelRow>
              ))}
            </PanelList>
          ) : (
            <p className={emptyLine}>No changes to scope are waiting on the client.</p>
          )}
        </Panel>
      </div>
    </>
  );
}
