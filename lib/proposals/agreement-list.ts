import { proposalState, proposalStateLabels, proposalStateTones, type ProposalState, type RequestFacts } from "@/lib/leads/pipeline";
import { proposalTypeLabels, type ProposalType } from "./types";

// One row of a project's agreement list: where it is up to, when it was sent and signed, and where to open it.
export type AgreementListRow = {
  id: string;
  title: string;
  state: ProposalState;
  label: string;
  tone: (typeof proposalStateTones)[ProposalState];
  sentAt: Date | null;
  signedAt: Date | null;
  feeExGstCents: number | null;
  href: string;
};

type AgreementFacts = { id: string; type: ProposalType; version: number; status: string; signedAt?: Date | null; content: { fee: { exGstCents?: number | null } } };

/** The rows for the project Proposal page, newest version first, from each agreement and its newest signing request. */
export function agreementListRows(agreements: AgreementFacts[], latestRequests: Map<string, RequestFacts>, now = new Date()): AgreementListRow[] {
  return [...agreements]
    .sort((a, b) => b.version - a.version)
    .map((a) => {
      const request = latestRequests.get(a.id) ?? null;
      const state = proposalState(a.status, request, now);
      const signedAt = state === "signed" ? (a.signedAt ?? (request?.status === "signed" ? request.respondedAt : null) ?? null) : null;
      return {
        id: a.id,
        title: `${proposalTypeLabels[a.type]}, Version ${a.version}`,
        state,
        label: proposalStateLabels[state],
        tone: proposalStateTones[state],
        sentAt: request ? request.sentAt : null,
        signedAt,
        feeExGstCents: a.content.fee.exGstCents ? a.content.fee.exGstCents : null,
        href: `/proposals/${a.id}`,
      };
    });
}

/** True when an agreement is still being worked on or waiting on the client, so a second one would double up. */
export const hasOpenAgreement = (rows: AgreementListRow[]) => rows.some((r) => ["draft", "sent", "viewed", "expired"].includes(r.state));
