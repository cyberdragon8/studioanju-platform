import "server-only";
import { and, desc, eq, exists, gt, gte, inArray, isNotNull, isNull, lt, ne, notExists, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { can } from "@/lib/auth/permissions";
import type { StudioContext } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { notPractice, notPracticeProject } from "@/lib/learn/practice";
import {
  agreements,
  auditLog,
  bills,
  documents,
  emailMessages,
  floorPlans,
  invoices,
  leads,
  mailMessages,
  mailThreads,
  memberships,
  presentationComments,
  presentationDecisions,
  presentationSections,
  presentations,
  projectMessages,
  projects,
  renders,
  rooms,
  roomSchemes,
  signatureRequests,
  supplierRequestLines,
  supplierRequests,
  suppliers,
} from "@/lib/db/schema";
import { ENQUIRY_ACTION } from "@/lib/leads/enquiry";
import { startProposalHref } from "@/lib/leads/start";
import { lineStatusLabels } from "@/lib/orders/compose";
import { formatMoney } from "@/lib/pricing/money";
import { signableHref } from "@/lib/signatures/document";
import { sourcingInboxItems } from "@/lib/sourcing/inbox";
import { supplierUpdateInboxItems } from "@/lib/scraping/round-notice-server";
import { taskInboxItems } from "@/lib/tasks/inbox";
import { reminderInboxItems } from "@/lib/finance/reminder-queries";
import { countUnread, oneLine, overdueFrom, schemeBatchItems, sortNewestFirst, todayIn, type InboxItem } from "./group";

// The "Needs You" feed: things across the studio's projects that are waiting on someone in the studio.
// It is built from records that already exist, with one small query per kind of item, each with a limit,
// run side by side. Every query filters on the studio. Clients never get a feed.

const DAY = 24 * 60 * 60 * 1000;
// Finished work is only news for a while. Anything still unanswered or unpaid stays until it is dealt with.
const RECENT_DAYS = 30;
const FINISHED_DAYS = 14;

export type InboxFeed = { items: InboxItem[]; unreadCount: number; seenAt: string | null };

function actorOf(ctx: StudioContext) {
  return { platformRole: ctx.user.platformRole, role: ctx.role };
}

/** Whether this person gets an inbox at all. Studio admins and designers do. Clients do not. */
export function hasInbox(ctx: StudioContext) {
  return can(actorOf(ctx), "projects.manage");
}

async function seenAtFor(ctx: StudioContext): Promise<Date | null> {
  const [row] = await db
    .select({ seenAt: memberships.inboxSeenAt })
    .from(memberships)
    .where(and(eq(memberships.studioId, ctx.studio.id), eq(memberships.userId, ctx.user.id)))
    .limit(1);
  return row?.seenAt ?? null;
}

export async function inboxFeed(ctx: StudioContext, options: { limit?: number; now?: Date } = {}): Promise<InboxFeed> {
  if (!hasInbox(ctx)) return { items: [], unreadCount: 0, seenAt: null };
  const limit = Math.max(1, Math.min(options.limit ?? 50, 200));
  const now = options.now ?? new Date();
  const studioId = ctx.studio.id;
  const actor = actorOf(ctx);
  const seesCosts = can(actor, "projects.view_costs");
  const seesAccounts = can(actor, "studio.manage_accounting");
  const isAdmin = can(actor, "studio.manage_team");
  // New website enquiries are for studio admins, the same people who are emailed about them.
  const seesEnquiries = isAdmin;
  const recent = new Date(now.getTime() - RECENT_DAYS * DAY);
  const finished = new Date(now.getTime() - FINISHED_DAYS * DAY);
  // Each source can fill the whole feed on its own, so ask each for the full limit, and never fewer than 50
  // so the count of new items stays right when only a few are shown.
  const per = Math.max(limit, 50);

  const reply = alias(presentationComments, "reply");
  const answer = alias(projectMessages, "answer");

  const [seenAt, messages, comments, decisions, replies, lines, renderRows, schemeRows, planRows, documentRows, invoiceRows, billRows, signatureRows, mailRows, enquiryRows] = await Promise.all([
    seenAtFor(ctx),

    // Client messages the studio has not answered yet in the project's thread.
    db
      .select({ id: projectMessages.id, author: projectMessages.authorName, body: projectMessages.body, at: projectMessages.createdAt, projectId: projects.id, projectName: projects.name })
      .from(projectMessages)
      .innerJoin(projects, and(eq(projectMessages.projectId, projects.id), eq(projects.studioId, studioId), notPractice()))
      .where(
        and(
          eq(projectMessages.studioId, studioId),
          eq(projectMessages.fromStudio, false),
          gte(projectMessages.createdAt, recent),
          notExists(
            db
              .select({ one: sql`1` })
              .from(answer)
              .where(and(eq(answer.studioId, studioId), eq(answer.projectId, projectMessages.projectId), eq(answer.fromStudio, true), gt(answer.createdAt, projectMessages.createdAt))),
          ),
        ),
      )
      .orderBy(desc(projectMessages.createdAt))
      .limit(per),

    // Client comments the studio has not replied to yet on the same section.
    db
      .select({
        id: presentationComments.id,
        author: presentationComments.authorName,
        body: presentationComments.body,
        at: presentationComments.createdAt,
        sectionTitle: presentationSections.title,
        presentationId: presentations.id,
        presentationTitle: presentations.title,
        projectId: projects.id,
        projectName: projects.name,
      })
      .from(presentationComments)
      .innerJoin(presentationSections, eq(presentationComments.sectionId, presentationSections.id))
      .innerJoin(presentations, eq(presentationComments.presentationId, presentations.id))
      .innerJoin(projects, and(eq(presentations.projectId, projects.id), eq(projects.studioId, studioId), notPractice()))
      .where(
        and(
          eq(presentationComments.studioId, studioId),
          eq(presentationComments.fromStudio, "no"),
          gte(presentationComments.createdAt, recent),
          notExists(
            db
              .select({ one: sql`1` })
              .from(reply)
              .where(and(eq(reply.sectionId, presentationComments.sectionId), eq(reply.fromStudio, "yes"), gt(reply.createdAt, presentationComments.createdAt))),
          ),
        ),
      )
      .orderBy(desc(presentationComments.createdAt))
      .limit(per),

    // Client approvals and requests for changes.
    db
      .select({
        id: presentationDecisions.id,
        decision: presentationDecisions.decision,
        note: presentationDecisions.note,
        by: presentationDecisions.decidedByName,
        productName: presentationDecisions.productName,
        at: presentationDecisions.createdAt,
        sectionTitle: presentationSections.title,
        presentationId: presentations.id,
        presentationTitle: presentations.title,
        projectId: projects.id,
        projectName: projects.name,
      })
      .from(presentationDecisions)
      .innerJoin(presentationSections, eq(presentationDecisions.sectionId, presentationSections.id))
      .innerJoin(presentations, eq(presentationDecisions.presentationId, presentations.id))
      .innerJoin(projects, and(eq(presentations.projectId, projects.id), eq(projects.studioId, studioId), notPractice()))
      .where(and(eq(presentationDecisions.studioId, studioId), gte(presentationDecisions.createdAt, recent)))
      .orderBy(desc(presentationDecisions.createdAt))
      .limit(per),

    // Supplier replies on requests that are still open. Ordering shows trade costs, so only for those who see costs.
    seesCosts
      ? db
          .select({
            id: emailMessages.id,
            body: emailMessages.bodyText,
            at: emailMessages.createdAt,
            requestId: supplierRequests.id,
            kind: supplierRequests.kind,
            poNumber: supplierRequests.poNumber,
            supplierName: suppliers.name,
            projectId: projects.id,
            projectName: projects.name,
          })
          .from(emailMessages)
          .innerJoin(supplierRequests, eq(emailMessages.requestId, supplierRequests.id))
          .innerJoin(suppliers, eq(supplierRequests.supplierId, suppliers.id))
          .innerJoin(projects, and(eq(supplierRequests.projectId, projects.id), eq(projects.studioId, studioId), notPractice()))
          .where(and(eq(emailMessages.studioId, studioId), eq(emailMessages.direction, "in"), ne(supplierRequests.status, "closed"), gte(emailMessages.createdAt, recent)))
          .orderBy(desc(emailMessages.createdAt))
          .limit(per)
      : [],

    // Lines a supplier has said are on back order or not available, on requests that are still open.
    seesCosts
      ? db
          .select({
            id: supplierRequestLines.id,
            status: supplierRequestLines.status,
            productName: supplierRequestLines.productName,
            roomName: supplierRequestLines.roomName,
            note: supplierRequestLines.note,
            at: supplierRequests.updatedAt,
            requestId: supplierRequests.id,
            supplierName: suppliers.name,
            projectId: projects.id,
            projectName: projects.name,
          })
          .from(supplierRequestLines)
          .innerJoin(supplierRequests, eq(supplierRequestLines.requestId, supplierRequests.id))
          .innerJoin(suppliers, eq(supplierRequests.supplierId, suppliers.id))
          .innerJoin(projects, and(eq(supplierRequests.projectId, projects.id), eq(projects.studioId, studioId), notPractice()))
          .where(and(eq(supplierRequestLines.studioId, studioId), inArray(supplierRequestLines.status, ["backordered", "unavailable"]), ne(supplierRequests.status, "closed")))
          .orderBy(desc(supplierRequests.updatedAt))
          .limit(per)
      : [],

    // Renders that finished or failed. Renders made for a proposed scheme are covered by the scheme item.
    db
      .select({ id: renders.id, status: renders.status, error: renders.error, at: renders.createdAt, roomName: rooms.name, projectId: projects.id, projectName: projects.name })
      .from(renders)
      .innerJoin(rooms, eq(renders.roomId, rooms.id))
      .innerJoin(projects, and(eq(renders.projectId, projects.id), eq(projects.studioId, studioId), notPractice()))
      .where(and(eq(renders.studioId, studioId), inArray(renders.status, ["ready", "failed"]), isNull(renders.schemeId), gte(renders.createdAt, finished)))
      .orderBy(desc(renders.createdAt))
      .limit(per),

    // Recent schemes, every status, so each batch can be judged as a whole. Three to a batch.
    db
      .select({
        id: roomSchemes.id,
        batchId: roomSchemes.batchId,
        status: roomSchemes.status,
        error: roomSchemes.error,
        createdAt: roomSchemes.createdAt,
        projectId: projects.id,
        projectName: projects.name,
        roomId: rooms.id,
        roomName: rooms.name,
      })
      .from(roomSchemes)
      .innerJoin(rooms, eq(roomSchemes.roomId, rooms.id))
      .innerJoin(projects, and(eq(roomSchemes.projectId, projects.id), eq(projects.studioId, studioId), notPractice()))
      .where(and(eq(roomSchemes.studioId, studioId), gte(roomSchemes.createdAt, finished)))
      .orderBy(desc(roomSchemes.createdAt))
      .limit(per * 3),

    // Uploaded plans the AI has read and are waiting to be checked, or could not be read.
    db
      .select({ id: floorPlans.id, name: floorPlans.name, status: floorPlans.status, error: floorPlans.error, at: floorPlans.updatedAt, projectId: projects.id, projectName: projects.name })
      .from(floorPlans)
      .innerJoin(projects, and(eq(floorPlans.projectId, projects.id), eq(projects.studioId, studioId), notPractice()))
      .where(and(eq(floorPlans.studioId, studioId), inArray(floorPlans.status, ["draft", "failed"]), isNotNull(floorPlans.sourcePathname), gte(floorPlans.updatedAt, recent)))
      .orderBy(desc(floorPlans.updatedAt))
      .limit(per),

    // Imported documents the AI has read and are waiting to be checked, or could not be read.
    db
      .select({ id: documents.id, filename: documents.filename, status: documents.status, error: documents.error, at: documents.createdAt, projectId: projects.id, projectName: projects.name })
      .from(documents)
      .innerJoin(projects, and(eq(documents.projectId, projects.id), eq(projects.studioId, studioId), notPractice()))
      .where(and(eq(documents.studioId, studioId), inArray(documents.status, ["draft", "failed"]), gte(documents.createdAt, recent)))
      .orderBy(desc(documents.createdAt))
      .limit(per),

    // Client invoices past their due date and not fully paid.
    seesCosts
      ? db
          .select({
            id: invoices.id,
            title: invoices.title,
            number: invoices.xeroNumber,
            dueDate: invoices.dueDate,
            totalCents: invoices.totalCents,
            paidCents: invoices.amountPaidCents,
            projectId: projects.id,
            projectName: projects.name,
          })
          .from(invoices)
          .innerJoin(projects, and(eq(invoices.projectId, projects.id), eq(projects.studioId, studioId), notPractice()))
          .where(and(eq(invoices.studioId, studioId), inArray(invoices.status, ["in_xero", "part_paid"]), lt(invoices.dueDate, todayIn(now))))
          .orderBy(desc(invoices.dueDate))
          .limit(per)
      : [],

    // Supplier bills in Xero waiting for a studio admin to approve them.
    seesAccounts
      ? db
          .select({
            id: bills.id,
            reference: bills.supplierReference,
            totalCents: bills.totalCents,
            at: bills.updatedAt,
            supplierName: suppliers.name,
            projectId: projects.id,
            projectName: projects.name,
          })
          .from(bills)
          .innerJoin(suppliers, eq(bills.supplierId, suppliers.id))
          .innerJoin(projects, and(eq(bills.projectId, projects.id), eq(projects.studioId, studioId), notPractice()))
          .where(and(eq(bills.studioId, studioId), eq(bills.status, "in_xero")))
          .orderBy(desc(bills.updatedAt))
          .limit(per)
      : [],

    // Documents a client has signed or declined to sign. An agreement sent to a lead has no project until it
    // is signed, so it is named after the lead.
    db
      .select({
        id: signatureRequests.id,
        kind: signatureRequests.kind,
        status: signatureRequests.status,
        title: signatureRequests.title,
        targetId: signatureRequests.targetId,
        recipient: signatureRequests.recipientName,
        reason: signatureRequests.declineReason,
        at: signatureRequests.respondedAt,
        projectId: projects.id,
        projectName: projects.name,
        leadName: leads.clientName,
      })
      .from(signatureRequests)
      .leftJoin(projects, and(eq(signatureRequests.projectId, projects.id), eq(projects.studioId, studioId)))
      .leftJoin(agreements, and(eq(signatureRequests.kind, "agreement"), eq(agreements.id, signatureRequests.targetId), eq(agreements.studioId, studioId)))
      .leftJoin(leads, and(eq(agreements.leadId, leads.id), eq(leads.studioId, studioId)))
      .where(
        and(
          eq(signatureRequests.studioId, studioId),
          inArray(signatureRequests.status, ["signed", "declined"]),
          gte(signatureRequests.respondedAt, recent),
          or(isNotNull(projects.id), isNotNull(leads.id)),
          // Practice Home work never needs anyone.
          notPracticeProject(projects.id),
        ),
      )
      .orderBy(desc(signatureRequests.respondedAt))
      .limit(per),

    // Project mail still waiting on a reply: the newest email in each conversation, for whoever it is assigned to,
    // or when nobody is, for the people running the project. Replies to supplier requests are covered above.
    db
      .selectDistinctOn([mailThreads.id], {
        threadId: mailThreads.id,
        projectId: mailThreads.projectId,
        needsSorting: mailThreads.needsSorting,
        subject: mailThreads.subject,
        fromName: mailMessages.fromName,
        fromAddress: mailMessages.fromAddress,
        body: mailMessages.bodyText,
        at: mailMessages.createdAt,
        projectName: projects.name,
      })
      .from(mailMessages)
      .innerJoin(mailThreads, eq(mailMessages.threadId, mailThreads.id))
      .leftJoin(projects, and(eq(mailThreads.projectId, projects.id), eq(projects.studioId, studioId)))
      .where(
        and(
          eq(mailMessages.studioId, studioId),
          eq(mailMessages.direction, "in"),
          eq(mailThreads.status, "needs_reply"),
          isNull(mailThreads.supplierRequestId),
          notPracticeProject(projects.id),
          gte(mailMessages.createdAt, recent),
          or(isNull(mailThreads.snoozedUntil), lt(mailThreads.snoozedUntil, now)),
          or(eq(mailThreads.assignedTo, ctx.user.id), and(isNull(mailThreads.assignedTo), isAdmin ? sql`true` : or(isNull(mailThreads.projectId), sql`coalesce(${projects.assignedTo}, ${projects.createdBy}) = ${ctx.user.id}`, and(isNull(projects.assignedTo), isNull(projects.createdBy))))),
        ),
      )
      .orderBy(mailThreads.id, desc(mailMessages.createdAt))
      .limit(per),

    // Enquiries from the website form that nobody has acted on yet. They leave once the lead moves on from New.
    seesEnquiries
      ? db
          .select({ id: leads.id, name: leads.clientName, email: leads.email, at: leads.createdAt })
          .from(leads)
          .where(
            and(
              eq(leads.studioId, studioId),
              eq(leads.status, "new"),
              gte(leads.createdAt, recent),
              exists(
                db
                  .select({ one: sql`1` })
                  .from(auditLog)
                  .where(and(eq(auditLog.studioId, studioId), eq(auditLog.action, ENQUIRY_ACTION), eq(auditLog.targetType, "lead"), eq(auditLog.targetId, sql`${leads.id}::text`))),
              ),
            ),
          )
          .orderBy(desc(leads.createdAt))
          .limit(per)
      : [],
  ]);

  const items: InboxItem[] = [
    ...enquiryRows.map((e) => ({
      id: `enquiry:${e.id}`,
      kind: "enquiry" as const,
      title: `New Enquiry From ${e.name}`,
      detail: "Sent through the website enquiry form. Start the proposal with the details already filled in.",
      projectName: "Leads",
      at: e.at.toISOString(),
      href: `/leads/${e.id}`,
      action: { label: "Start Proposal", href: startProposalHref({ id: e.id, clientName: e.name, email: e.email }) },
      secondary: { label: "Set Up Project", href: `/projects/new?lead=${e.id}` },
    })),
    ...messages.map((m) => ({
      id: `message:${m.id}`,
      kind: "message" as const,
      title: `Message From ${m.author}`,
      detail: `"${oneLine(m.body, 120)}"`,
      projectName: m.projectName,
      at: m.at.toISOString(),
      href: `/projects/${m.projectId}/messages`,
    })),
    ...comments.map((c) => ({
      id: `comment:${c.id}`,
      kind: "comment" as const,
      title: `Comment From ${c.author}`,
      detail: `On ${c.sectionTitle}: "${oneLine(c.body, 120)}"`,
      projectName: c.projectName,
      at: c.at.toISOString(),
      href: `/projects/${c.projectId}/presentations/${c.presentationId}`,
    })),
    ...decisions.map((d) => {
      const what = d.productName ? `${d.productName} in ${d.sectionTitle}` : d.sectionTitle;
      return {
        id: `decision:${d.id}`,
        kind: "decision" as const,
        title: d.decision === "approved" ? `Approved by ${d.by}` : `Changes Asked For by ${d.by}`,
        detail: d.note ? `${what}: "${oneLine(d.note, 110)}"` : `${what}, in ${d.presentationTitle}`,
        projectName: d.projectName,
        at: d.at.toISOString(),
        href: `/projects/${d.projectId}/presentations/${d.presentationId}`,
        problem: d.decision === "declined",
      };
    }),
    ...replies.map((r) => ({
      id: `supplier:${r.id}`,
      kind: "supplier" as const,
      title: `Reply From ${r.supplierName}`,
      detail: oneLine(r.body) || (r.kind === "order" ? `About order ${r.poNumber ?? ""}`.trim() : "About a stock check"),
      projectName: r.projectName,
      at: r.at.toISOString(),
      href: `/projects/${r.projectId}/orders/${r.requestId}`,
    })),
    ...lines.map((l) => ({
      id: `line:${l.id}`,
      kind: "supplier" as const,
      title: `${lineStatusLabels[l.status]}: ${l.productName}`,
      detail: [`${l.supplierName}, for ${l.roomName}`, l.note ? oneLine(l.note, 80) : null].filter(Boolean).join(". "),
      projectName: l.projectName,
      at: l.at.toISOString(),
      href: `/projects/${l.projectId}/orders/${l.requestId}`,
      problem: true,
    })),
    ...renderRows.map((r) => ({
      id: `render:${r.id}`,
      kind: "render" as const,
      title: r.status === "ready" ? `Render Finished for ${r.roomName}` : `Render Failed for ${r.roomName}`,
      detail: r.status === "ready" ? "Ready to look over and add to a presentation." : oneLine(r.error) || "The render could not be made. Try again.",
      projectName: r.projectName,
      at: r.at.toISOString(),
      href: `/projects/${r.projectId}/renders/${r.id}`,
      problem: r.status === "failed",
    })),
    ...schemeBatchItems(schemeRows),
    ...planRows.map((p) => ({
      id: `plan:${p.id}`,
      kind: "plan" as const,
      title: p.status === "draft" ? "Floor Plan Ready to Check" : "Floor Plan Could Not Be Read",
      detail: p.status === "draft" ? `${p.name} has been redrawn. Check the walls and scale.` : oneLine(p.error) || `${p.name} could not be read.`,
      projectName: p.projectName,
      at: p.at.toISOString(),
      href: `/projects/${p.projectId}/plans/${p.id}`,
      problem: p.status === "failed",
    })),
    ...documentRows.map((d) => ({
      id: `document:${d.id}`,
      kind: "document" as const,
      title: d.status === "draft" ? "Document Ready to Check" : "Document Could Not Be Read",
      detail: d.status === "draft" ? `${d.filename} has been read. Check the details before accepting them.` : oneLine(d.error) || `${d.filename} could not be read.`,
      projectName: d.projectName,
      at: d.at.toISOString(),
      href: `/projects/${d.projectId}/documents/${d.id}`,
      problem: d.status === "failed",
    })),
    ...invoiceRows.map((i) => ({
      id: `invoice:${i.id}`,
      kind: "invoice" as const,
      title: `Invoice Overdue${i.number ? `: ${i.number}` : ""}`,
      detail: `${i.title}, ${formatMoney(i.totalCents - i.paidCents)} still to pay.`,
      projectName: i.projectName,
      at: overdueFrom(i.dueDate),
      href: `/projects/${i.projectId}/money`,
      problem: true,
    })),
    ...signatureRows.map((r) => ({
      id: `signature:${r.id}`,
      kind: "signature" as const,
      title: r.status === "signed" ? `Signed by ${r.recipient}` : `Declined by ${r.recipient}`,
      detail: r.status === "declined" && r.reason ? `${r.title}: "${oneLine(r.reason, 110)}"` : r.title,
      projectName: r.projectName ?? r.leadName ?? "",
      at: (r.at ?? now).toISOString(),
      href: signableHref(r.kind, r.projectId, r.targetId),
      problem: r.status === "declined",
    })),
    ...mailRows.map((m) => ({
      id: `mail:${m.threadId}`,
      kind: "mail" as const,
      title: `Email From ${m.fromName || m.fromAddress}`,
      detail: `${m.subject}: "${oneLine(m.body, 100)}"`,
      projectName: m.projectName ?? (m.needsSorting ? "Needs Sorting" : "No Project"),
      at: m.at.toISOString(),
      href: m.projectId ? `/projects/${m.projectId}/mail?thread=${m.threadId}` : `/inbox/email?view=${m.needsSorting ? "sorting" : "all"}&thread=${m.threadId}`,
    })),
    ...billRows.map((b) => ({
      id: `bill:${b.id}`,
      kind: "bill" as const,
      title: "Bill Waiting for Approval",
      detail: `${b.supplierName}, ${b.reference}, ${formatMoney(b.totalCents)}`,
      projectName: b.projectName,
      at: b.at.toISOString(),
      href: `/projects/${b.projectId}/money`,
    })),
  ];

  // Price and stock alerts and overdue samples, from lib/sourcing.
  items.push(...(await sourcingInboxItems(studioId, per, now)));
  // Tasks given to this person, their overdue tasks and comments that name them, from lib/tasks.
  items.push(...(await taskInboxItems(studioId, ctx.user.id, per, now)));
  // The summary when a supplier update round finishes, for the people it was sent to, from lib/scraping.
  items.push(...(await supplierUpdateInboxItems(studioId, ctx.user.id, per, now)));
  // Final payment notices that have gone and are still unpaid. Invoices sit beside costs, so only for those who see them.
  if (seesCosts) items.push(...(await reminderInboxItems(studioId, per, now)));

  const sorted = sortNewestFirst(items);
  return { items: sorted.slice(0, limit), unreadCount: countUnread(sorted, seenAt), seenAt: seenAt?.toISOString() ?? null };
}

/** Marks everything up to now as seen. The database clock is used so it lines up with when items were saved. */
export async function setInboxSeen(ctx: StudioContext) {
  await db
    .update(memberships)
    .set({ inboxSeenAt: sql`now()` })
    .where(and(eq(memberships.studioId, ctx.studio.id), eq(memberships.userId, ctx.user.id)));
}
