import { noteLine } from "./workspace";
import { isProposalType, proposalTypeLabels } from "@/lib/proposals/types";

// Starting a proposal from a lead that is already in: where Start Proposal goes, and how a website enquiry still
// waiting for its first proposal is shown. Nothing here touches the database, so all of it is unit tested.

const looksLikeEmail = (value: string | null | undefined) => /^[^\s@<>",]+@[^\s@<>",]+\.[^\s@<>",]+$/.test((value ?? "").trim());

/** The client step is complete when the lead has a name and an email address to send the proposal to. */
export function clientDetailsComplete(lead: { clientName: string | null; email: string | null }): boolean {
  return (lead.clientName ?? "").trim().length >= 2 && looksLikeEmail(lead.email);
}

/**
 * Where Start Proposal goes: the proposal workspace for the lead, already filled in. It opens on Project when the
 * client details are complete, so nobody types them again, and on Client when something is missing.
 */
export function startProposalHref(lead: { id: string; clientName: string | null; email: string | null }): string {
  return `/leads/${lead.id}/proposal?step=${clientDetailsComplete(lead) ? "project" : "client"}`;
}

export type WaitingEnquiry = { id: string; name: string; suburb: string | null; projectType: string | null; receivedAt: Date; href: string };

/** A website enquiry as one line of the New From the Website strip. The suburb and project type come from its note. */
export function waitingEnquiryOf(row: { id: string; clientName: string; email: string | null; notes: string | null; proposalType: string | null; createdAt: Date }): WaitingEnquiry {
  const notes = row.notes ?? "";
  const typed = noteLine(notes, "Project Type");
  return {
    id: row.id,
    name: row.clientName,
    suburb: noteLine(notes, "Suburb"),
    projectType: typed && !typed.toLowerCase().startsWith("not sure") ? typed : isProposalType(row.proposalType) ? proposalTypeLabels[row.proposalType] : null,
    receivedAt: row.createdAt,
    href: startProposalHref(row),
  };
}

/** "1 waiting", "2 waiting". */
export const waitingLabel = (count: number) => `${count} waiting`;
