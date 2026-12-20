import "server-only";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import type { StudioContext } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { audit } from "@/lib/db/audit";
import { auditLog, clients, contacts, leads, mailMessages, mailThreads, memberships, projectMembers, supplierRequests, suppliers, users } from "@/lib/db/schema";
import { reindexSoon } from "@/lib/knowledge/sync";
import type { ThreadDetail } from "@/lib/mail/queries";
import { classifySender, EMAIL_LEAD_ACTION, emailLeadNote, emailLeadOffer, type EmailLeadOffer, type SenderBook, type SenderKind } from "./email-lead";

// The database side of making a lead from an email. Every statement names the studio. The email's text is always
// read here, on the server, from the saved message: never from anything the browser sends.

/** Everyone in the studio whose address is this one: team, clients and portal people, suppliers, trades and leads. */
async function senderBook(studioId: string, email: string): Promise<SenderBook> {
  const e = email.trim().toLowerCase();
  const [team, clientRows, portal, supplierRows, requestRows, tradeRows, leadRows] = await Promise.all([
    db
      .select({ email: users.email })
      .from(memberships)
      .innerJoin(users, eq(memberships.userId, users.id))
      .where(and(eq(memberships.studioId, studioId), inArray(memberships.role, ["studio_admin", "designer"]), sql`lower(${users.email}) = ${e}`))
      .limit(1),
    db.select({ email: clients.email }).from(clients).where(and(eq(clients.studioId, studioId), sql`lower(${clients.email}) = ${e}`)).limit(1),
    db.select({ email: users.email }).from(projectMembers).innerJoin(users, eq(projectMembers.userId, users.id)).where(and(eq(projectMembers.studioId, studioId), sql`lower(${users.email}) = ${e}`)).limit(1),
    db.select({ email: suppliers.orderEmail }).from(suppliers).where(and(eq(suppliers.studioId, studioId), sql`lower(${suppliers.orderEmail}) = ${e}`)).limit(1),
    db.select({ email: supplierRequests.toEmail }).from(supplierRequests).where(and(eq(supplierRequests.studioId, studioId), sql`lower(${supplierRequests.toEmail}) = ${e}`)).limit(1),
    db.select({ email: contacts.email }).from(contacts).where(and(eq(contacts.studioId, studioId), sql`lower(${contacts.email}) = ${e}`)).limit(1),
    db.select({ id: leads.id, name: leads.clientName, email: leads.email }).from(leads).where(and(eq(leads.studioId, studioId), sql`lower(${leads.email}) = ${e}`)).orderBy(desc(leads.updatedAt)).limit(1),
  ]);
  const list = (rows: { email: string | null }[]) => rows.map((r) => (r.email ?? "").toLowerCase()).filter(Boolean);
  return { team: list(team), clients: [...list(clientRows), ...list(portal)], suppliers: [...list(supplierRows), ...list(requestRows)], trades: list(tradeRows), leads: leadRows };
}

/** Who an address is to the studio. */
export async function senderKind(studioId: string, email: string): Promise<SenderKind> {
  return classifySender(email, await senderBook(studioId, email));
}

/** The lead made from this email thread, if one was. */
export async function leadMadeFromThread(studioId: string, threadId: string): Promise<{ id: string; name: string } | null> {
  const [row] = await db
    .select({ id: leads.id, name: leads.clientName })
    .from(auditLog)
    .innerJoin(leads, and(eq(leads.studioId, studioId), sql`${leads.id}::text = ${auditLog.targetId}`))
    .where(and(eq(auditLog.studioId, studioId), eq(auditLog.action, EMAIL_LEAD_ACTION), eq(auditLog.targetType, "lead"), sql`${auditLog.meta}->>'threadId' = ${threadId}`))
    .orderBy(desc(auditLog.createdAt))
    .limit(1);
  return row ?? null;
}

const latestInbound = (detail: ThreadDetail) => [...detail.messages].reverse().find((m) => m.direction === "in" && m.fromAddress) ?? null;

/** What the open email offers: Make a Lead, Open Lead or nothing. */
export async function emailLeadOfferFor(studioId: string, detail: ThreadDetail): Promise<EmailLeadOffer> {
  const latestIn = latestInbound(detail);
  const [linkedLead, sender] = await Promise.all([
    leadMadeFromThread(studioId, detail.thread.id),
    latestIn && !detail.thread.projectId && !detail.thread.system ? senderKind(studioId, latestIn.fromAddress) : null,
  ]);
  return emailLeadOffer({ thread: detail.thread, latestIn, sender, linkedLead });
}

export type EmailForLead = { messageId: string; threadId: string; subject: string; fromAddress: string; fromName: string | null; bodyText: string; sentAt: Date };

/**
 * A received email that a lead can be made from: in this studio, from outside, on a thread with no project that
 * the platform did not send on its own, from someone nobody in the studio knows. Null for anything else.
 */
export async function emailForLead(studioId: string, messageId: string): Promise<EmailForLead | null> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(messageId)) return null;
  const [row] = await db
    .select({ message: mailMessages, projectId: mailThreads.projectId, system: mailThreads.system })
    .from(mailMessages)
    .innerJoin(mailThreads, and(eq(mailMessages.threadId, mailThreads.id), eq(mailThreads.studioId, studioId)))
    .where(and(eq(mailMessages.studioId, studioId), eq(mailMessages.id, messageId), eq(mailMessages.direction, "in")))
    .limit(1);
  if (!row || row.projectId || row.system || !row.message.fromAddress) return null;
  const sender = await senderKind(studioId, row.message.fromAddress);
  if (sender.kind !== "unknown") return null;
  const m = row.message;
  return { messageId: m.id, threadId: m.threadId, subject: m.subject, fromAddress: m.fromAddress, fromName: m.fromName, bodyText: m.bodyText, sentAt: m.sentAt ?? m.createdAt };
}

/**
 * Keeps the link from a new lead to the email it was made from (in the lead's activity), leaves a note on the
 * thread and marks the thread as handled, so it leaves Needs Reply and Needs Sorting.
 */
export async function linkLeadToEmail(ctx: StudioContext, leadId: string, leadName: string, email: EmailForLead): Promise<void> {
  const now = new Date();
  await audit({ studioId: ctx.studio.id, userId: ctx.user.id, action: EMAIL_LEAD_ACTION, targetType: "lead", targetId: leadId, meta: { threadId: email.threadId, messageId: email.messageId, subject: email.subject, from: email.fromAddress } });
  await db.insert(mailMessages).values({ studioId: ctx.studio.id, threadId: email.threadId, direction: "note", fromAddress: ctx.user.email, fromName: ctx.user.name, subject: email.subject, bodyText: emailLeadNote(leadName, ctx.user.name), sentBy: ctx.user.id, sentAt: now });
  await db
    .update(mailThreads)
    .set({ status: "closed", needsSorting: false, followUpAt: null, updatedAt: now })
    .where(and(eq(mailThreads.studioId, ctx.studio.id), eq(mailThreads.id, email.threadId)));
  reindexSoon({ type: "mail", id: email.threadId });
}

/** The email a lead was made from, for a link on the lead page. Null for every other lead. */
export async function emailOriginFor(studioId: string, leadId: string): Promise<{ threadId: string; subject: string; from: string; at: Date } | null> {
  const [row] = await db
    .select({ meta: auditLog.meta, at: auditLog.createdAt })
    .from(auditLog)
    .where(and(eq(auditLog.studioId, studioId), eq(auditLog.action, EMAIL_LEAD_ACTION), eq(auditLog.targetType, "lead"), eq(auditLog.targetId, leadId)))
    .orderBy(desc(auditLog.createdAt))
    .limit(1);
  const meta = (row?.meta ?? {}) as Record<string, unknown>;
  if (!row || typeof meta.threadId !== "string") return null;
  // The thread must still be the studio's own before it is linked.
  const [thread] = await db.select({ id: mailThreads.id }).from(mailThreads).where(and(eq(mailThreads.studioId, studioId), eq(mailThreads.id, meta.threadId))).limit(1);
  if (!thread) return null;
  return { threadId: thread.id, subject: typeof meta.subject === "string" ? meta.subject : "Email", from: typeof meta.from === "string" ? meta.from : "", at: row.at };
}
