"use server";

import { reindexSoon } from "@/lib/knowledge/sync";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { extractLead } from "@/lib/ai/extract-lead";
import { requirePermission, type StudioContext } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { audit } from "@/lib/db/audit";
import { agreements, leads, signatureRequests } from "@/lib/db/schema";
import { emailEnquiryText } from "@/lib/leads/email-lead";
import { emailForLead, leadMadeFromThread, linkLeadToEmail } from "@/lib/leads/email-intake";
import { canMarkLost, canMarkSigned, canReopen, statusAfter } from "@/lib/leads/pipeline";
import { getLead, leadStatusOf } from "@/lib/leads/queries";
import { emailPortalWelcome } from "@/lib/portal/access";
import { parseMoney } from "@/lib/pricing/money";
import { convertLead } from "@/lib/proposals/conversion";
import { roomsFromText } from "@/lib/proposals/form";
import { enquirySchema, leadSchema, lostReasonText, lostSchema, startProjectSchema, type LeadInput } from "@/lib/validation/leads";
import { safeError } from "@/lib/log/safe-error";

const invalid = (error: z.ZodError) => ({ ok: false as const, fieldErrors: z.flattenError(error).fieldErrors as Record<string, string[] | undefined> });
const fail = (formError: string) => ({ ok: false as const, formError });
const gone = fail("That lead no longer exists.");
const uuid = z.uuid();
const log = (ctx: StudioContext, action: string, leadId: string, meta?: Record<string, unknown>) => audit({ studioId: ctx.studio.id, userId: ctx.user.id, action, targetType: "lead", targetId: leadId, meta });
const orNull = (v: string) => (v.trim() === "" ? null : v.trim());

// Leads are for the studio only. Every action checks the person can run projects and keeps to their studio.
async function scope(leadId: string) {
  const ctx = await requirePermission("projects.manage");
  if (!uuid.safeParse(leadId).success) return null;
  const lead = await getLead(ctx.studio.id, leadId);
  return lead ? { ctx, lead } : null;
}

const values = (d: LeadInput) => ({
  clientName: d.clientName,
  contactName: orNull(d.contactName),
  email: orNull(d.email.toLowerCase()),
  phone: orNull(d.phone),
  siteAddress: orNull(d.siteAddress),
  source: d.source,
  proposalType: d.proposalType || null,
  rooms: roomsFromText(d.rooms),
  budgetCents: parseMoney(d.budget),
  notes: orNull(d.notes),
});

// fromEmail is the id of a received email the lead is made from. The server checks the email again, keeps a link
// from the lead to its thread and marks the thread as handled. A thread already made into a lead is not made twice.
export async function createLead(input: unknown, from?: { fromEmail?: string | null }) {
  const ctx = await requirePermission("projects.manage");
  const parsed = leadSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const email = from?.fromEmail ? await emailForLead(ctx.studio.id, from.fromEmail) : null;
  if (from?.fromEmail && !email) return fail("That email can no longer be made into a lead. It may be filed on a project, or the sender is already known.");
  if (email) {
    const made = await leadMadeFromThread(ctx.studio.id, email.threadId);
    if (made) return fail(`A lead was already made from this email: ${made.name}.`);
  }
  const [row] = await db
    .insert(leads)
    .values({ studioId: ctx.studio.id, createdBy: ctx.user.id, ...values(parsed.data) })
    .returning({ id: leads.id });
  await log(ctx, "lead.created", row.id, { source: parsed.data.source });
  if (email) await linkLeadToEmail(ctx, row.id, parsed.data.clientName, email);
  reindexSoon({ type: "lead", id: row.id });
  return { ok: true as const, id: row.id };
}

export async function updateLead(leadId: string, input: unknown) {
  reindexSoon({ type: "lead", id: leadId });
  const parsed = leadSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const s = await scope(leadId);
  if (!s) return gone;
  await db
    .update(leads)
    .set({ ...values(parsed.data), updatedAt: new Date() })
    .where(and(eq(leads.studioId, s.ctx.studio.id), eq(leads.id, s.lead.id)));
  await log(s.ctx, "lead.updated", s.lead.id);
  return { ok: true as const };
}

// Reads a pasted enquiry into the New Lead form. Nothing is saved until the designer presses Add Lead.
// Given { emailId } instead, it reads a received email: the server loads the message itself and never uses text
// from the browser. The sender's own name and address fill any gap the reader leaves.
export async function readEnquiry(input: unknown) {
  const ctx = await requirePermission("projects.manage");
  const byEmail = z.object({ emailId: z.uuid() }).safeParse(input);
  if (byEmail.success) {
    const email = await emailForLead(ctx.studio.id, byEmail.data.emailId);
    if (!email) return fail("That email can no longer be made into a lead.");
    const draft = await extractLead(emailEnquiryText(email));
    return {
      ok: true as const,
      draft: { ...draft, email: draft.email || email.fromAddress, clientName: draft.clientName || email.fromName?.trim() || "" },
    };
  }
  const parsed = enquirySchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const draft = await extractLead(parsed.data.text);
  return { ok: true as const, draft };
}

export async function markLeadLost(leadId: string, input: unknown) {
  reindexSoon({ type: "lead", id: leadId });
  const parsed = lostSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const s = await scope(leadId);
  if (!s) return gone;
  if (!canMarkLost(leadStatusOf(s.lead))) return fail("A signed lead cannot be marked as lost.");
  // Anything still out for signature is withdrawn, so the link stops working.
  await withdrawOpenRequests(s.ctx, s.lead.id);
  await db
    .update(leads)
    .set({ status: statusAfter(leadStatusOf(s.lead), "marked_lost"), lostReason: lostReasonText(parsed.data), updatedAt: new Date() })
    .where(and(eq(leads.studioId, s.ctx.studio.id), eq(leads.id, s.lead.id)));
  await log(s.ctx, "lead.lost", s.lead.id, { reason: lostReasonText(parsed.data) });
  return { ok: true as const };
}

export async function reopenLead(leadId: string) {
  reindexSoon({ type: "lead", id: leadId });
  const s = await scope(leadId);
  if (!s) return gone;
  if (!canReopen(leadStatusOf(s.lead))) return fail("Only a lost lead can be reopened.");
  const [any] = await db.select({ id: agreements.id }).from(agreements).where(and(eq(agreements.studioId, s.ctx.studio.id), eq(agreements.leadId, s.lead.id))).limit(1);
  await db
    .update(leads)
    .set({ status: statusAfter("lost", "reopened", { hasProposals: Boolean(any) }), lostReason: null, updatedAt: new Date() })
    .where(and(eq(leads.studioId, s.ctx.studio.id), eq(leads.id, s.lead.id)));
  await log(s.ctx, "lead.reopened", s.lead.id);
  return { ok: true as const };
}

// For a lead that signed on paper or by email. Anything still out for signature is withdrawn.
export async function markLeadSigned(leadId: string) {
  reindexSoon({ type: "lead", id: leadId });
  const s = await scope(leadId);
  if (!s) return gone;
  if (!canMarkSigned(leadStatusOf(s.lead))) return fail("This lead is already signed.");
  await withdrawOpenRequests(s.ctx, s.lead.id);
  await db
    .update(leads)
    .set({ status: statusAfter(leadStatusOf(s.lead), "marked_signed"), lostReason: null, updatedAt: new Date() })
    .where(and(eq(leads.studioId, s.ctx.studio.id), eq(leads.id, s.lead.id)));
  await log(s.ctx, "lead.marked_signed", s.lead.id);
  return { ok: true as const };
}

async function withdrawOpenRequests(ctx: StudioContext, leadId: string) {
  const mine = await db.select({ id: agreements.id }).from(agreements).where(and(eq(agreements.studioId, ctx.studio.id), eq(agreements.leadId, leadId)));
  for (const a of mine) {
    const now = new Date();
    const done = await db
      .update(signatureRequests)
      .set({ status: "cancelled", tokenHash: null, respondedAt: now, updatedAt: now })
      .where(and(eq(signatureRequests.studioId, ctx.studio.id), eq(signatureRequests.kind, "agreement"), eq(signatureRequests.targetId, a.id), eq(signatureRequests.status, "sent")))
      .returning({ id: signatureRequests.id });
    if (done.length) await db.update(agreements).set({ status: "draft", updatedAt: now }).where(and(eq(agreements.studioId, ctx.studio.id), eq(agreements.id, a.id), eq(agreements.status, "sent")));
  }
}

// Turns a signed lead into a client and a project. Safe to press twice: the second press finds the project.
export async function startProjectFromLead(leadId: string, input: unknown) {
  reindexSoon({ type: "lead", id: leadId });
  const parsed = startProjectSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const s = await scope(leadId);
  if (!s) return gone;
  const { ctx, lead } = s;
  if (leadStatusOf(lead) !== "signed") return fail("Only a signed lead can become a project. Mark it as signed first.");
  if (lead.projectId) return { ok: true as const, projectId: lead.projectId };
  // The signed agreement if there is one, otherwise the newest proposal, which was signed on paper.
  const mine = await db
    .select()
    .from(agreements)
    .where(and(eq(agreements.studioId, ctx.studio.id), eq(agreements.leadId, lead.id)))
    .orderBy(desc(agreements.version));
  const agreement = mine.find((a) => a.status === "signed") ?? mine[0] ?? null;
  let conversion;
  try {
    conversion = await convertLead(ctx.studio.id, lead, agreement, { actorUserId: ctx.user.id, invitePortal: parsed.data.invitePortal, depositInvoice: parsed.data.depositInvoice });
  } catch (error) {
    console.error("Starting the project from a lead failed", safeError(error));
    return fail("The project could not be set up just now. Nothing was changed. Try again in a moment.");
  }
  if (!conversion) return gone;
  if (conversion.portal === "invited" && conversion.portalEmail && conversion.created) {
    await emailPortalWelcome({ studioId: ctx.studio.id, to: conversion.portalEmail, name: lead.contactName || lead.clientName, studioName: ctx.studio.name, projectNames: [conversion.projectName] });
  }
  return { ok: true as const, projectId: conversion.projectId, portal: conversion.portal };
}

// A lead that never went anywhere can be deleted. Its proposals go with it. A lead that became a project is kept.
export async function deleteLead(leadId: string) {
  reindexSoon({ type: "lead", id: leadId });
  const s = await scope(leadId);
  if (!s) return gone;
  if (s.lead.projectId) return fail("This lead became a project, so it is kept as the record of how the project started.");
  await withdrawOpenRequests(s.ctx, s.lead.id);
  await db.delete(leads).where(and(eq(leads.studioId, s.ctx.studio.id), eq(leads.id, s.lead.id)));
  await log(s.ctx, "lead.deleted", s.lead.id, { name: s.lead.clientName });
  return { ok: true as const };
}
