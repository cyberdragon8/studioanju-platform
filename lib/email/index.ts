import "server-only";
import { randomUUID } from "node:crypto";
import { appendFileSync } from "node:fs";
import { Resend } from "resend";
import { applyFooter, footerFor } from "./footer";
import { identityFor, platformIdentity } from "./identity";
import { requireKind, type MessageKindId } from "./kinds";
import { finishLog, startLog, type Related } from "./log";
import { decideFor } from "./preferences";
import type { SkipReason } from "./rules";
import { unsubscribeHeaders, unsubscribeToken, unsubscribeUrls } from "./unsubscribe-token";
import { safeError } from "@/lib/log/safe-error";

export type { MessageKindId } from "./kinds";
export { canSend } from "./preferences";
export type { Related } from "./log";

export type SendEmailInput = {
  /** What kind of message this is, from lib/email/kinds.ts. It decides the footer, the unsubscribe link and whether it may go. */
  kind: MessageKindId;
  /** The studio the message is sent for. Null only for a platform message to someone who has no studio. */
  studioId: string | null;
  to: string | string[];
  cc?: string[];
  bcc?: string[];
  subject: string;
  html: string;
  text: string;
  replyTo?: string;
  fromName?: string;
  /** A whole from address on the studio's own verified domain, such as "Dana at Harbour <projects@harbour.com.au>". */
  from?: string;
  headers?: Record<string, string>;
  attachments?: { filename: string; content: Buffer }[];
  /**
   * The project this email is about. It is noted in the Email Log, and a read only copy is kept on the project's
   * mail timeline, so everything sent about a project is in one place. Pass timeline: false when the sender keeps
   * its own copy there. Recording it never stops or undoes the email.
   */
  project?: { studioId: string; projectId: string; timeline?: boolean };
  /** The record the message is about, such as a thread, a signature request or an invoice. Shown in the Email Log. */
  related?: Related;
  /** Replaces the kind's usual "You are receiving this because ..." line when something more exact can be said. */
  reason?: string;
  /** The signed in person whose action sent this, when there was one. */
  triggeredBy?: string | null;
};

export type SendEmailResult = {
  /** True when the provider accepted the message. False when it was skipped. A provider failure throws. */
  ok: boolean;
  /** The Email Log entry, or null if the log could not be written. */
  logId: string | null;
  /** Why an optional message was not sent, such as "unsubscribed". */
  skipped?: SkipReason;
  /** The mail provider's id, used to match delivery updates. */
  id: string | null;
};

type Email = Omit<SendEmailInput, "kind" | "studioId" | "project" | "related" | "reason" | "triggeredBy"> & { kind: string };

const from = process.env.EMAIL_FROM ?? "Studio Anju <no-reply@studioanju.com.au>";
/** The platform's sending address. A studio's messages carry the studio's name with this address. */
export const platformFrom = from;

/** Where links in messages point: the app's public address. */
export function appBaseUrl(): string {
  if (process.env.NEXT_PUBLIC_APP_URL) return process.env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
  if (process.env.NODE_ENV !== "production" && process.env.BETTER_AUTH_URL) return process.env.BETTER_AUTH_URL.replace(/\/$/, "");
  return `https://app.${process.env.NEXT_PUBLIC_ROOT_DOMAIN ?? "studioanju.com.au"}`;
}

const bare = (address: string) => (address.match(/<([^>]+)>/)?.[1] ?? address).trim().toLowerCase();

/**
 * Sends one email. Every email goes through here, so every one is identified, explained, checked and logged:
 * - the footer names the sender (the studio, or the platform for its own messages), says why the person is
 *   receiving it, and links to the Privacy Policy, Terms of Use and a contact address;
 * - an optional message carries an unsubscribe link and the one click unsubscribe headers, and is skipped when
 *   the person has opted out or their address has bounced or been marked as spam;
 * - the attempt is written to the Email Log, sent or not.
 * Returns { ok, logId, skipped? }. Throws only when the provider refuses the message, after logging the failure.
 */
export async function sendEmail(input: SendEmailInput): Promise<SendEmailResult> {
  const kind = requireKind(input.kind);
  const to = (Array.isArray(input.to) ? input.to : [input.to]).filter(Boolean);
  if (!to.length) throw new Error("An email needs someone to send to");
  const optional = kind.class === "optional";
  if (optional && (to.length !== 1 || input.cc?.length || input.bcc?.length)) throw new Error("An optional message goes to one person at a time, so each has their own unsubscribe link");
  const studioId = input.studioId ?? input.project?.studioId ?? null;
  const address = bare(to[0]);

  const [{ identity, studioName }, decision] = await Promise.all([
    identityFor(kind, studioId).catch(() => ({ identity: platformIdentity(), studioName: "your studio" })),
    decideFor(studioId, "email", address, kind),
  ]);

  let unsubscribeUrl: string | null = null;
  let headers = input.headers;
  if (optional && studioId) {
    const urls = unsubscribeUrls(appBaseUrl(), unsubscribeToken({ studioId, channel: "email", address, kind: kind.id }));
    unsubscribeUrl = urls.page;
    headers = { ...input.headers, ...unsubscribeHeaders(urls.oneClick) };
  }
  const message = applyFooter({ html: input.html, text: input.text }, footerFor({ kind, identity, studioName, origin: appBaseUrl(), reason: input.reason, unsubscribeUrl }));

  const logId = await startLog({
    studioId,
    channel: "email",
    kind,
    to,
    ccCount: (input.cc?.length ?? 0) + (input.bcc?.length ?? 0),
    subject: input.subject,
    text: message.text,
    html: message.html,
    projectId: input.project?.projectId ?? null,
    related: input.related ?? null,
    triggeredBy: input.triggeredBy ?? null,
    skipped: decision.send ? null : decision.reason,
  });
  if (!decision.send) return { ok: false, logId, skipped: decision.reason, id: null };

  let id: string | null;
  try {
    id = await deliver({ to, cc: input.cc, bcc: input.bcc, subject: input.subject, html: message.html, text: message.text, replyTo: input.replyTo, fromName: input.fromName, from: input.from, headers, attachments: input.attachments, kind: kind.id });
  } catch (error) {
    await finishLog(logId, "failed", { error: (error as Error).message });
    throw error;
  }
  await finishLog(logId, "sent", { providerId: id });

  if (input.project && input.project.timeline !== false) {
    // Loaded on demand: project mail itself sends through this file.
    await import("@/lib/mail/platform-log")
      .then(({ logPlatformEmail }) => logPlatformEmail({ studioId: input.project!.studioId, projectId: input.project!.projectId, to, subject: input.subject, text: input.text, providerId: id }))
      .catch((error: Error) => console.error("Recording a project email failed", safeError(error)));
  }
  return { ok: true, logId, id };
}

async function deliver(email: Email): Promise<string | null> {
  const to = Array.isArray(email.to) ? email.to : [email.to];
  // End to end tests capture outgoing mail to a file instead of sending it. Never active in production.
  const capture = process.env.EMAIL_CAPTURE_FILE;
  if (capture && process.env.NODE_ENV !== "production") {
    const id = `capture-${randomUUID()}`;
    appendFileSync(
      capture,
      `${JSON.stringify({ id, to: to.join(", "), cc: email.cc ?? [], bcc: email.bcc ?? [], from: email.from ?? null, subject: email.subject, text: email.text, replyTo: email.replyTo ?? null, kind: email.kind, headers: email.headers ?? {}, attachments: (email.attachments ?? []).map((a) => a.filename) })}\n`,
    );
    return id;
  }

  const key = process.env.RESEND_API_KEY;
  if (!key) {
    if (process.env.NODE_ENV === "production") throw new Error("RESEND_API_KEY is not set");
    // Local development without a mail key: print the message so sign-in codes are usable.
    console.log(`\n[email not sent, no RESEND_API_KEY]\nTo: ${to.join(", ")}\nSubject: ${email.subject}\n${email.text}\n`);
    return null;
  }
  // A supplier sees the studio's name, sent from the platform's verified address, unless the studio has its own.
  const address = from.match(/<([^>]+)>/)?.[1] ?? from;
  const { data, error } = await new Resend(key).emails.send({
    from: email.from ?? (email.fromName ? `${email.fromName.replace(/[<>"]/g, "")} <${address}>` : from),
    to,
    cc: email.cc?.length ? email.cc : undefined,
    bcc: email.bcc?.length ? email.bcc : undefined,
    subject: email.subject,
    html: email.html,
    text: email.text,
    replyTo: email.replyTo,
    headers: email.headers,
    attachments: email.attachments?.map((a) => ({ filename: a.filename, content: a.content })),
  });
  if (error) throw new Error(`Email failed: ${error.message}`);
  return data?.id ?? null;
}

export { button, codeBlock, escapeHtml, facts, layout, letter, link, note, para, preview, quote, subhead, tone } from "./layout";
