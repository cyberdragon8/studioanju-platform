// Pure rules for client sign ins: whether someone with portal access has signed in, how they sign in, and who may
// change a client's sign in. No database or request access here, so they are unit tested.

import { can, type Actor } from "@/lib/auth/permissions";
import { deviceName } from "@/lib/auth/device";
import { relativeTime } from "@/lib/team/rules";

export type PortalStatusKind = "invited" | "active" | "removed";

export type PortalStatus = { kind: PortalStatusKind; label: string; detail: string | null };

export type PortalStatusInput = {
  /** True when their access was taken away and they no longer have it. */
  removed?: boolean;
  /** Their latest successful sign in, with the device it was on. */
  lastSignIn?: { at: Date; os: string | null; deviceType: string | null } | null;
  /** The latest moment they were seen at all, sign in or session activity. */
  lastSeen?: Date | null;
};

/**
 * One of three states, said in words:
 * Removed: their access was taken away.
 * Invited: they have never signed in, so "Invited, not signed in yet".
 * Active: they have signed in, so "Active, last signed in 3 days ago on iPhone".
 */
export function portalStatus(input: PortalStatusInput, now: Date = new Date()): PortalStatus {
  if (input.removed) return { kind: "removed", label: "Removed", detail: null };
  const event = input.lastSignIn ?? null;
  if (!event && !input.lastSeen) return { kind: "invited", label: "Invited", detail: "not signed in yet" };
  if (!event) return { kind: "active", label: "Active", detail: `last seen ${relativeTime(input.lastSeen, now)}` };
  const known = event.os || event.deviceType === "phone" || event.deviceType === "tablet";
  const on = known ? ` on ${deviceName(event.os, event.deviceType)}` : "";
  return { kind: "active", label: "Active", detail: `last signed in ${relativeTime(event.at, now)}${on}` };
}

/** The whole status on one line, such as "Invited, not signed in yet". */
export const statusLine = (status: PortalStatus) => (status.detail ? `${status.label}, ${status.detail}` : status.label);

/** How they sign in: everyone can use an email code, and some have added a passkey too. */
export function signInMethod(passkeyCount: number): { kind: "passkey" | "email_code"; label: string } {
  return passkeyCount > 0 ? { kind: "passkey", label: passkeyCount === 1 ? "Passkey Added" : `${passkeyCount} Passkeys Added` } : { kind: "email_code", label: "Email Code" };
}

/** Signing a client out, removing their passkeys or all their access is for studio admins only. */
export function canManageClientLogins(actor: Actor | null | undefined): boolean {
  return can(actor, "studio.manage_team");
}

/** Giving, resending and removing access to one project, and previewing the email, is for anyone who runs projects. */
export function canGiveProjectAccess(actor: Actor | null | undefined): boolean {
  return can(actor, "projects.manage");
}
