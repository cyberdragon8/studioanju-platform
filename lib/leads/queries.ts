import "server-only";
import { and, desc, eq, ilike, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import { auditLog, leads, users } from "@/lib/db/schema";
import { latestRequestByAgreement, listAgreements, requestFacts, requestsForAgreements, type Agreement, type AgreementRequest } from "@/lib/proposals/queries";
import { isLeadStatus, proposalState, type LeadStatus, type ProposalState } from "./pipeline";
import { waitingEnquiryOf, type WaitingEnquiry } from "./start";
import { enquiriesWithoutProposalWhere, WAITING_LIMIT } from "./waiting";

// Every query takes the studio id and filters on it. Leads are for the studio only: no client ever reads them.

export type Lead = typeof leads.$inferSelect;

export const leadStatusOf = (lead: Pick<Lead, "status">): LeadStatus => (isLeadStatus(lead.status) ? lead.status : "new");

export async function getLead(studioId: string, id: string): Promise<Lead | null> {
  const [row] = await db.select().from(leads).where(and(eq(leads.studioId, studioId), eq(leads.id, id))).limit(1);
  return row ?? null;
}

export type LeadWithProposal = {
  lead: Lead;
  status: LeadStatus;
  agreement: Agreement | null;
  request: AgreementRequest | null;
  proposal: ProposalState | null;
};

// Each lead with its newest proposal and where that proposal is up to.
async function withProposals(studioId: string, rows: Lead[], now = new Date()): Promise<LeadWithProposal[]> {
  const all = await listAgreements(studioId, { leadIds: rows.map((l) => l.id) });
  const latest = new Map<string, Agreement>();
  for (const a of all) if (a.leadId && !latest.has(a.leadId)) latest.set(a.leadId, a);
  const requests = latestRequestByAgreement(await requestsForAgreements(studioId, [...latest.values()].map((a) => a.id)));
  return rows.map((lead) => {
    const agreement = latest.get(lead.id) ?? null;
    const request = agreement ? (requests.get(agreement.id) ?? null) : null;
    return { lead, status: leadStatusOf(lead), agreement, request, proposal: agreement ? proposalState(agreement.status, requestFacts(request), now) : null };
  });
}

export async function listLeads(studioId: string): Promise<LeadWithProposal[]> {
  const rows = await db.select().from(leads).where(eq(leads.studioId, studioId)).orderBy(desc(leads.updatedAt)).limit(1000);
  return withProposals(studioId, rows);
}

// Website enquiries with no proposal yet, newest first, for the strip at the top of New Lead. count is how many
// are waiting in all, which can be more than the list shows.
export async function websiteEnquiriesWaiting(studioId: string): Promise<{ count: number; items: WaitingEnquiry[] }> {
  const rows = await db
    .select({ id: leads.id, clientName: leads.clientName, email: leads.email, notes: leads.notes, proposalType: leads.proposalType, createdAt: leads.createdAt, total: sql<number>`count(*) over()`.mapWith(Number) })
    .from(leads)
    .where(enquiriesWithoutProposalWhere(studioId))
    .orderBy(desc(leads.createdAt))
    .limit(WAITING_LIMIT);
  return { count: rows[0]?.total ?? 0, items: rows.map(waitingEnquiryOf) };
}

// Signed leads that are not a project yet, such as one signed on paper, for the New Project page.
export async function signedLeadsWaiting(studioId: string): Promise<LeadWithProposal[]> {
  const rows = await db
    .select()
    .from(leads)
    .where(and(eq(leads.studioId, studioId), eq(leads.status, "signed"), isNull(leads.projectId)))
    .orderBy(desc(leads.updatedAt))
    .limit(100);
  return withProposals(studioId, rows);
}

// A client's leads: those already linked to them, and any with the same email.
export async function leadsForClient(studioId: string, client: { id: string; email: string | null }): Promise<LeadWithProposal[]> {
  const match: SQL[] = [eq(leads.clientId, client.id)];
  if (client.email) match.push(ilike(leads.email, client.email.replace(/[%_\\]/g, "\\$&")));
  const rows = await db
    .select()
    .from(leads)
    .where(and(eq(leads.studioId, studioId), or(...match)))
    .orderBy(desc(leads.updatedAt))
    .limit(50);
  return withProposals(studioId, rows);
}

export type ActivityEntry = { id: string; action: string; who: string | null; at: Date; meta: Record<string, unknown> | null };

// What has happened to a lead and its proposals, newest first.
export async function leadActivity(studioId: string, leadId: string, agreementIds: string[]): Promise<ActivityEntry[]> {
  const targets = [and(eq(auditLog.targetType, "lead"), eq(auditLog.targetId, leadId))];
  if (agreementIds.length) targets.push(and(eq(auditLog.targetType, "agreement"), inArray(auditLog.targetId, agreementIds)));
  const rows = await db
    .select({ id: auditLog.id, action: auditLog.action, who: users.name, at: auditLog.createdAt, meta: auditLog.meta })
    .from(auditLog)
    .leftJoin(users, eq(auditLog.userId, users.id))
    .where(and(eq(auditLog.studioId, studioId), or(...targets)))
    .orderBy(desc(auditLog.createdAt))
    .limit(60);
  return rows.map((r) => ({ ...r, meta: (r.meta as Record<string, unknown> | null) ?? null }));
}

// Plain words for each activity, as "<who> <words>".
const activityWords: Record<string, string> = {
  "lead.created": "added the lead",
  "lead.from_email": "made the lead from an email in the Inbox and marked the email as handled",
  "lead.updated": "updated the lead's details",
  "lead.lost": "marked the lead as lost",
  "lead.reopened": "reopened the lead",
  "lead.marked_signed": "marked the lead as signed elsewhere",
  "lead.converted": "started the project",
  "lead.project_set_up": "set up the project ahead of the proposal",
  "agreement.created": "started a proposal",
  "agreement.updated": "edited a proposal",
  "agreement.redrafted": "redrafted a proposal with AI",
  "agreement.deleted": "deleted a draft proposal",
  "agreement.sent": "sent the proposal for signature",
  "agreement.resent": "sent a new signing link",
  "agreement.cancelled": "cancelled the signing request",
  "agreement.viewed": "opened the proposal",
  "signature.signed": "signed the agreement",
  "signature.declined": "declined the proposal",
};

// One line for an activity entry, such as "Parker sent the proposal for signature".
export function activityLine(entry: ActivityEntry): string | null {
  if (entry.action === "lead.enquiry_received") return "Enquiry received from the website enquiry form";
  const words = activityWords[entry.action];
  if (!words) return null;
  const meta = entry.meta ?? {};
  const named = entry.who ?? (typeof meta.signer === "string" ? meta.signer : null) ?? (typeof meta.viewer === "string" ? meta.viewer : null);
  if (entry.action === "lead.converted" && meta.automatic) return `Set up as a client and the project ${typeof meta.projectName === "string" ? `"${meta.projectName}"` : ""} on signing`.replace(/\s+/g, " ").trim();
  return `${named ?? "Someone"} ${words}`;
}
