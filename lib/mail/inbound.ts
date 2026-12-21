import "server-only";
import { reindexLater } from "@/lib/knowledge/sync";
import { and, asc, desc, eq, gte, inArray, isNotNull, sql } from "drizzle-orm";
import { Resend } from "resend";
import { db } from "@/lib/db";
import { emailMessages, mailMessages, mailThreads, memberships, projects, studioMailSettings, studios, supplierRequests, users } from "@/lib/db/schema";
import { stripQuotedReply } from "@/lib/orders/compose";
import { parseMailbox, parseMailboxList, parseMessageIds } from "./address";
import { senderAuthenticated, UNVERIFIED_SENDER_NOTE } from "./authentication";
import { allowedAttachment, MAX_INBOUND_FILE_BYTES, MAX_INBOUND_FILES, storeInboundAttachment } from "./attachments";
import { baseSubject } from "./codes";
import { isForwardSubject, parseForwarded, parseLooseDate } from "./forwarded";
import { kindForAddress, projectsForSender } from "./queries";
import { routeInbound, type RouteLookups } from "./routing";
import { htmlToText, sanitizeEmailHtml } from "./sanitize";
import { sharedInboundDomain } from "./settings";
import { createThread, type Thread } from "./send";
import { safeError } from "@/lib/log/safe-error";

// Receives one email from the mail provider's webhook, files it on the right thread, and says what to do next.
// The body is never logged.

type Raw = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : null);
const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : typeof v === "string" ? [v] : []);
const header = (headers: Record<string, string> | null, name: string) => {
  if (!headers) return null;
  const key = Object.keys(headers).find((k) => k.toLowerCase() === name);
  return key ? String(headers[key]) : null;
};

type Content = { text: string | null; html: string | null; headers: Record<string, string> | null; attachments: { filename: string; contentType: string; content?: Buffer; url?: string; size?: number }[] };

/** The body, headers and files. The webhook carries only the envelope, so the rest is fetched from the provider. */
async function loadContent(data: Raw, emailId: string | null): Promise<Content> {
  const inline: Content = {
    text: str(data.text),
    html: str(data.html),
    headers: data.headers && typeof data.headers === "object" && !Array.isArray(data.headers) ? (data.headers as Record<string, string>) : null,
    attachments: (Array.isArray(data.attachments) ? data.attachments : [])
      .filter((a): a is Raw => Boolean(a) && typeof a === "object")
      .filter((a) => typeof a.content === "string")
      .map((a) => ({ filename: str(a.filename) ?? "attachment", contentType: str(a.content_type) ?? "application/octet-stream", content: Buffer.from(String(a.content), "base64") })),
  };
  const key = process.env.RESEND_API_KEY;
  if (inline.text || inline.html || !key || !emailId) return inline;
  const resend = new Resend(key);
  const { data: email, error } = await resend.emails.receiving.get(emailId);
  if (error || !email) {
    console.error("Fetching a received email failed", safeError(error));
    return inline;
  }
  const files = (email.attachments ?? []).length ? await resend.emails.receiving.attachments.list({ emailId }).catch(() => null) : null;
  return {
    text: email.text,
    html: email.html,
    headers: email.headers,
    attachments: (files?.data?.data ?? []).map((f) => ({ filename: f.filename ?? "attachment", contentType: f.content_type, url: f.download_url, size: f.size })),
  };
}

async function download(url: string, max: number): Promise<Buffer | null> {
  if (!/^https:\/\//.test(url)) return null;
  const response = await fetch(url, { signal: AbortSignal.timeout(20_000) }).catch(() => null);
  if (!response?.ok || !response.body) return null;
  const declared = Number(response.headers.get("content-length") ?? 0);
  if (declared > max) return null;
  const bytes = Buffer.from(await response.arrayBuffer());
  return bytes.byteLength <= max ? bytes : null;
}

const lookups: RouteLookups = {
  async threadByToken(token) {
    const [t] = await db.select({ id: mailThreads.id, studioId: mailThreads.studioId }).from(mailThreads).where(eq(mailThreads.token, token)).limit(1);
    return t ?? null;
  },
  async supplierRequestByToken(token) {
    const [r] = await db.select({ id: supplierRequests.id, studioId: supplierRequests.studioId, status: supplierRequests.status }).from(supplierRequests).where(eq(supplierRequests.replyToken, token)).limit(1);
    // A draft was never sent, so nobody can be replying to it.
    return r && r.status !== "draft" ? { id: r.id, studioId: r.studioId } : null;
  },
  async studioByDomain(domain) {
    const [s] = await db.select({ id: studioMailSettings.studioId }).from(studioMailSettings).where(eq(studioMailSettings.replyDomain, domain)).limit(1);
    return s?.id ?? null;
  },
  async studioBySlug(slug) {
    const [s] = await db.select({ id: studios.id }).from(studios).where(eq(studios.slug, slug)).limit(1);
    return s?.id ?? null;
  },
  async threadByMessageIds(ids, studioId) {
    const [m] = await db
      .select({ id: mailThreads.id, studioId: mailThreads.studioId })
      .from(mailMessages)
      .innerJoin(mailThreads, eq(mailMessages.threadId, mailThreads.id))
      .where(and(inArray(mailMessages.messageId, ids), studioId ? eq(mailMessages.studioId, studioId) : undefined))
      .orderBy(desc(mailMessages.createdAt))
      .limit(1);
    return m ?? null;
  },
  async projectByCode(studioId, code) {
    const [p] = await db.select({ id: projects.id }).from(projects).where(and(eq(projects.studioId, studioId), eq(projects.code, code))).limit(1);
    return p?.id ?? null;
  },
  projectsForSender,
};

async function ownDomains(): Promise<string[]> {
  const rows = await db.select({ domain: studioMailSettings.replyDomain }).from(studioMailSettings).where(isNotNull(studioMailSettings.replyDomain));
  return rows.map((r) => r.domain!).filter(Boolean);
}

async function isTeamMember(studioId: string, email: string) {
  const [row] = await db
    .select({ id: users.id })
    .from(memberships)
    .innerJoin(users, eq(memberships.userId, users.id))
    .where(and(eq(memberships.studioId, studioId), inArray(memberships.role, ["studio_admin", "designer"]), sql`lower(${users.email}) = ${email.toLowerCase()}`))
    .limit(1);
  return Boolean(row);
}

/** An open thread on the project with the same subject from the last three months, else a new one. */
async function threadForProject(studioId: string, projectId: string, subject: string, kind: Thread["kind"]): Promise<Thread> {
  const base = baseSubject(subject);
  const recent = await db
    .select()
    .from(mailThreads)
    .where(and(eq(mailThreads.studioId, studioId), eq(mailThreads.projectId, projectId), eq(mailThreads.system, false), gte(mailThreads.lastMessageAt, sql`now() - interval '90 days'`)))
    .orderBy(desc(mailThreads.lastMessageAt))
    .limit(50);
  return recent.find((t) => baseSubject(t.subject).toLowerCase() === base.toLowerCase()) ?? (await createThread({ studioId, projectId, subject: base, kind }));
}

/** A thread for a supplier request sent before project mail existed, with its earlier emails copied in. */
async function threadForLegacyRequest(requestId: string): Promise<Thread | null> {
  const [request] = await db.select().from(supplierRequests).where(eq(supplierRequests.id, requestId)).limit(1);
  if (!request) return null;
  const thread = await createThread({ studioId: request.studioId, projectId: request.projectId, subject: request.subject, kind: "supplier", status: "waiting", token: request.replyToken, supplierRequestId: request.id, createdBy: request.createdBy });
  const earlier = await db.select().from(emailMessages).where(and(eq(emailMessages.studioId, request.studioId), eq(emailMessages.requestId, request.id))).orderBy(asc(emailMessages.createdAt));
  if (earlier.length) {
    await db.insert(mailMessages).values(
      earlier.map((m) => ({
        studioId: request.studioId,
        threadId: thread.id,
        direction: (m.direction === "in" ? "in" : "out") as "in" | "out",
        source: "mail",
        fromAddress: parseMailbox(m.fromAddress)?.email ?? m.fromAddress,
        fromName: parseMailbox(m.fromAddress)?.name ?? null,
        toAddresses: [m.toAddress],
        subject: m.subject,
        bodyText: m.bodyText,
        deliveryStatus: m.direction === "in" ? null : ("sent" as const),
        sentAt: m.createdAt,
        createdAt: m.createdAt,
      })),
    );
  }
  return thread;
}

export type InboundResult = { stored: true; threadId: string; messageId: string; studioId: string; assist: boolean } | { duplicate: true } | { ignored: true };

export async function receiveInbound(data: Raw, fallbackId: string | null): Promise<InboundResult> {
  const emailId = str(data.email_id) ?? fallbackId;
  if (emailId) {
    const [seen] = await db.select({ id: mailMessages.id }).from(mailMessages).where(eq(mailMessages.providerId, emailId)).limit(1);
    const [legacy] = seen ? [] : await db.select({ id: emailMessages.id }).from(emailMessages).where(eq(emailMessages.providerId, emailId)).limit(1);
    if (seen || legacy) return { duplicate: true };
  }

  const fromRaw = (str(data.from) ?? "").slice(0, 300);
  const to = [...list(data.to), ...list(data.received_for), ...list(data.bcc)].slice(0, 50);
  const cc = list(data.cc).slice(0, 50);
  const subject = (str(data.subject) ?? "").slice(0, 300) || "(No Subject)";
  const content = await loadContent(data, emailId);
  // Whether the sender's domain vouched for the From address. Only then is the From address trusted to file the
  // mail or to mark it as the studio's own.
  const senderVerified = senderAuthenticated(content.headers, parseMailbox(fromRaw)?.email ?? fromRaw).verified;
  const routed = await routeInbound(
    { from: fromRaw, to, cc, subject, inReplyTo: header(content.headers, "in-reply-to") ?? str(data.in_reply_to), references: header(content.headers, "references") ?? str(data.references), senderVerified },
    { shared: sharedInboundDomain(), own: await ownDomains() },
    lookups,
  );
  if (routed.ignored) return { ignored: true };
  const { studioId } = routed;

  // The words: cleaned HTML, and plain text (from the HTML when no text part came).
  const html = content.html ? sanitizeEmailHtml(content.html) : null;
  let text = (content.text?.trim() ? content.text : html ? htmlToText(html) : "").slice(0, 100_000) || "This email had no readable text.";
  let sender = parseMailbox(fromRaw) ?? { name: null, email: fromRaw.toLowerCase() || "unknown" };
  let direction: "in" | "out" = "in";
  let source = "mail";
  let sentAt = parseLooseDate(header(content.headers, "date")) ?? new Date();
  let threadSubject = subject;
  let toAddresses = parseMailboxList(list(data.to)).map((b) => b.email);

  // Mail the studio sent in to a project or studio address: a forward is recorded as the original email, and a
  // blind copy of the studio's own email is recorded as sent.
  const fromStudio = routed.viaStudioAddress && senderVerified && sender.email && (await isTeamMember(studioId, sender.email));
  if (fromStudio) {
    source = "logged";
    const forwarded = isForwardSubject(subject) || /forwarded message|begin forwarded|original message/i.test(text) ? parseForwarded(text) : null;
    if (forwarded?.from.email) {
      const originalIsTeam = await isTeamMember(studioId, forwarded.from.email);
      direction = originalIsTeam ? "out" : "in";
      sender = forwarded.from;
      sentAt = forwarded.date ?? sentAt;
      text = [forwarded.body, forwarded.note ? `Note from the studio: ${forwarded.note}` : ""].filter(Boolean).join("\n\n");
      threadSubject = forwarded.subject ?? baseSubject(subject);
      toAddresses = parseMailboxList(forwarded.to ?? "").map((b) => b.email);
    } else {
      direction = "out";
    }
  }

  // Which thread it joins.
  let thread: Thread | null = null;
  if (routed.threadId) [thread] = await db.select().from(mailThreads).where(eq(mailThreads.id, routed.threadId)).limit(1);
  else if (routed.supplierRequestId) thread = await threadForLegacyRequest(routed.supplierRequestId);
  else {
    const counterpart = direction === "in" ? sender.email : (toAddresses[0] ?? sender.email);
    const kind = counterpart ? await kindForAddress(studioId, counterpart) : "other";
    thread = routed.projectId ? await threadForProject(studioId, routed.projectId, threadSubject, kind) : await createThread({ studioId, projectId: null, subject: baseSubject(threadSubject), kind, needsSorting: true });
  }
  if (!thread) return { ignored: true };

  const [message] = await db
    .insert(mailMessages)
    .values({
      studioId,
      threadId: thread.id,
      direction,
      source,
      fromAddress: sender.email.slice(0, 300),
      fromName: sender.name?.slice(0, 200) ?? null,
      toAddresses: direction === "out" && toAddresses.length ? toAddresses : parseMailboxList(list(data.to)).map((b) => b.email),
      ccAddresses: parseMailboxList(cc).map((b) => b.email),
      subject: direction === "out" || source === "logged" ? threadSubject : subject,
      bodyText: text,
      bodyHtml: source === "logged" && direction === "in" ? null : html,
      messageId: parseMessageIds(str(data.message_id) ?? header(content.headers, "message-id"))[0] ?? null,
      inReplyTo: parseMessageIds(header(content.headers, "in-reply-to"))[0] ?? null,
      referenceIds: parseMessageIds(header(content.headers, "references")).join(" ") || null,
      providerId: emailId,
      deliveryStatus: direction === "out" ? "sent" : null,
      // Received mail has no delivery detail, so the warning about an unconfirmed sender is kept here.
      deliveryDetail: routed.senderUnverified && direction === "in" ? UNVERIFIED_SENDER_NOTE : null,
      sentAt,
    })
    .onConflictDoNothing()
    .returning();
  if (!message) return { duplicate: true };

  // Files, within the caps.
  let kept = 0;
  for (const file of content.attachments) {
    if (kept >= MAX_INBOUND_FILES) break;
    if (file.size && !allowedAttachment(file.contentType, file.size, MAX_INBOUND_FILE_BYTES)) continue;
    const bytes = file.content ?? (file.url ? await download(file.url, MAX_INBOUND_FILE_BYTES) : null);
    if (!bytes) continue;
    if (await storeInboundAttachment({ studioId, projectId: thread.projectId, messageId: message.id, filename: file.filename, contentType: file.contentType, content: bytes })) kept++;
  }

  const now = new Date();
  await db
    .update(mailThreads)
    .set(
      direction === "in"
        ? { lastMessageAt: now, lastInboundAt: now, status: "needs_reply", snoozedUntil: null, followUpAt: null, updatedAt: now }
        : { lastMessageAt: now, status: thread.status === "needs_reply" ? "waiting" : thread.status, updatedAt: now },
    )
    .where(eq(mailThreads.id, thread.id));

  // Ordering pages read supplier replies from their own table, so a reply to a request is copied there too.
  if (thread.supplierRequestId && direction === "in") {
    const [request] = await db.select().from(supplierRequests).where(eq(supplierRequests.id, thread.supplierRequestId)).limit(1);
    if (request) {
      await db
        .insert(emailMessages)
        .values({ studioId, requestId: request.id, direction: "in", fromAddress: fromRaw || sender.email, toAddress: (to[0] ?? "").slice(0, 300), subject, bodyText: stripQuotedReply(text) || text.slice(0, 20000), providerId: emailId })
        .onConflictDoNothing();
      if (request.status === "sent") await db.update(supplierRequests).set({ status: "replied", updatedAt: now }).where(eq(supplierRequests.id, request.id));
    }
  }

  reindexLater(studioId, { type: "mail", id: thread.id });
  return { stored: true, threadId: thread.id, messageId: message.id, studioId, assist: direction === "in" };
}
