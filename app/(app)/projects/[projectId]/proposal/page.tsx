import type { Metadata } from "next";
import Link from "next/link";
import { StartProposal } from "@/components/leads/lead-actions";
import { ProposalEditor, ProposalStart } from "@/components/projects/proposal-forms";
import { DocumentView } from "@/components/signatures/document-view";
import { SignaturePanel } from "@/components/signatures/signature-panel";
import { SectionHeader } from "@/components/shell/page-header";
import { Panel, PanelList, PanelRow, Pill } from "@/components/ui/panel";
import { formatTimestamp } from "@/lib/format";
import { proposalState, proposalStateDetail, proposalStateLabels, proposalStateTones } from "@/lib/leads/pipeline";
import { formatMoney } from "@/lib/pricing/money";
import { latestRequestByAgreement, listAgreements, requestsForAgreements } from "@/lib/proposals/queries";
import { proposalTypeLabels } from "@/lib/proposals/types";
import { loadProject } from "@/lib/projects/load";
import { getLatestProposal } from "@/lib/projects/queries";
import { signatureLocked } from "@/lib/signatures/queries";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Proposal and Agreement" };

export default async function ProposalPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { ctx, project } = await loadProject(params);
  const proposal = await getLatestProposal(ctx.studio.id, project.id);
  // Out for signature or signed: shown read only, exactly as the client was sent it.
  const locked = proposal ? await signatureLocked(ctx.studio.id, "proposal", proposal.id) : false;
  // Interior design agreements for this project, including the one a lead signed to start it.
  const agreementRows = await listAgreements(ctx.studio.id, { projectIds: [project.id] });
  const agreementRequests = latestRequestByAgreement(await requestsForAgreements(ctx.studio.id, agreementRows.map((a) => a.id)));
  const now = new Date();
  const agreementsOut = agreementRows.map((a) => {
    const request = agreementRequests.get(a.id) ?? null;
    const state = proposalState(a.status, request, now);
    return { agreement: a, state, detail: proposalStateDetail(state, request) };
  });
  const agreementOpen = agreementsOut.some((r) => ["draft", "sent", "viewed", "expired"].includes(r.state));
  const agreementsPanel = (
    <Panel
      data-guide="proposal.agreements"
      className="rise mt-4"
      title="Interior Design Agreement"
      description="The formal agreement with the design fee, scope and terms, from your Proposal Settings. The client signs it online, and signing can raise the deposit invoice."
      flush={agreementsOut.length > 0}
    >
      {agreementsOut.length ? (
        <PanelList label="Agreements">
          {agreementsOut.map(({ agreement, state, detail }) => (
            <PanelRow key={agreement.id} className="items-start">
              <span className="min-w-0">
                <Link href={`/proposals/${agreement.id}`} className="font-medium underline-offset-4 hover:underline">
                  {proposalTypeLabels[agreement.type]}, Version {agreement.version}
                </Link>
                <span className="mt-0.5 block text-[13px] text-muted-foreground">{detail}</span>
              </span>
              <span className="flex flex-wrap items-baseline gap-x-5 gap-y-1">
                <Pill tone={proposalStateTones[state]}>{proposalStateLabels[state]}</Pill>
                {agreement.content.fee.exGstCents ? <span className="min-w-28 text-right text-sm tabular-nums">{formatMoney(agreement.content.fee.exGstCents)} + GST</span> : null}
              </span>
            </PanelRow>
          ))}
        </PanelList>
      ) : null}
      {agreementOpen ? null : (
        <div className={agreementsOut.length ? "border-t border-border/70 px-5 py-4" : ""}>
          <StartProposal target={{ projectId: project.id }} defaultType={agreementRows[0]?.type ?? null} label="Write an Agreement" />
        </div>
      )}
    </Panel>
  );

  return (
    <>
      <SectionHeader title="Proposal and Agreement" intro={proposal ? `Last saved ${formatTimestamp(proposal.updatedAt)}.` : "Write a client proposal from the details in this project."} route="/projects/[projectId]/proposal" />
      {proposal ? (
        <>
          <p className="rise mb-4 max-w-3xl rounded-xl bg-brand/[0.06] px-4 py-2.5 text-sm leading-relaxed ring-1 ring-brand/20">
            <span className="font-semibold">Read this through before you send it.</span> The draft was written for you from your project details, and you are responsible for what it promises.
          </p>
          <Panel className="rise" data-guide="proposal.builder">
            {locked ? (
              <>
                <DocumentView document={{ kind: "proposal", title: proposal.content.title, sections: proposal.content.sections }} />
                <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-3 border-t border-border/70 pt-4">
                  <a href={`/api/projects/${project.id}/proposals/${proposal.id}/pdf`} className="inline-flex h-10 items-center rounded-md border border-input bg-background px-5 text-sm font-medium transition-colors hover:bg-muted pointer-coarse:h-11">
                    Download PDF
                  </a>
                  <p className="text-sm text-muted-foreground">Locked while it is out for signature or signed.</p>
                </div>
              </>
            ) : (
              // The key resets the editor when a new version is written.
              <ProposalEditor key={proposal.id} projectId={project.id} proposalId={proposal.id} initial={proposal.content} />
            )}
          </Panel>
          <div className="mt-4" data-guide="proposal.send">
            <SignaturePanel studioId={ctx.studio.id} projectId={project.id} kind="proposal" targetId={proposal.id} />
          </div>
          <details className="group mt-4 rounded-xl bg-card px-5 py-3 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
            <summary className="cursor-pointer font-heading text-[1.25rem] leading-tight underline-offset-4 hover:underline">Write a New Version</summary>
            <p className="mb-4 mt-2 max-w-2xl text-sm text-muted-foreground">This writes a fresh draft from the current project details. The page then shows the new version.</p>
            <ProposalStart projectId={project.id} isNewVersion />
          </details>
        </>
      ) : (
        <Panel className="rise" data-guide="proposal.builder">
          <ProposalStart projectId={project.id} isNewVersion={false} />
        </Panel>
      )}
      {agreementsPanel}
    </>
  );
}
