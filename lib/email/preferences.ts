import "server-only";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { audit } from "@/lib/db/audit";
import { auditLog, mailAddressFlags, mailPreferences, memberships, messageConsents, messagePreferences, users, weeklySummaryPreferences } from "@/lib/db/schema";
import { getKind, isConsentSource, requireKind, type ConsentSource, type MessageKind } from "./kinds";
import { decide, isSubscribed, type Decision, type RecipientState, type SkipReason } from "./rules";
import { safeError } from "@/lib/log/safe-error";

// What each person has chosen to receive, kept in one place for every optional message, keyed by studio and
// address. Choices made before this existed (the monthly summary in the audit log, the weekly summary and the
// daily digest in their own tables) are read as a fallback until the person next changes them here.

export type Channel = "email" | "sms";
export type PreferenceMethod = "unsubscribe_link" | "one_click" | "preference_centre" | "studio" | "sms_stop" | "migrated";
export const ALL_KINDS = "*";

export const methodLabels: Record<PreferenceMethod, string> = {
  unsubscribe_link: "Unsubscribe Link",
  one_click: "Unsubscribe Button in Their Mail Program",
  preference_centre: "Their Notification Settings",
  studio: "Recorded by the Studio",
  sms_stop: "Replied STOP",
  migrated: "Carried Over",
};

export const cleanAddress = (address: string) => address.trim().toLowerCase();

const MONTHLY_ON = "reports.monthly_email_on";
const MONTHLY_OFF = "reports.monthly_email_off";

/** A choice made in the older stores for the three kinds that had their own switch. Null when there is none. */
async function legacyChoice(studioId: string, address: string, kindId: string): Promise<boolean | null> {
  if (kindId !== "weekly_summary" && kindId !== "monthly_summary" && kindId !== "mail_digest") return null;
  const [member] = await db
    .select({ userId: users.id })
    .from(users)
    .innerJoin(memberships, and(eq(memberships.userId, users.id), eq(memberships.studioId, studioId)))
    .where(sql`lower(${users.email}) = ${address}`)
    .limit(1);
  if (!member) return null;
  if (kindId === "weekly_summary") {
    const [row] = await db.select({ on: weeklySummaryPreferences.emailEnabled }).from(weeklySummaryPreferences).where(and(eq(weeklySummaryPreferences.studioId, studioId), eq(weeklySummaryPreferences.userId, member.userId))).limit(1);
    return row ? row.on : null;
  }
  if (kindId === "mail_digest") {
    const [row] = await db.select({ on: mailPreferences.dailyDigest }).from(mailPreferences).where(and(eq(mailPreferences.studioId, studioId), eq(mailPreferences.userId, member.userId))).limit(1);
    // The old switch was off until turned on, so only "on" is a choice worth carrying over.
    return row?.on ? true : null;
  }
  const [row] = await db
    .select({ action: auditLog.action })
    .from(auditLog)
    .where(and(eq(auditLog.studioId, studioId), eq(auditLog.targetType, "user"), eq(auditLog.targetId, member.userId), inArray(auditLog.action, [MONTHLY_ON, MONTHLY_OFF])))
    .orderBy(desc(auditLog.createdAt))
    .limit(1);
  return row ? row.action === MONTHLY_ON : null;
}

/** Everything needed to decide whether one kind of message may go to one address. */
export async function recipientState(studioId: string, channel: Channel, rawAddress: string, kind: MessageKind): Promise<RecipientState> {
  const address = cleanAddress(rawAddress);
  const [choices, flags, consents] = await Promise.all([
    db
      .select({ kind: messagePreferences.kind, subscribed: messagePreferences.subscribed })
      .from(messagePreferences)
      .where(and(eq(messagePreferences.studioId, studioId), eq(messagePreferences.channel, channel), eq(messagePreferences.address, address), inArray(messagePreferences.kind, [kind.id, ALL_KINDS]))),
    channel === "email" ? db.select({ status: mailAddressFlags.status }).from(mailAddressFlags).where(and(eq(mailAddressFlags.studioId, studioId), eq(mailAddressFlags.email, address))).limit(1) : [],
    db.select({ source: messageConsents.source }).from(messageConsents).where(and(eq(messageConsents.studioId, studioId), eq(messageConsents.channel, channel), eq(messageConsents.address, address))).limit(1),
  ]);
  const choice = choices.find((c) => c.kind === kind.id)?.subscribed ?? null;
  const flag = flags[0]?.status;
  const source = consents[0]?.source;
  return {
    choice,
    all: choices.find((c) => c.kind === ALL_KINDS)?.subscribed ?? null,
    legacy: choice === null && channel === "email" ? await legacyChoice(studioId, address, kind.id) : null,
    flag: flag === "bounced" || flag === "complained" ? flag : null,
    consent: isConsentSource(source) ? source : null,
  };
}

/** The decision for one address and kind. Never throws: when choices cannot be read, an optional message is held back. */
export async function decideFor(studioId: string | null, channel: Channel, address: string, kind: MessageKind): Promise<Decision> {
  if (kind.class === "service") return { send: true };
  if (!studioId) return { send: false, reason: "preferences_unavailable" };
  try {
    return decide(kind, await recipientState(studioId, channel, address, kind));
  } catch (error) {
    console.error("Reading message choices failed", safeError(error));
    return { send: false, reason: "preferences_unavailable" };
  }
}

/**
 * Whether a message of this kind may be sent to this address right now. Service messages always may. An optional
 * one may not when the person has unsubscribed, or the address bounced or complained. sendEmail checks this
 * itself; call it first only to avoid doing work for a message that would be skipped.
 */
export async function canSend(studioId: string, address: string, kindId: string, channel: Channel = "email"): Promise<{ ok: boolean; reason?: SkipReason }> {
  const decision = await decideFor(studioId, channel, address, requireKind(kindId));
  return decision.send ? { ok: true } : { ok: false, reason: decision.reason };
}

/** Whether the switch for a kind is on for an address, ignoring bounces. For the preference centre. */
export async function subscribedTo(studioId: string, address: string, kindId: string, channel: Channel = "email"): Promise<boolean> {
  const kind = requireKind(kindId);
  try {
    return isSubscribed(kind, await recipientState(studioId, channel, address, kind));
  } catch {
    return false;
  }
}

/** Records a person's choice. It takes effect for the very next message. */
export async function setPreference(input: { studioId: string; channel?: Channel; address: string; kind: string; subscribed: boolean; method: PreferenceMethod; changedBy?: string | null }) {
  if (input.kind !== ALL_KINDS && getKind(input.kind)?.class !== "optional") throw new Error("Only optional messages can be turned off");
  const channel = input.channel ?? "email";
  const address = cleanAddress(input.address);
  const now = new Date();
  await db
    .insert(messagePreferences)
    .values({ studioId: input.studioId, channel, address, kind: input.kind, subscribed: input.subscribed, method: input.method, changedBy: input.changedBy ?? null, changedAt: now })
    .onConflictDoUpdate({
      target: [messagePreferences.studioId, messagePreferences.channel, messagePreferences.address, messagePreferences.kind],
      set: { subscribed: input.subscribed, method: input.method, changedBy: input.changedBy ?? null, changedAt: now },
    });
  await audit({ studioId: input.studioId, userId: input.changedBy ?? null, action: input.subscribed ? "messages.subscribed" : "messages.unsubscribed", targetType: "address", targetId: address, meta: { channel, kind: input.kind, method: input.method } }).catch((error: Error) =>
    console.error("Recording a message choice in the audit log failed", safeError(error)),
  );
}

/**
 * Notes where consent came from, the first time it is known. A later, weaker source never replaces it. Only
 * enquiry_form, the tick asking for news and offers, replaces what is there, because it is the one the person
 * gave for more than they had before.
 */
export async function recordConsent(input: { studioId: string; channel?: Channel; address: string; source: ConsentSource; detail?: string | null; recordedBy?: string | null }) {
  const values = { studioId: input.studioId, channel: input.channel ?? "email", address: cleanAddress(input.address), source: input.source, detail: input.detail ?? null, recordedBy: input.recordedBy ?? null };
  if (input.source === "enquiry_form") {
    await db.insert(messageConsents).values(values).onConflictDoUpdate({ target: [messageConsents.studioId, messageConsents.channel, messageConsents.address], set: { source: values.source, detail: values.detail, recordedBy: values.recordedBy, recordedAt: new Date() } });
  } else {
    await db.insert(messageConsents).values(values).onConflictDoNothing();
  }
}

export type ContactMessaging = {
  consent: { source: ConsentSource; recordedAt: Date; detail: string | null } | null;
  choices: { channel: Channel; address: string; kind: string; subscribed: boolean; method: string; changedAt: Date }[];
  flag: { status: string; detail: string | null; at: Date } | null;
};

/** What is known about messaging one contact: consent, their choices and whether their address is flagged. */
export async function contactMessaging(studioId: string, contact: { email?: string | null; mobile?: string | null }): Promise<ContactMessaging> {
  const email = contact.email ? cleanAddress(contact.email) : null;
  const addresses = [email, contact.mobile ?? null].filter((v): v is string => Boolean(v));
  if (!addresses.length) return { consent: null, choices: [], flag: null };
  const [consents, choices, flags] = await Promise.all([
    email ? db.select().from(messageConsents).where(and(eq(messageConsents.studioId, studioId), eq(messageConsents.channel, "email"), eq(messageConsents.address, email))).limit(1) : [],
    db.select().from(messagePreferences).where(and(eq(messagePreferences.studioId, studioId), inArray(messagePreferences.address, addresses))).orderBy(desc(messagePreferences.changedAt)),
    email ? db.select().from(mailAddressFlags).where(and(eq(mailAddressFlags.studioId, studioId), eq(mailAddressFlags.email, email))).limit(1) : [],
  ]);
  const c = consents[0];
  return {
    consent: c && isConsentSource(c.source) ? { source: c.source, recordedAt: c.recordedAt, detail: c.detail } : null,
    choices: choices.map((p) => ({ channel: p.channel === "sms" ? "sms" : "email", address: p.address, kind: p.kind, subscribed: p.subscribed, method: p.method, changedAt: p.changedAt })),
    flag: flags[0] ? { status: flags[0].status, detail: flags[0].detail, at: flags[0].at } : null,
  };
}
