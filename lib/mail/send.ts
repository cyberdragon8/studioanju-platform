import "server-only";
import { randomBytes, randomUUID } from "node:crypto";
import { and, asc, eq, inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { emailMessages, mailAttachments, mailMessages, mailSignatures, mailThreads, projects, studioBranding, studios, users } from "@/lib/db/schema";
import { sendEmail } from "@/lib/email";
import { personalEmail } from "@/lib/email/templates";
import { formatDateTime } from "@/lib/format";
import { readPrivateFile } from "@/lib/storage";
import { parseMailbox, threadAddress } from "./address";
import { tagSubject } from "./codes";
import { textToHtml } from "./sanitize";
import { addressBook, ensureProjectCode, getMailSettings, senderIdentity } from "./settings";
import { chooseSignature, renderSignature } from "./signature";
import { safeError } from "@/lib/log/safe-error";

// Making threads and sending messages. Every function takes the studio id and checks it.

export type Thread = typeof mailThreads.$inferSelect;
export type Message = typeof mailMessages.$inferSelect;

/** An unguessable part of a reply address. Same shape as supplier request tokens, so both can be read alike. */
export function newToken() {
  return randomBytes(12).toString("hex");
}

export async function createThread(input: {
  studioId: string;
  projectId: string | null;
  subject: string;
  kind: Thread["kind"];
  createdBy?: string | null;
  status?: Thread["status"];
  needsSorting?: boolean;
  system?: boolean;
  token?: string;
  supplierRequestId?: string | null;
  presentationId?: string | null;
  invoiceId?: string | null;
  assignedTo?: string | null;
}): Promise<Thread> {
  if (input.projectId) await ensureProjectCode(input.studioId, input.projectId);
  const [thread] = await db
    .insert(mailThreads)
    .values({
      studioId: input.studioId,
      projectId: input.projectId,
      subject: input.subject.replace(/\s+/g, " ").trim().slice(0, 300) || "(No Subject)",
      kind: input.kind,
      status: input.status ?? "needs_reply",
      needsSorting: input.needsSorting ?? false,
      system: input.system ?? false,
      token: input.token ?? newToken(),
      supplierRequestId: input.supplierRequestId ?? null,
      presentationId: input.presentationId ?? null,
      invoiceId: input.invoiceId ?? null,
      assignedTo: input.assignedTo ?? null,
      createdBy: input.createdBy ?? null,
    })
    .returning();
  return thread;
}

const appOrigin = () => `https://app.${process.env.NEXT_PUBLIC_ROOT_DOMAIN ?? "studioanju.com.au"}`;
const absolute = (url: string | null | undefined) => (!url ? null : url.startsWith("/") ? `${appOrigin()}${url}` : url);

/** The signature for a message: a chosen one, none, or the sender's own (else the studio default). */
export async function signatureFor(studioId: string, choice: string | null, user: { id: string; name: string }, studioName: string) {
  if (choice === "none") return null;
  const [all, [branding]] = await Promise.all([db.select().from(mailSignatures).where(eq(mailSignatures.studioId, studioId)), db.select({ logoUrl: studioBranding.logoUrl }).from(studioBranding).where(eq(studioBranding.studioId, studioId)).limit(1)]);
  const picked = choice ? all.find((s) => s.id === choice) : undefined;
  // The studio's default always carries the sender's own name.
  const chosen = picked ? (picked.userId ? picked : { ...picked, name: user.name }) : chooseSignature(all, user);
  return renderSignature(chosen, { name: studioName, logoUrl: absolute(branding?.logoUrl) });
}

const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;

/** A message quoted under a reply, the way mail programs do. */
function quoteOf(previous: Message | undefined) {
  if (!previous) return { text: "", html: "" };
  const who = previous.fromName ? `${previous.fromName} <${previous.fromAddress}>` : previous.fromAddress;
  const lead = `On ${formatDateTime(previous.sentAt ?? previous.createdAt)}, ${who} wrote:`;
  const body = previous.bodyText.split("\n").slice(0, 80);
  const escape = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return {
    text: `${lead}\n${body.map((l) => `> ${l}`).join("\n")}`,
    html: `<p class="sa-muted" style="margin:24px 0 6px;color:#6f6a62;font-size:13px">${escape(lead)}</p><blockquote class="sa-muted sa-rule" style="margin:0;padding:0 0 0 12px;border-left:2px solid #ddd6ca;color:#5f5a52;white-space:pre-line">${escape(body.join("\n"))}</blockquote>`,
  };
}

/**
 * Sends a message that has been written and, for an AI draft, approved. The subject carries the project code,
 * replies come back to the thread's own address, the signature and the earlier message are added, and the
 * provider's id is kept for delivery updates. Throws when the provider refuses it; the message is left as it was.
 */
export async function deliverMessage(studioId: string, messageId: string, actor: { id: string } | null): Promise<Message> {
  const [message] = await db.select().from(mailMessages).where(and(eq(mailMessages.studioId, studioId), eq(mailMessages.id, messageId))).limit(1);
  if (!message || message.direction !== "out" || !["draft", "awaiting_approval", "scheduled"].includes(message.deliveryStatus ?? "")) throw new Error("This message cannot be sent");
  const [thread] = await db.select().from(mailThreads).where(and(eq(mailThreads.studioId, studioId), eq(mailThreads.id, message.threadId))).limit(1);
  const [studio] = await db.select().from(studios).where(eq(studios.id, studioId)).limit(1);
  if (!thread || !studio) throw new Error("This message cannot be sent");
  const senderId = actor?.id ?? message.sentBy;
  const [sender] = senderId ? await db.select({ id: users.id, name: users.name, email: users.email }).from(users).where(eq(users.id, senderId)).limit(1) : [];
  if (!sender) throw new Error("Nobody to send this as");

  const code = thread.projectId ? await ensureProjectCode(studioId, thread.projectId) : null;
  const settings = await getMailSettings(studioId);
  const book = addressBook(studio, settings);
  const identity = senderIdentity(settings, studio.name, sender.name);
  const [signature, earlier, files] = await Promise.all([
    signatureFor(studioId, message.signature, sender, studio.name),
    db.select().from(mailMessages).where(and(eq(mailMessages.studioId, studioId), eq(mailMessages.threadId, thread.id))).orderBy(asc(mailMessages.createdAt)),
    db.select().from(mailAttachments).where(and(eq(mailAttachments.studioId, studioId), eq(mailAttachments.messageId, message.id))),
  ]);
  const history = earlier.filter((m) => m.id !== message.id && m.direction !== "note" && (m.direction === "in" || ["sent", "delivered", "bounced", "complained"].includes(m.deliveryStatus ?? "")));
  const previous = history.at(-1);
  const quote = quoteOf(previous);
  const ids = history.map((m) => m.messageId).filter((id): id is string => Boolean(id));

  const subject = tagSubject(message.subject, code);
  const body = message.bodyText.trim();
  const text = [body, signature?.text, quote.text].filter(Boolean).join("\n\n");
  const html = personalEmail({ bodyHtml: `${textToHtml(body)}${signature?.html ?? ""}${quote.html}`, bodyText: body, subject });
  const ownId = `${randomUUID()}@${book?.domain ?? "studioanju.com.au"}`;
  const headers: Record<string, string> = { "Message-ID": `<${ownId}>` };
  if (ids.length) {
    headers["In-Reply-To"] = `<${ids.at(-1)}>`;
    headers.References = ids
      .slice(-20)
      .map((id) => `<${id}>`)
      .join(" ");
  }

  const attachments: { filename: string; content: Buffer }[] = [];
  let total = 0;
  for (const file of files) {
    if (!file.blobPath) continue;
    const content = await readPrivateFile(file.blobPath);
    total += content.byteLength;
    if (total > MAX_ATTACHMENT_BYTES) throw new Error("Attachments are too large to send together");
    attachments.push({ filename: file.filename, content });
  }

  const { id: providerId } = await sendEmail({
    // One person writing to another about a project: a service message, with the studio named underneath.
    kind: "project_mail",
    studioId,
    // The message is already on the project's mail, so no second copy is kept there.
    project: thread.projectId ? { studioId, projectId: thread.projectId, timeline: false } : undefined,
    related: { type: "thread", id: thread.id },
    triggeredBy: sender.id,
    to: message.toAddresses,
    cc: message.ccAddresses,
    bcc: message.bccAddresses,
    subject,
    text,
    html,
    replyTo: book ? threadAddress(book, code, thread.token) : sender.email,
    from: identity.from,
    fromName: identity.fromName,
    headers,
    attachments,
  });

  const now = new Date();
  const [sent] = await db
    .update(mailMessages)
    .set({
      deliveryStatus: "sent",
      providerId,
      messageId: ownId,
      inReplyTo: ids.at(-1) ?? null,
      referenceIds: ids.slice(-20).join(" ") || null,
      subject,
      bodyText: [body, signature?.text].filter(Boolean).join("\n\n"),
      bodyHtml: `${textToHtml(body)}${signature?.html ?? ""}`,
      fromAddress: parseMailbox(identity.from ?? process.env.EMAIL_FROM ?? "")?.email ?? sender.email,
      fromName: identity.fromName,
      sentBy: sender.id,
      sentAt: now,
      scheduledFor: null,
      signature: null,
      updatedAt: now,
    })
    .where(and(eq(mailMessages.studioId, studioId), eq(mailMessages.id, message.id)))
    .returning();
  await db
    .update(mailThreads)
    .set({ status: "waiting", lastMessageAt: now, updatedAt: now, snoozedUntil: null })
    .where(eq(mailThreads.id, thread.id));
  // Ordering pages read supplier emails from their own table. Keep it up to date.
  if (thread.supplierRequestId) {
    await db.insert(emailMessages).values({ studioId, requestId: thread.supplierRequestId, direction: "out", fromAddress: sender.email, toAddress: message.toAddresses.join(", ").slice(0, 300), subject, bodyText: body }).catch((error: Error) => console.error("Copying a supplier email to the request failed", safeError(error)));
  }
  return sent;
}

/** A project's code and name for display, by id. */
export async function projectLabel(studioId: string, projectId: string) {
  const [row] = await db.select({ name: projects.name, code: projects.code }).from(projects).where(and(eq(projects.studioId, studioId), eq(projects.id, projectId))).limit(1);
  return row ?? null;
}

/** Deletes drafts AI wrote earlier in a thread that nobody touched, so only the newest one waits for approval. */
export async function clearStaleAiDrafts(studioId: string, threadId: string) {
  const stale = await db
    .select({ id: mailMessages.id })
    .from(mailMessages)
    .where(and(eq(mailMessages.studioId, studioId), eq(mailMessages.threadId, threadId), eq(mailMessages.aiDrafted, true), eq(mailMessages.deliveryStatus, "awaiting_approval")));
  if (stale.length) await db.delete(mailMessages).where(and(eq(mailMessages.studioId, studioId), inArray(mailMessages.id, stale.map((s) => s.id))));
}
