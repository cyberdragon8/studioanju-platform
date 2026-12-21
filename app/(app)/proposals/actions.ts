"use server";

import { and, desc, eq, inArray, max } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { z } from "zod";
import { draftAgreement } from "@/lib/ai/draft-agreement";
import { requirePermission, type StudioContext } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { audit } from "@/lib/db/audit";
import { agreements, leads, signatureRequests } from "@/lib/db/schema";
import { getFinanceSettings } from "@/lib/finance/queries";
import { statusAfter, type LeadEvent } from "@/lib/leads/pipeline";
import { getLead, leadStatusOf, type Lead } from "@/lib/leads/queries";
import { appOrigin } from "@/lib/presentations/notify";
import { newToken } from "@/lib/presentations/tokens";
import { formatMoney } from "@/lib/pricing/money";
import { getProject, listRooms } from "@/lib/projects/queries";
import { suggestFee } from "@/lib/proposals/fees";
import { contentFromForm } from "@/lib/proposals/form";
import { emailAgreementRequest } from "@/lib/proposals/notify";
import { getAgreement, getProposalSettings, type Agreement } from "@/lib/proposals/queries";
import { missingForSending, newAgreementContent, renderAgreement, type StartFacts } from "@/lib/proposals/render";
import { proposalTypeLabels, type AgreementContent, type ProposalType } from "@/lib/proposals/types";
import { documentHash, requestState, signingExpiry } from "@/lib/signatures/document";
import { agreementFormSchema, sendAgreementSchema, startAgreementSchema } from "@/lib/validation/proposals";
import { todayInBrisbane } from "@/lib/xero/drafts";
import { safeError } from "@/lib/log/safe-error";

const invalid = (error: z.ZodError) => ({ ok: false as const, fieldErrors: z.flattenError(error).fieldErrors as Record<string, string[] | undefined> });
const fail = (formError: string) => ({ ok: false as const, formError });
const gone = fail("That proposal no longer exists.");
const locked = fail("This proposal has been sent for signature, so it cannot be changed. Cancel the request first, or write a new version.");
const uuid = z.uuid();
const log = (ctx: StudioContext, action: string, agreementId: string, meta?: Record<string, unknown>) => audit({ studioId: ctx.studio.id, userId: ctx.user.id, action, targetType: "agreement", targetId: agreementId, meta });

// Proposals are for the studio only. Every action checks the person can run projects and keeps to their studio.
async function scope(agreementId: string) {
  const ctx = await requirePermission("projects.manage");
  if (!uuid.safeParse(agreementId).success) return null;
  const agreement = await getAgreement(ctx.studio.id, agreementId);
  return agreement ? { ctx, agreement } : null;
}

const editable = (a: Agreement) => a.status === "draft";

// Moves the agreement's lead on, if it has one.
function leadMove(ctx: StudioContext, lead: Lead | null, event: LeadEvent) {
  if (!lead) return null;
  return db.update(leads).set({ status: statusAfter(leadStatusOf(lead), event), updatedAt: new Date() }).where(and(eq(leads.studioId, ctx.studio.id), eq(leads.id, lead.id)));
}

async function leadOf(ctx: StudioContext, agreement: Agreement) {
  return agreement.leadId ? getLead(ctx.studio.id, agreement.leadId) : null;
}

// ----- Starting a proposal -----

type Target = { leadId: string } | { projectId: string };

// Starts a proposal for a lead or an existing project: the studio's standard wording, the client's details, a fee
// worked out from the fee rules, and an AI draft of the project summary and scope from what is known so far.
export async function startAgreement(target: Target, input: unknown) {
  const ctx = await requirePermission("projects.manage");
  const parsed = startAgreementSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const studioId = ctx.studio.id;
  const type: ProposalType = parsed.data.type;

  let lead: Lead | null = null;
  let facts: StartFacts;
  let notes = parsed.data.notes;
  if ("leadId" in target) {
    lead = uuid.safeParse(target.leadId).success ? await getLead(studioId, target.leadId) : null;
    if (!lead) return fail("That lead no longer exists.");
    if (lead.status === "signed") return fail("This lead has already signed. Write any changes as a proposal on the project.");
    facts = { clientName: lead.clientName, contactName: lead.contactName ?? "", email: lead.email ?? "", phone: lead.phone ?? "", siteAddress: lead.siteAddress ?? "", rooms: lead.rooms, budgetCents: lead.budgetCents };
    notes = [lead.notes ?? "", notes].filter(Boolean).join("\n\n");
  } else {
    const found = uuid.safeParse(target.projectId).success ? await getProject(studioId, target.projectId) : null;
    if (!found) return fail("That project no longer exists.");
    const projectRooms = await listRooms(studioId, found.project.id);
    facts = {
      clientName: found.client?.name ?? "",
      contactName: "",
      email: found.client?.email ?? "",
      phone: found.client?.phone ?? "",
      siteAddress: found.project.siteAddress ?? found.client?.address ?? "",
      rooms: projectRooms.map((r) => r.name),
      budgetCents: found.project.budgetCents,
    };
    notes = [found.project.brief ?? "", found.project.scope ?? "", notes].filter(Boolean).join("\n\n");
  }

  const [settings, finance] = await Promise.all([getProposalSettings(studioId), getFinanceSettings(studioId)]);
  const fee = suggestFee({ rules: settings.feeRules, type, roomCount: facts.rooms.length, budgetCents: facts.budgetCents });
  const content: AgreementContent = newAgreementContent({ settings, type, facts, gstRegistered: finance.gstRegistered, depositBps: finance.depositPercentBps, feeCents: fee.cents });

  // The AI drafts the parts that change from client to client. If it cannot, the standard wording stands.
  let drafted = false;
  try {
    const draft = await draftAgreement({
      typeLabel: proposalTypeLabels[type],
      clientName: facts.clientName,
      siteAddress: facts.siteAddress,
      rooms: facts.rooms,
      budget: facts.budgetCents == null ? null : `${formatMoney(facts.budgetCents)} including GST`,
      notes: notes.slice(0, 6000),
      standardScope: content.scope,
      standardDeliverables: content.deliverables,
    });
    if (draft.summary) content.projectText = `${content.projectText.trim()}\n\n${draft.summary}`;
    if (draft.scope.length) content.scope = draft.scope;
    if (draft.deliverables) content.deliverables = draft.deliverables;
    drafted = true;
  } catch (error) {
    console.error("Drafting the agreement with AI failed", safeError(error));
  }

  const owner = "leadId" in target ? eq(agreements.leadId, lead!.id) : eq(agreements.projectId, target.projectId);
  const [{ last }] = await db.select({ last: max(agreements.version) }).from(agreements).where(and(eq(agreements.studioId, studioId), owner));
  const [row] = await db
    .insert(agreements)
    .values({ studioId, leadId: lead?.id ?? null, projectId: "projectId" in target ? target.projectId : null, type, content, version: (last ?? 0) + 1, feeBasis: fee.basis, createdBy: ctx.user.id })
    .returning({ id: agreements.id });
  if (lead) await db.update(leads).set({ status: statusAfter(leadStatusOf(lead), "proposal_started"), proposalType: lead.proposalType ?? type, updatedAt: new Date() }).where(and(eq(leads.studioId, studioId), eq(leads.id, lead.id)));
  await log(ctx, "agreement.created", row.id, { type, version: (last ?? 0) + 1 });
  return { ok: true as const, id: row.id, drafted };
}

// ----- Editing -----

export async function saveAgreement(agreementId: string, input: unknown) {
  const parsed = agreementFormSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const s = await scope(agreementId);
  if (!s) return gone;
  if (!editable(s.agreement)) return locked;
  const content = contentFromForm(parsed.data, s.agreement.content);
  const done = await db
    .update(agreements)
    .set({ type: parsed.data.type, content, updatedAt: new Date() })
    .where(and(eq(agreements.studioId, s.ctx.studio.id), eq(agreements.id, s.agreement.id), eq(agreements.status, "draft")))
    .returning({ id: agreements.id });
  if (!done.length) return locked;
  await log(s.ctx, "agreement.updated", s.agreement.id);
  return { ok: true as const };
}

// Asks the AI for a fresh project summary, scope and deliverables. The rest of the proposal is kept.
export async function redraftAgreement(agreementId: string, input: unknown) {
  const parsed = z.object({ notes: z.string().trim().max(4000, "Keep this under 4,000 characters") }).safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const s = await scope(agreementId);
  if (!s) return gone;
  if (!editable(s.agreement)) return locked;
  const [settings, lead] = await Promise.all([getProposalSettings(s.ctx.studio.id), leadOf(s.ctx, s.agreement)]);
  const c = s.agreement.content;
  const standard = settings.types[s.agreement.type];
  let draft;
  try {
    draft = await draftAgreement({
      typeLabel: proposalTypeLabels[s.agreement.type],
      clientName: c.client.name,
      siteAddress: c.siteAddress,
      rooms: c.rooms,
      budget: c.budget.cents == null ? null : `${formatMoney(c.budget.cents)} including GST`,
      notes: [lead?.notes ?? "", parsed.data.notes].filter(Boolean).join("\n\n").slice(0, 6000),
      standardScope: standard.scope,
      standardDeliverables: standard.deliverables,
    });
  } catch (error) {
    console.error("Redrafting the agreement failed", safeError(error));
    return fail("The AI could not redraft this just now. Try again in a moment.");
  }
  const content: AgreementContent = {
    ...c,
    projectText: draft.summary ? `${settings.projectText.trim()}\n\n${draft.summary}` : c.projectText,
    scope: draft.scope.length ? draft.scope : c.scope,
    deliverables: draft.deliverables || c.deliverables,
  };
  await db.update(agreements).set({ content, updatedAt: new Date() }).where(and(eq(agreements.studioId, s.ctx.studio.id), eq(agreements.id, s.agreement.id), eq(agreements.status, "draft")));
  await log(s.ctx, "agreement.redrafted", s.agreement.id);
  return { ok: true as const };
}

// Brings the studio's current details from Proposal Settings into a draft.
export async function refreshStudioDetails(agreementId: string) {
  const s = await scope(agreementId);
  if (!s) return gone;
  if (!editable(s.agreement)) return locked;
  const settings = await getProposalSettings(s.ctx.studio.id);
  const content: AgreementContent = { ...s.agreement.content, studio: { ...settings.studio } };
  await db.update(agreements).set({ content, updatedAt: new Date() }).where(and(eq(agreements.studioId, s.ctx.studio.id), eq(agreements.id, s.agreement.id), eq(agreements.status, "draft")));
  await log(s.ctx, "agreement.updated", s.agreement.id, { studioDetails: true });
  return { ok: true as const };
}

// A copy of a proposal as the next version, as a draft. Used after a client declines, or to change a draft that
// has been sent.
export async function newAgreementVersion(agreementId: string) {
  const s = await scope(agreementId);
  if (!s) return gone;
  const { ctx, agreement } = s;
  if (agreement.status === "signed") return fail("This agreement is signed. Changes to the work belong on the project.");
  const lead = await leadOf(ctx, agreement);
  if (lead?.status === "signed") return fail("This lead has already signed another version.");
  const open = await openRequests(ctx.studio.id, [agreement.id]);
  if (open.length) return fail("This version is out for signature. Cancel that request first.");
  const owner = agreement.leadId ? eq(agreements.leadId, agreement.leadId) : agreement.projectId ? eq(agreements.projectId, agreement.projectId) : eq(agreements.id, agreement.id);
  const [{ last }] = await db.select({ last: max(agreements.version) }).from(agreements).where(and(eq(agreements.studioId, ctx.studio.id), owner));
  const [row] = await db
    .insert(agreements)
    .values({ studioId: ctx.studio.id, leadId: agreement.leadId, projectId: agreement.projectId, type: agreement.type, content: { ...agreement.content, date: "" }, version: (last ?? agreement.version) + 1, feeBasis: agreement.feeBasis, createdBy: ctx.user.id })
    .returning({ id: agreements.id });
  const move = leadMove(ctx, lead, "proposal_started");
  if (move) await move;
  await log(ctx, "agreement.created", row.id, { type: agreement.type, version: (last ?? agreement.version) + 1, from: agreement.id });
  return { ok: true as const, id: row.id };
}

// A draft that was never sent can be deleted.
export async function deleteAgreement(agreementId: string) {
  const s = await scope(agreementId);
  if (!s) return gone;
  const { ctx, agreement } = s;
  if (agreement.status !== "draft") return fail("Only a draft can be deleted.");
  const sent = await db.select({ id: signatureRequests.id }).from(signatureRequests).where(and(eq(signatureRequests.studioId, ctx.studio.id), eq(signatureRequests.kind, "agreement"), eq(signatureRequests.targetId, agreement.id))).limit(1);
  if (sent.length) return fail("This proposal has been sent before, so it is kept as a record.");
  await db.delete(agreements).where(and(eq(agreements.studioId, ctx.studio.id), eq(agreements.id, agreement.id), eq(agreements.status, "draft")));
  await log(ctx, "agreement.deleted", agreement.id);
  return { ok: true as const, leadId: agreement.leadId, projectId: agreement.projectId };
}

// ----- Sending for signature -----

async function openRequests(studioId: string, agreementIds: string[]) {
  if (!agreementIds.length) return [];
  const rows = await db
    .select()
    .from(signatureRequests)
    .where(and(eq(signatureRequests.studioId, studioId), eq(signatureRequests.kind, "agreement"), inArray(signatureRequests.targetId, agreementIds), eq(signatureRequests.status, "sent")))
    .orderBy(desc(signatureRequests.sentAt));
  return rows;
}

// Emails the client a private link to read and sign the agreement, without signing in. What is sent is copied
// and fingerprinted now, so the client signs exactly this. The proposal is locked until the request is cancelled.
export async function sendAgreement(agreementId: string, input: unknown) {
  const parsed = sendAgreementSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const s = await scope(agreementId);
  if (!s) return gone;
  const { ctx, agreement } = s;
  if (agreement.status === "signed") return fail("This agreement is already signed.");
  if (agreement.status === "declined") return fail("This proposal was declined. Write a new version to send changes.");
  if ((await openRequests(ctx.studio.id, [agreement.id])).length) return fail("This is already waiting for a signature. Resend or cancel that request first.");
  const lead = await leadOf(ctx, agreement);
  if (lead?.status === "signed") return fail("This lead has already signed another version.");

  const email = parsed.data.email.toLowerCase();
  const content: AgreementContent = { ...agreement.content, client: { ...agreement.content.client, email: agreement.content.client.email || email }, date: agreement.content.date || todayInBrisbane() };
  const missing = missingForSending(content);
  if (missing.length) return fail(`Fill in ${missing.join(", ")} before sending.`);

  const document = renderAgreement(content, agreement.type);
  const title = `${document.title}: ${document.typeLabel}`.slice(0, 200);
  const token = newToken();
  const expiresAt = signingExpiry(Number(parsed.data.days));
  const now = new Date();
  const statements: BatchItem<"pg">[] = [
    db.update(agreements).set({ content, status: "sent", updatedAt: now }).where(and(eq(agreements.studioId, ctx.studio.id), eq(agreements.id, agreement.id), eq(agreements.status, "draft"))),
    db.insert(signatureRequests).values({
      studioId: ctx.studio.id,
      projectId: agreement.projectId,
      kind: "agreement",
      targetId: agreement.id,
      title,
      documentHash: documentHash(document),
      snapshot: document,
      recipientName: parsed.data.name,
      recipientEmail: email,
      tokenHash: token.hash,
      sentBy: ctx.user.id,
      expiresAt,
    }),
  ];
  const move = leadMove(ctx, lead, "proposal_sent");
  if (move) statements.push(move);
  await db.batch(statements as [BatchItem<"pg">, ...BatchItem<"pg">[]]);
  await log(ctx, "agreement.sent", agreement.id, { to: email, days: Number(parsed.data.days) });
  const { sending } = await getProposalSettings(ctx.studio.id);
  const emailed = await emailAgreementRequest({ studioId: ctx.studio.id, agreementId: agreement.id, to: email, name: parsed.data.name, studioName: ctx.studio.name, title: document.title, siteAddress: content.siteAddress, link: `${await appOrigin()}/sign/${token.token}`, expiresAt, message: sending.message });
  return { ok: true as const, emailed };
}

async function ownRequest(requestId: string) {
  const ctx = await requirePermission("projects.manage");
  if (!uuid.safeParse(requestId).success) return null;
  const [request] = await db
    .select()
    .from(signatureRequests)
    .where(and(eq(signatureRequests.studioId, ctx.studio.id), eq(signatureRequests.id, requestId), eq(signatureRequests.kind, "agreement")))
    .limit(1);
  if (!request) return null;
  const agreement = await getAgreement(ctx.studio.id, request.targetId);
  return agreement ? { ctx, request, agreement } : null;
}

// Emails a fresh link with a fresh time limit. The old link stops working straight away.
export async function resendAgreement(requestId: string, input: unknown) {
  const parsed = z.object({ days: sendAgreementSchema.shape.days }).safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const found = await ownRequest(requestId);
  if (!found) return fail("That request no longer exists.");
  const { ctx, request, agreement } = found;
  if (request.status !== "sent") return fail("Only a request still waiting for a signature can be sent again.");
  const token = newToken();
  const expiresAt = signingExpiry(Number(parsed.data.days));
  const done = await db
    .update(signatureRequests)
    .set({ tokenHash: token.hash, expiresAt, updatedAt: new Date() })
    .where(and(eq(signatureRequests.id, request.id), eq(signatureRequests.status, "sent")))
    .returning({ id: signatureRequests.id });
  if (!done.length) return fail("It was signed or declined a moment ago. Refresh to see.");
  await log(ctx, "agreement.resent", agreement.id, { requestId: request.id, days: Number(parsed.data.days), wasExpired: requestState(request) === "expired" });
  const emailed = await emailAgreementRequest({
    studioId: ctx.studio.id,
    agreementId: agreement.id,
    to: request.recipientEmail,
    name: request.recipientName,
    studioName: ctx.studio.name,
    title: request.snapshot.title,
    siteAddress: agreement.content.siteAddress,
    link: `${await appOrigin()}/sign/${token.token}`,
    expiresAt,
    again: true,
  });
  return { ok: true as const, emailed };
}

// Stops a request. The link stops working and the proposal goes back to a draft that can be changed.
export async function cancelAgreementRequest(requestId: string) {
  const found = await ownRequest(requestId);
  if (!found) return fail("That request no longer exists.");
  const { ctx, request, agreement } = found;
  if (request.status !== "sent") return fail("Only a request still waiting for a signature can be cancelled.");
  const now = new Date();
  const done = await db
    .update(signatureRequests)
    .set({ status: "cancelled", tokenHash: null, respondedAt: now, updatedAt: now })
    .where(and(eq(signatureRequests.id, request.id), eq(signatureRequests.status, "sent")))
    .returning({ id: signatureRequests.id });
  if (!done.length) return fail("It was signed or declined a moment ago. Refresh to see.");
  await db.update(agreements).set({ status: "draft", updatedAt: now }).where(and(eq(agreements.studioId, ctx.studio.id), eq(agreements.id, agreement.id), eq(agreements.status, "sent")));
  const move = leadMove(ctx, await leadOf(ctx, agreement), "proposal_cancelled");
  if (move) await move;
  await log(ctx, "agreement.cancelled", agreement.id, { requestId: request.id });
  return { ok: true as const };
}
