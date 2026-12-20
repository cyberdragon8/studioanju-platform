import { ArrowRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { smallAction } from "@/components/projects/workspace/ui";
import { StartProposal } from "@/components/leads/lead-actions";
import { DocumentView } from "@/components/signatures/document-view";
import { SectionHeader } from "@/components/shell/page-header";
import { Panel, PanelList, PanelRow, Pill } from "@/components/ui/panel";
import { formatTimestamp } from "@/lib/format";
import { formatMoney } from "@/lib/pricing/money";
import { agreementListRows, hasOpenAgreement } from "@/lib/proposals/agreement-list";
import { latestRequestByAgreement, listAgreements, requestFacts, requestsForAgreements } from "@/lib/proposals/queries";
import { loadProject } from "@/lib/projects/load";
import { getLatestProposal } from "@/lib/projects/queries";
import { requestState, requestStateLabels, requestStateTones } from "@/lib/signatures/document";
import { requestsFor } from "@/lib/signatures/queries";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Proposal and Agreement" };

// The project's Interior Design Agreements, the one home for proposals. A proposal written with the old project
// editor stays readable below as an Earlier Proposal, but new work always uses an agreement.
export default async function ProposalPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { ctx, project } = await loadProject(params);
  const [agreementRows, earlier] = await Promise.all([listAgreements(ctx.studio.id, { projectIds: [project.id] }), getLatestProposal(ctx.studio.id, project.id)]);
  const latest = latestRequestByAgreement(await requestsForAgreements(ctx.studio.id, agreementRows.map((a) => a.id)));
  const facts = new Map([...latest].map(([id, r]) => [id, requestFacts(r)!]));
  const now = new Date();
  const rows = agreementListRows(agreementRows, facts, now);
  const open = hasOpenAgreement(rows);
  const earlierRequests = earlier ? await requestsFor(ctx.studio.id, "proposal", earlier.id) : [];

  return (
    <>
      <SectionHeader
        title="Proposal and Agreement"
        intro="Every Interior Design Agreement for this project: the design fee, scope and terms the client signs online."
        route="/projects/[projectId]/proposal"
      />
      <Panel
        data-guide="proposal.agreements"
        className="rise"
        title="Interior Design Agreements"
        description="Each one starts from your Proposal Settings. Signing can raise the deposit invoice."
        flush={rows.length > 0}
      >
        {rows.length ? (
          <PanelList label="Agreements">
            {rows.map((row) => (
              <PanelRow key={row.id} className="items-start">
                <span className="min-w-0">
                  <Link href={row.href} className="font-medium underline-offset-4 hover:underline">
                    {row.title}
                  </Link>
                  <span className="mt-0.5 block text-[13px] text-muted-foreground">
                    {row.sentAt ? `Sent ${formatTimestamp(row.sentAt)}` : "Not sent yet"}
                    {row.signedAt ? `. Signed ${formatTimestamp(row.signedAt)}` : ""}
                  </span>
                </span>
                <span className="flex flex-wrap items-center gap-x-5 gap-y-1">
                  <Pill tone={row.tone}>{row.label}</Pill>
                  {row.feeExGstCents ? <span className="min-w-28 text-right text-sm tabular-nums">{formatMoney(row.feeExGstCents)} + GST</span> : null}
                  <Link href={row.href} className={smallAction}>
                    <ArrowRight aria-hidden />
                    Open
                  </Link>
                </span>
              </PanelRow>
            ))}
          </PanelList>
        ) : null}
        <div className={rows.length ? "border-t border-border/70 px-5 py-4" : ""} data-guide="proposal.new">
          {open ? (
            <p className="text-sm text-muted-foreground">One agreement is still open. Open it to edit or send it, or wait for the client before writing a new one.</p>
          ) : (
            <StartProposal target={{ projectId: project.id }} defaultType={agreementRows[0]?.type ?? null} label="New Agreement" />
          )}
        </div>
      </Panel>

      {earlier ? (
        <Panel
          data-guide="proposal.builder"
          className="rise mt-4"
          title="Earlier Proposal"
          description={`Written with the old proposal editor, last saved ${formatTimestamp(earlier.updatedAt)}. It is kept here to read. Write new work as an agreement above.`}
        >
          <DocumentView document={{ kind: "proposal", title: earlier.content.title, sections: earlier.content.sections }} />
          <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-3 border-t border-border/70 pt-4">
            <a
              href={`/api/projects/${project.id}/proposals/${earlier.id}/pdf`}
              className="inline-flex h-10 items-center rounded-md border border-input bg-background px-5 text-sm font-medium transition-colors hover:bg-muted pointer-coarse:h-11"
            >
              Download PDF
            </a>
            {earlierRequests.length ? (
              <ul className="flex flex-wrap gap-x-5 gap-y-2 text-sm" aria-label="Signing requests for the earlier proposal">
                {earlierRequests.map(({ request, signature }) => {
                  const state = requestState(request, now);
                  return (
                    <li key={request.id} className="flex items-center gap-2">
                      <Pill tone={requestStateTones[state]}>{requestStateLabels[state]}</Pill>
                      <span className="text-muted-foreground">
                        {request.recipientName}
                        {signature ? `, signed ${formatTimestamp(signature.signedAt)}` : `, sent ${formatTimestamp(request.sentAt)}`}
                      </span>
                    </li>
                  );
                })}
              </ul>
            ) : null}
          </div>
        </Panel>
      ) : null}
    </>
  );
}
