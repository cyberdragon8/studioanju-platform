import "server-only";
import { appendFileSync } from "node:fs";
import { requireKind, type MessageKindId } from "@/lib/email/kinds";
import type { Related } from "@/lib/email/log";
import { composeSms, type SkipReason } from "@/lib/email/rules";
import { safeError } from "@/lib/log/safe-error";

// Text messages through MessageMedia. Texts are an extra to email: if they are not set up or fail,
// the email has still been sent, so a problem here is logged and never stops the action.

// Australian mobiles in the forms people type them, to the international form the provider needs.
export function normaliseMobile(input: string | null | undefined): string | null {
  const digits = (input ?? "").replace(/[^\d+]/g, "");
  if (/^\+614\d{8}$/.test(digits)) return digits;
  if (/^614\d{8}$/.test(digits)) return `+${digits}`;
  if (/^04\d{8}$/.test(digits)) return `+61${digits.slice(1)}`;
  return null;
}

export function smsConfigured() {
  return Boolean(process.env.MESSAGEMEDIA_API_KEY && process.env.MESSAGEMEDIA_API_SECRET);
}

export type SendSmsInput = {
  /** What kind of message this is, from lib/email/kinds.ts. An optional one ends with how to opt out. */
  kind: MessageKindId;
  studioId: string;
  /** Every text starts with the studio's name, so the person knows who it is from. */
  studioName: string;
  to: string | null | undefined;
  content: string;
  projectId?: string | null;
  related?: Related;
  triggeredBy?: string | null;
};

export type SendSmsResult = { ok: boolean; logId: string | null; skipped?: SkipReason };

/**
 * Sends one text. It starts with the studio's name, an optional one ends with "Reply STOP to opt out" and is
 * skipped for a number that has opted out, and every attempt is written to the Email Log beside the emails.
 * Never throws.
 */
export async function sendSms(input: SendSmsInput): Promise<SendSmsResult> {
  const number = normaliseMobile(input.to);
  if (!number) return { ok: false, logId: null };
  const kind = requireKind(input.kind);
  const text = composeSms(input.studioName, input.content, kind.class === "optional");

  // Loaded on demand so the pure helpers in this file can be used without a database.
  const [{ startLog, finishLog }, { decideFor }] = await Promise.all([import("@/lib/email/log"), import("@/lib/email/preferences")]);
  const decision = await decideFor(input.studioId, "sms", number, kind);
  const logId = await startLog({ studioId: input.studioId, channel: "sms", kind, to: [number], subject: `Text Message: ${kind.name}`, text, projectId: input.projectId ?? null, related: input.related ?? null, triggeredBy: input.triggeredBy ?? null, skipped: decision.send ? null : decision.reason });
  if (!decision.send) return { ok: false, logId, skipped: decision.reason };

  const outcome = await deliverSms(number, text);
  await finishLog(logId, outcome.ok ? "sent" : "failed", { error: outcome.ok ? null : outcome.error });
  return { ok: outcome.ok, logId };
}

async function deliverSms(number: string, text: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const capture = process.env.SMS_CAPTURE_FILE;
  if (capture && process.env.NODE_ENV !== "production") {
    appendFileSync(capture, `${JSON.stringify({ to: number, text })}\n`);
    return { ok: true };
  }
  if (!smsConfigured()) {
    if (process.env.NODE_ENV !== "production") console.log(`\n[text not sent, MessageMedia is not set up]\nTo: ${number}\n${text}\n`);
    return { ok: false, error: "Text messages are not set up." };
  }
  try {
    const auth = Buffer.from(`${process.env.MESSAGEMEDIA_API_KEY}:${process.env.MESSAGEMEDIA_API_SECRET}`).toString("base64");
    const response = await fetch("https://api.messagemedia.com/v1/messages", {
      method: "POST",
      headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ messages: [{ content: text, destination_number: number, format: "SMS", ...(process.env.MESSAGEMEDIA_SENDER ? { source_number: process.env.MESSAGEMEDIA_SENDER, source_number_type: "ALPHANUMERIC" } : {}) }] }),
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) console.error("Text message was not accepted", response.status);
    return response.ok ? { ok: true } : { ok: false, error: `The text provider answered ${response.status}.` };
  } catch (error) {
    console.error("Text message failed", safeError(error));
    return { ok: false, error: "The text provider could not be reached." };
  }
}
