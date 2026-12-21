import "server-only";
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { emailMessages, mailAttachments, mailMessages, mailThreads } from "@/lib/db/schema";
import { sendEmail } from "@/lib/email";
import { supplierOrderEmail } from "@/lib/email/templates";
import { replyAddress } from "@/lib/orders/compose";
import { tagSubject } from "./codes";
import { createThread } from "./send";
import { ensureProjectCode, getMailSettings, senderIdentity } from "./settings";
import { safeError } from "@/lib/log/safe-error";

// Supplier requests (stock checks and purchase orders) are sent from the ordering pages. Each one gets a mail
// thread linked to the request, sharing the request's reply token, so the supplier's replies land in both places.
// The request's own email_messages rows are still written, and the ordering pages still read them.

export async function supplierRequestThread(input: { studioId: string; projectId: string; requestId: string; token: string; subject: string; createdBy: string }) {
  const [existing] = await db.select().from(mailThreads).where(and(eq(mailThreads.studioId, input.studioId), eq(mailThreads.supplierRequestId, input.requestId))).limit(1);
  return existing ?? (await createThread({ studioId: input.studioId, projectId: input.projectId, subject: input.subject, kind: "supplier", status: "waiting", token: input.token, supplierRequestId: input.requestId, createdBy: input.createdBy, assignedTo: input.createdBy }));
}

/**
 * Sends an email about a supplier request (the stock check or purchase order itself, or a claim about it) the way
 * all project mail is sent: from the studio's sending identity, with the project code in the subject so a reply
 * finds its way back even without the reply address, and with replies coming to the request's own address.
 * Once it has gone it is kept in both places: with the request's own messages, which the ordering pages read,
 * and on the request's mail thread on the project. Throws only when the provider refuses it, with nothing kept.
 */
export async function sendSupplierRequestEmail(input: {
  studio: { id: string; name: string };
  user: { id: string; name: string; email: string };
  request: { id: string; projectId: string; replyToken: string };
  to: string;
  subject: string;
  body: string;
  /** blobPath: where the file is kept, so it can be downloaded from the thread. Left out for a file made on the fly. */
  attachments: { filename: string; content: Buffer; contentType: string; blobPath?: string | null }[];
}): Promise<{ subject: string; repliesTracked: boolean }> {
  const { studio, user, request } = input;
  const [settings, code] = await Promise.all([getMailSettings(studio.id), ensureProjectCode(studio.id, request.projectId)]);
  const inboundDomain = settings.replyDomain ?? process.env.INBOUND_EMAIL_DOMAIN;
  const identity = senderIdentity(settings, studio.name, user.name);
  const subject = tagSubject(input.subject, code);
  const messageId = `${randomUUID()}@${inboundDomain ?? "studioanju.com.au"}`;
  const { id: providerId } = await sendEmail({
    kind: "supplier_order",
    studioId: studio.id,
    project: { studioId: studio.id, projectId: request.projectId, timeline: false },
    related: { type: "supplier_request", id: request.id },
    triggeredBy: user.id,
    to: input.to,
    subject,
    text: input.body,
    html: supplierOrderEmail({ subject, body: input.body }).html,
    replyTo: replyAddress(request.replyToken, inboundDomain, user.email),
    from: identity.from,
    fromName: identity.fromName,
    headers: { "Message-ID": `<${messageId}>` },
    attachments: input.attachments.map((a) => ({ filename: a.filename, content: a.content })),
  });
  // The email has gone, so a problem keeping a copy is noted and never reported as a failure to send.
  await db
    .insert(emailMessages)
    .values({ studioId: studio.id, requestId: request.id, direction: "out", fromAddress: user.email, toAddress: input.to, subject: input.subject, bodyText: input.body })
    .catch((error: Error) => console.error("Keeping a supplier email with its request failed", safeError(error)));
  await recordSupplierRequestEmail({
    studioId: studio.id,
    projectId: request.projectId,
    requestId: request.id,
    token: request.replyToken,
    userId: user.id,
    from: { email: user.email, name: identity.fromName },
    to: input.to,
    subject,
    body: input.body,
    providerId,
    messageId,
    attachments: input.attachments.map((a) => ({ filename: a.filename, contentType: a.contentType, sizeBytes: a.content.byteLength, blobPath: a.blobPath ?? null })),
  });
  return { subject, repliesTracked: Boolean(inboundDomain) };
}

/** Records a sent supplier request on its mail thread. Never throws: the email has already gone. */
export async function recordSupplierRequestEmail(input: {
  studioId: string;
  projectId: string;
  requestId: string;
  token: string;
  userId: string;
  from: { email: string; name: string };
  to: string;
  subject: string;
  body: string;
  providerId: string | null;
  messageId: string;
  attachments: { filename: string; contentType: string; sizeBytes: number; blobPath?: string | null }[];
}) {
  try {
    const thread = await supplierRequestThread({ studioId: input.studioId, projectId: input.projectId, requestId: input.requestId, token: input.token, subject: input.subject, createdBy: input.userId });
    const now = new Date();
    const [message] = await db
      .insert(mailMessages)
      .values({
        studioId: input.studioId,
        threadId: thread.id,
        direction: "out",
        fromAddress: input.from.email,
        fromName: input.from.name,
        toAddresses: [input.to],
        subject: input.subject,
        bodyText: input.body,
        messageId: input.messageId,
        providerId: input.providerId,
        deliveryStatus: "sent",
        sentBy: input.userId,
        sentAt: now,
      })
      .onConflictDoNothing()
      .returning({ id: mailMessages.id });
    if (message && input.attachments.length) {
      // A purchase order PDF is made fresh each time, so only its name is kept. It downloads from the order.
      // A stored file, such as a claim photo, keeps its place in the file store and downloads from the thread.
      await db.insert(mailAttachments).values(input.attachments.map((a) => ({ studioId: input.studioId, messageId: message.id, filename: a.filename, contentType: a.contentType, sizeBytes: a.sizeBytes, blobPath: a.blobPath ?? null })));
    }
    await db.update(mailThreads).set({ status: "waiting", lastMessageAt: now, updatedAt: now }).where(eq(mailThreads.id, thread.id));
  } catch (error) {
    console.error("Recording a supplier email on its thread failed", safeError(error));
  }
}

/** A reply typed in by hand on the ordering page, added to the thread too. */
export async function recordPastedSupplierReply(input: { studioId: string; projectId: string; requestId: string; token: string; userId: string; supplierName: string; subject: string; text: string }) {
  try {
    const thread = await supplierRequestThread({ studioId: input.studioId, projectId: input.projectId, requestId: input.requestId, token: input.token, subject: input.subject, createdBy: input.userId });
    const now = new Date();
    await db.insert(mailMessages).values({ studioId: input.studioId, threadId: thread.id, direction: "in", source: "pasted", fromAddress: "", fromName: input.supplierName, subject: input.subject, bodyText: input.text, sentAt: now, sentBy: input.userId });
    await db.update(mailThreads).set({ lastMessageAt: now, updatedAt: now }).where(eq(mailThreads.id, thread.id));
  } catch (error) {
    console.error("Recording a pasted supplier reply failed", safeError(error));
  }
}
