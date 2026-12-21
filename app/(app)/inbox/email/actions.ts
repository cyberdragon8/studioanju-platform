"use server";

import { reindexSoon } from "@/lib/knowledge/sync";
import { put } from "@vercel/blob";
import { and, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { z } from "zod";
import { requirePermission, type StudioContext } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { audit } from "@/lib/db/audit";
import { documents, mailAttachments, mailMessages, mailReads, mailTemplates, mailThreads, projects, supplierRequestLines, supplierRequests, type MailAction } from "@/lib/db/schema";
import { invalidAddresses, parseMailboxList } from "@/lib/mail/address";
import { addAttachmentsToProject, mailFilePrefix, MAX_OUTBOUND_FILE_BYTES, allowedAttachment } from "@/lib/mail/attachments";
import { writeAiDraft } from "@/lib/mail/assist";
import { clearAddressFlag } from "@/lib/mail/delivery";
import { fillFields, unfilledFields } from "@/lib/mail/merge";
import { kindForAddress, listProjectChoices, mergeValuesFor } from "@/lib/mail/queries";
import { createThread, deliverMessage } from "@/lib/mail/send";
import { ensureProjectCode } from "@/lib/mail/settings";
import { applyDeliveryDate } from "@/lib/planning/server";
import { deliveryUpdateFrom } from "@/lib/planning/rules";
import { appOrigin } from "@/lib/presentations/notify";
import { scheduleResponse } from "@/lib/schedules/document";
import { formatDate } from "@/lib/format";
import { brisbaneDate } from "@/lib/weekly/week";
import { allowRequest } from "@/lib/security/rate-limit";
import { composeSchema, noteSchema } from "@/lib/validation/mail";
import { safeError } from "@/lib/log/safe-error";

// Project mail. Only studio admins and designers can use any of this. Every query is limited to the studio,
// and a project is always checked to belong to it.

const uuid = z.uuid();
const fail = (formError: string) => ({ ok: false as const, formError });
// The first message for the form as a whole, and each field's own messages for forms that show them beside the field.
const invalid = (error: z.ZodError) => ({ ok: false as const, formError: error.issues[0]?.message ?? "Check the form and try again.", fieldErrors: z.flattenError(error).fieldErrors as Record<string, string[] | undefined> });
const missing = fail("That email or conversation no longer exists.");

async function context() {
  return requirePermission("projects.manage");
}

async function ownThread(ctx: StudioContext, threadId: string) {
  if (!uuid.safeParse(threadId).success) return null;
  const [thread] = await db.select().from(mailThreads).where(and(eq(mailThreads.studioId, ctx.studio.id), eq(mailThreads.id, threadId))).limit(1);
  return thread ?? null;
}

async function ownProject(ctx: StudioContext, projectId: string | null | undefined) {
  if (!projectId || !uuid.safeParse(projectId).success) return null;
  const [project] = await db.select({ id: projects.id, name: projects.name }).from(projects).where(and(eq(projects.studioId, ctx.studio.id), eq(projects.id, projectId))).limit(1);
  return project ?? null;
}

async function sendingAllowed(ctx: StudioContext) {
  // Generous for a busy designer, but stops a runaway script or a stolen session sending hundreds of emails.
  return (await allowRequest(`mail-send:${ctx.user.id}`, 80, 3600)) && (await allowRequest(`mail-send-studio:${ctx.studio.id}`, 400, 3600));
}

/** Sends, saves or schedules an email, new or a reply, including approving an AI draft. */
export async function composeMail(input: unknown) {
  const parsed = composeSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const ctx = await context();
  const d = parsed.data;

  const to = parseMailboxList(d.to);
  const cc = parseMailboxList(d.cc);
  const bcc = parseMailboxList(d.bcc);
  const bad = [d.to, d.cc, d.bcc].flatMap(invalidAddresses);
  if (bad.length) return fail(`${bad[0].slice(0, 80)} is not a valid email address.`);
  if (!to.length) return fail("Add at least one address in To.");
  if (to.length + cc.length + bcc.length > 50) return fail("Send to at most 50 people at once.");
  if (d.mode !== "draft") {
    const left = unfilledFields(d.subject, d.body);
    if (left.length) return fail(`Fill in or remove ${left.map((f) => `{${f}}`).join(", ")} before sending.`);
  }
  let when: Date | null = null;
  if (d.mode === "schedule") {
    when = d.scheduledFor ? new Date(d.scheduledFor) : null;
    if (!when || Number.isNaN(when.getTime())) return fail("Choose when to send it.");
    if (when.getTime() < Date.now() + 60_000) return fail("Choose a time at least a minute from now.");
    if (when.getTime() > Date.now() + 90 * 86_400_000) return fail("Schedule it within the next 90 days.");
  }
  if (d.mode !== "draft" && !(await sendingAllowed(ctx))) return fail("You have sent a lot of email in the last hour. Wait a little, then try again.");

  // The conversation it belongs to: the one being replied to, or a new one.
  let thread = d.threadId ? await ownThread(ctx, d.threadId) : null;
  if (d.threadId && !thread) return missing;
  if (!thread) {
    const project = d.projectId ? await ownProject(ctx, d.projectId) : null;
    if (d.projectId && !project) return fail("That project no longer exists.");
    const kind = d.kind ?? (await kindForAddress(ctx.studio.id, to[0].email));
    // A draft is still waiting on the studio. Once sent or scheduled, it is waiting on them.
    thread = await createThread({ studioId: ctx.studio.id, projectId: project?.id ?? null, subject: d.subject, kind, createdBy: ctx.user.id, status: d.mode === "draft" ? "needs_reply" : "waiting", assignedTo: ctx.user.id });
  }

  const values = {
    toAddresses: to.map((b) => b.email),
    ccAddresses: cc.map((b) => b.email),
    bccAddresses: bcc.map((b) => b.email),
    subject: d.subject,
    bodyText: d.body,
    signature: d.signature,
    deliveryStatus: (d.mode === "schedule" ? "scheduled" : "draft") as "scheduled" | "draft",
    scheduledFor: when,
    sentBy: ctx.user.id,
    updatedAt: new Date(),
  };
  let messageId: string;
  let wasAiDraft = false;
  if (d.draftId) {
    const [draft] = await db
      .select()
      .from(mailMessages)
      .where(and(eq(mailMessages.studioId, ctx.studio.id), eq(mailMessages.threadId, thread.id), eq(mailMessages.id, d.draftId), inArray(mailMessages.deliveryStatus, ["draft", "awaiting_approval", "scheduled"])))
      .limit(1);
    if (!draft) return fail("That draft has already been sent or deleted.");
    wasAiDraft = draft.aiDrafted;
    // An AI draft stays waiting for approval when it is only saved.
    await db
      .update(mailMessages)
      .set({ ...values, deliveryStatus: d.mode === "draft" && draft.deliveryStatus === "awaiting_approval" ? "awaiting_approval" : values.deliveryStatus, ...(wasAiDraft && d.mode !== "draft" ? { approvedBy: ctx.user.id, approvedAt: new Date() } : {}) })
      .where(eq(mailMessages.id, draft.id));
    messageId = draft.id;
  } else {
    const [created] = await db.insert(mailMessages).values({ studioId: ctx.studio.id, threadId: thread.id, direction: "out", fromAddress: ctx.user.email, fromName: ctx.user.name, ...values }).returning({ id: mailMessages.id });
    messageId = created.id;
  }

  // Files: uploaded ones (checked to be this studio's), project documents, and the client schedule.
  const prefix = `studios/${ctx.studio.id}/`;
  for (const file of d.uploads) {
    if (!file.pathname.startsWith(prefix) || file.pathname.includes("..") || !allowedAttachment(file.contentType, file.sizeBytes, MAX_OUTBOUND_FILE_BYTES)) return fail(`${file.filename} cannot be attached. Use a PDF, picture, Word or Excel file under 10 MB.`);
  }
  if (d.uploads.length) await db.insert(mailAttachments).values(d.uploads.map((f) => ({ studioId: ctx.studio.id, messageId, blobPath: f.pathname, filename: f.filename, contentType: f.contentType, sizeBytes: f.sizeBytes })));
  if (d.documentIds.length && thread.projectId) {
    const docs = await db.select().from(documents).where(and(eq(documents.studioId, ctx.studio.id), eq(documents.projectId, thread.projectId), inArray(documents.id, d.documentIds)));
    const usable = docs.filter((doc) => doc.blobPathname);
    if (usable.length) await db.insert(mailAttachments).values(usable.map((doc) => ({ studioId: ctx.studio.id, messageId, blobPath: doc.blobPathname, filename: doc.filename.replace(/^From Email: /, ""), contentType: doc.contentType ?? "application/octet-stream", sizeBytes: doc.sizeBytes ?? 0, documentId: doc.id })));
  }
  if (d.attachSchedule && thread.projectId) {
    const [project] = await db.select({ project: projects }).from(projects).where(and(eq(projects.studioId, ctx.studio.id), eq(projects.id, thread.projectId))).limit(1);
    if (project) {
      const response = await scheduleResponse({ requestUrl: `${await appOrigin()}/api/projects/${thread.projectId}/schedule-pdf`, studio: ctx.studio, project: project.project, clientName: null, copy: "client" });
      const bytes = Buffer.from(await response.arrayBuffer());
      const filename = response.headers.get("content-disposition")?.match(/filename="([^"]+)"/)?.[1] ?? "Schedule.pdf";
      const stored = await put(`${mailFilePrefix(ctx.studio.id, thread.projectId)}${messageId}/${filename}`, bytes, { access: "private", contentType: "application/pdf", addRandomSuffix: true });
      await db.insert(mailAttachments).values({ studioId: ctx.studio.id, messageId, blobPath: stored.pathname, filename, contentType: "application/pdf", sizeBytes: bytes.byteLength });
    }
  }

  if (d.mode === "send") {
    try {
      await deliverMessage(ctx.studio.id, messageId, ctx.user);
    } catch (error) {
      console.error("Sending project mail failed", safeError(error));
      return { ok: false as const, formError: "The email could not be sent. It has been kept as a draft. Try again, or check Settings, Email.", threadId: thread.id };
    }
    await audit({ studioId: ctx.studio.id, userId: ctx.user.id, action: wasAiDraft ? "mail.ai_draft_approved" : "mail.sent", targetType: "mail_thread", targetId: thread.id, meta: { to: values.toAddresses.length + values.ccAddresses.length + values.bccAddresses.length } });
  }
  await db.update(mailThreads).set({ updatedAt: new Date() }).where(eq(mailThreads.id, thread.id));
  reindexSoon({ type: "mail", id: thread.id });
  return { ok: true as const, threadId: thread.id, mode: d.mode };
}

/** Deletes a draft, an AI draft nobody wants, or a scheduled email before it goes. */
export async function discardMessage(messageId: string) {
  const ctx = await context();
  if (!uuid.safeParse(messageId).success) return missing;
  const deleted = await db
    .delete(mailMessages)
    .where(and(eq(mailMessages.studioId, ctx.studio.id), eq(mailMessages.id, messageId), inArray(mailMessages.deliveryStatus, ["draft", "awaiting_approval", "scheduled"])))
    .returning({ threadId: mailMessages.threadId });
  return deleted.length ? { ok: true as const } : fail("That draft has already been sent or deleted.");
}

export async function addNote(threadId: string, input: unknown) {
  reindexSoon({ type: "mail", id: threadId });
  const parsed = noteSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const ctx = await context();
  const thread = await ownThread(ctx, threadId);
  if (!thread) return missing;
  await db.insert(mailMessages).values({ studioId: ctx.studio.id, threadId: thread.id, direction: "note", fromAddress: ctx.user.email, fromName: ctx.user.name, subject: thread.subject, bodyText: parsed.data.text, sentBy: ctx.user.id, sentAt: new Date() });
  await db.update(mailThreads).set({ updatedAt: new Date() }).where(eq(mailThreads.id, thread.id));
  return { ok: true as const };
}

export async function assignThread(threadId: string, userId: string | null) {
  const ctx = await context();
  const thread = await ownThread(ctx, threadId);
  if (!thread) return missing;
  if (userId) {
    const team = await db.execute<{ id: string }>(sql`select user_id as id from memberships where studio_id = ${ctx.studio.id} and user_id = ${userId} and role in ('studio_admin', 'designer') limit 1`);
    if (!team.rows.length) return fail("That person is not in the studio team.");
  }
  await db.update(mailThreads).set({ assignedTo: userId, updatedAt: new Date() }).where(eq(mailThreads.id, thread.id));
  return { ok: true as const };
}

/** Files a conversation on a project, or moves it to another. Unsorted mail is filed this way. */
export async function setThreadProject(threadId: string, projectId: string | null) {
  reindexSoon({ type: "mail", id: threadId });
  const ctx = await context();
  const thread = await ownThread(ctx, threadId);
  if (!thread) return missing;
  const project = projectId ? await ownProject(ctx, projectId) : null;
  if (projectId && !project) return fail("That project no longer exists.");
  if (project) await ensureProjectCode(ctx.studio.id, project.id);
  await db
    .update(mailThreads)
    .set({ projectId: project?.id ?? null, needsSorting: false, suggestedProjectId: null, suggestionReason: null, updatedAt: new Date() })
    .where(eq(mailThreads.id, thread.id));
  if (project) {
    const messages = await db.select({ id: mailMessages.id }).from(mailMessages).where(and(eq(mailMessages.studioId, ctx.studio.id), eq(mailMessages.threadId, thread.id)));
    await addAttachmentsToProject(ctx.studio.id, project.id, messages.map((m) => m.id));
  }
  await audit({ studioId: ctx.studio.id, userId: ctx.user.id, action: thread.needsSorting ? "mail.filed" : "mail.project_changed", targetType: "mail_thread", targetId: thread.id, meta: { projectId: project?.id ?? null } });
  return { ok: true as const };
}

export async function setThreadStatus(threadId: string, status: "needs_reply" | "waiting" | "closed") {
  reindexSoon({ type: "mail", id: threadId });
  const ctx = await context();
  const thread = await ownThread(ctx, threadId);
  if (!thread || !["needs_reply", "waiting", "closed"].includes(status)) return missing;
  await db.update(mailThreads).set({ status, followUpAt: status === "closed" ? null : thread.followUpAt, updatedAt: new Date() }).where(eq(mailThreads.id, thread.id));
  return { ok: true as const };
}

/** Comes back to Needs Reply after this many days if nothing arrives. */
export async function followUp(threadId: string, days: number | null) {
  const ctx = await context();
  const thread = await ownThread(ctx, threadId);
  if (!thread || (days !== null && (!Number.isInteger(days) || days < 1 || days > 60))) return missing;
  await db
    .update(mailThreads)
    .set({ followUpAt: days ? new Date(Date.now() + days * 86_400_000) : null, status: days && thread.status === "needs_reply" ? "waiting" : thread.status, updatedAt: new Date() })
    .where(eq(mailThreads.id, thread.id));
  return { ok: true as const };
}

/** Hides a conversation from Needs Reply and Waiting until a later day. New mail brings it straight back. */
export async function snoozeThread(threadId: string, days: number | null) {
  const ctx = await context();
  const thread = await ownThread(ctx, threadId);
  if (!thread || (days !== null && (!Number.isInteger(days) || days < 1 || days > 60))) return missing;
  await db
    .update(mailThreads)
    .set({ snoozedUntil: days ? new Date(Date.now() + days * 86_400_000) : null, updatedAt: new Date() })
    .where(eq(mailThreads.id, thread.id));
  return { ok: true as const };
}

export async function markThreadRead(threadId: string) {
  const ctx = await context();
  const thread = await ownThread(ctx, threadId);
  if (!thread) return missing;
  await db
    .insert(mailReads)
    .values({ studioId: ctx.studio.id, threadId: thread.id, userId: ctx.user.id, readAt: new Date() })
    .onConflictDoUpdate({ target: [mailReads.threadId, mailReads.userId], set: { readAt: new Date() } });
  return { ok: true as const };
}

/** Asks AI for a reply to the latest email. It waits in Drafts to Approve. */
export async function draftWithAi(threadId: string) {
  const ctx = await context();
  const thread = await ownThread(ctx, threadId);
  if (!thread) return missing;
  if (!(await allowRequest(`mail-ai:${ctx.user.id}`, 40, 3600))) return fail("That is a lot of drafts in an hour. Wait a little, then try again.");
  const id = await writeAiDraft(ctx.studio.id, thread.id).catch((error: Error) => {
    console.error("AI draft failed", safeError(error));
    return null;
  });
  return id ? { ok: true as const } : fail("There is no email from them to reply to yet, or AI is busy. Try again shortly.");
}

/** Carries out one of the suggested next steps on a received email, such as marking an order line as on back order. */
export async function runSuggestedAction(messageId: string, index: number) {
  const ctx = await context();
  if (!uuid.safeParse(messageId).success || !Number.isInteger(index)) return missing;
  const [message] = await db.select().from(mailMessages).where(and(eq(mailMessages.studioId, ctx.studio.id), eq(mailMessages.id, messageId))).limit(1);
  const thread = message ? await ownThread(ctx, message.threadId) : null;
  const action: MailAction | undefined = message?.actions?.[index];
  if (!message || !thread || !action) return missing;
  const done = () => db.update(mailMessages).set({ actions: (message.actions ?? []).filter((_, i) => i !== index) }).where(eq(mailMessages.id, message.id));

  if (action.kind === "mark_backordered" || action.kind === "delivery_date") {
    if (!thread.supplierRequestId) return fail("This conversation is not about an order.");
    const where = and(eq(supplierRequestLines.studioId, ctx.studio.id), eq(supplierRequestLines.requestId, thread.supplierRequestId), action.lineId ? eq(supplierRequestLines.id, action.lineId) : undefined);
    const lines = await db.select().from(supplierRequestLines).where(where);
    if (!lines.length) return fail("That order line no longer exists.");
    for (const line of lines) {
      const note = action.note ? (line.note && !line.note.includes(action.note) ? `${line.note}. ${action.note}` : action.note).slice(0, 300) : line.note;
      await db
        .update(supplierRequestLines)
        .set(action.kind === "mark_backordered" ? { status: "backordered", note } : { note })
        .where(eq(supplierRequestLines.id, line.id));
    }
    await db.update(supplierRequests).set({ updatedAt: new Date() }).where(and(eq(supplierRequests.studioId, ctx.studio.id), eq(supplierRequests.id, thread.supplierRequestId)));
    // When the email gives a date or a lead time, the order's expected delivery moves to it and is checked against installation.
    const today = brisbaneDate(new Date());
    const update = deliveryUpdateFrom(message.bodyText ?? "", brisbaneDate(message.createdAt));
    const moved = update ? await applyDeliveryDate({ studioId: ctx.studio.id, user: { id: ctx.user.id, name: ctx.user.name }, requestId: thread.supplierRequestId, lineIds: action.lineId ? [action.lineId] : null, date: update.date, reason: `From the supplier's email (${update.words})`, today }).catch(() => null) : null;
    await done();
    const risk = moved?.risks[0] ? ` At risk: ${moved.risks[0].text}.` : "";
    return { ok: true as const, message: `${action.kind === "mark_backordered" ? "Marked as on back order" : "Delivery date added to the order"}${moved?.lines ? `, expected ${formatDate(update!.date)}` : ""}.${risk}` };
  }
  if (action.kind === "follow_up") {
    await db.update(mailThreads).set({ followUpAt: new Date(Date.now() + (action.days ?? 3) * 86_400_000), updatedAt: new Date() }).where(eq(mailThreads.id, thread.id));
    await done();
    return { ok: true as const, message: `It will come back to Needs Reply in ${action.days ?? 3} days if nothing arrives` };
  }
  if (action.kind === "close") {
    await db.update(mailThreads).set({ status: "closed", updatedAt: new Date() }).where(eq(mailThreads.id, thread.id));
    await done();
    return { ok: true as const, message: "Marked closed" };
  }
  return fail("Open the link instead.");
}

/** A template with its merge fields filled from the project and the first recipient. */
export async function applyTemplate(templateId: string, projectId: string | null, to: string) {
  const ctx = await context();
  if (!uuid.safeParse(templateId).success) return missing;
  const [template] = await db.select().from(mailTemplates).where(and(eq(mailTemplates.studioId, ctx.studio.id), eq(mailTemplates.id, templateId))).limit(1);
  if (!template) return fail("That template no longer exists.");
  const project = projectId ? await ownProject(ctx, projectId) : null;
  if (project) await ensureProjectCode(ctx.studio.id, project.id);
  const values = await mergeValuesFor({ studioId: ctx.studio.id, studioName: ctx.studio.name, projectId: project?.id ?? null, user: ctx.user, recipientEmail: parseMailboxList(to)[0]?.email ?? null, origin: await appOrigin() });
  const subject = fillFields(template.subject, values);
  const body = fillFields(template.body, values);
  return { ok: true as const, subject: subject.text, body: body.text, left: [...new Set([...subject.unknown, ...subject.missing, ...body.unknown, ...body.missing])] };
}

/** Fills any merge fields typed into a message by hand. */
export async function fillMergeFields(projectId: string | null, to: string, subject: string, body: string) {
  const ctx = await context();
  const project = projectId ? await ownProject(ctx, projectId) : null;
  const values = await mergeValuesFor({ studioId: ctx.studio.id, studioName: ctx.studio.name, projectId: project?.id ?? null, user: ctx.user, recipientEmail: parseMailboxList(to)[0]?.email ?? null, origin: await appOrigin() });
  const s = fillFields(subject.slice(0, 250), values);
  const b = fillFields(body.slice(0, 30000), values);
  return { ok: true as const, subject: s.text, body: b.text, left: [...new Set([...s.unknown, ...s.missing, ...b.unknown, ...b.missing])] };
}

/** Suggestions for the mail search box: conversations, then projects. */
export async function searchMailSuggestions(query: string) {
  const ctx = await context();
  const q = query.trim().slice(0, 80);
  if (q.length < 2) return [];
  const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const [threads, projectRows] = await Promise.all([
    db
      .select({ id: mailThreads.id, subject: mailThreads.subject, projectName: projects.name, projectCode: projects.code })
      .from(mailThreads)
      .leftJoin(projects, eq(mailThreads.projectId, projects.id))
      .where(and(eq(mailThreads.studioId, ctx.studio.id), sql`(${mailThreads.subject} ilike ${like} or exists (select 1 from ${mailMessages} m where m.thread_id = ${mailThreads.id} and (m.from_address ilike ${like} or m.from_name ilike ${like})))`))
      .orderBy(sql`${mailThreads.lastMessageAt} desc`)
      .limit(6),
    listProjectChoices(ctx.studio.id),
  ]);
  const lower = q.toLowerCase();
  const matchedProjects = projectRows.filter((p) => p.name.toLowerCase().includes(lower) || p.code?.toLowerCase().includes(lower)).slice(0, 4);
  return [
    ...threads.map((t) => ({ id: `thread:${t.id}`, label: t.subject, group: "Conversations", detail: [t.projectCode, t.projectName].filter(Boolean).join(", ") || "Not filed yet" })),
    ...matchedProjects.map((p) => ({ id: `project:${p.id}`, label: p.name, group: "Projects", detail: p.code ?? "No code yet" })),
  ];
}

/** Clears a bounce flag once an address has been fixed or confirmed. */
export async function clearBounce(email: string) {
  const ctx = await context();
  if (!email.includes("@") || email.length > 254) return missing;
  await clearAddressFlag(ctx.studio.id, email);
  return { ok: true as const };
}

/** What can be attached or linked when writing about a project: its documents, the latest presentation and invoice. */
export async function composeExtras(projectId: string) {
  const ctx = await context();
  const project = await ownProject(ctx, projectId);
  if (!project) return fail("That project no longer exists.");
  const code = await ensureProjectCode(ctx.studio.id, project.id);
  const [docs, values] = await Promise.all([
    db
      .select({ id: documents.id, filename: documents.filename, sizeBytes: documents.sizeBytes })
      .from(documents)
      .where(and(eq(documents.studioId, ctx.studio.id), eq(documents.projectId, project.id), isNotNull(documents.blobPathname)))
      .orderBy(desc(documents.createdAt))
      .limit(60),
    mergeValuesFor({ studioId: ctx.studio.id, studioName: ctx.studio.name, projectId: project.id, user: ctx.user, origin: await appOrigin() }),
  ]);
  return {
    ok: true as const,
    code,
    documents: docs,
    presentation: values["presentation.link"] ? { title: values["presentation.title"] ?? "Presentation", link: values["presentation.link"] } : null,
    invoice: values["invoice.number"] && values["invoice.link"] ? { number: values["invoice.number"], amount: values["invoice.amount"] ?? "", link: values["invoice.link"] } : null,
  };
}
