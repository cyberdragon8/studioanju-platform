// Turns stored sign-in records and sessions into the plain words the Team and Security pages show.
import { deviceLabel, locationLabel, maskIp, parseUserAgent, type DeviceType } from "@/lib/auth/device";
import { formatDateTime } from "@/lib/format";
import { relativeTime } from "./rules";

export const methodLabels: Record<string, string> = { email_code: "Email code", passkey: "Passkey", other: "Other" };

export type SignInRow = { id: string; when: string; ago: string; method: string; success: boolean; device: string; deviceType: DeviceType; location: string; ip: string | null };

export function signInRow(
  e: { id: string; at: Date; method: string; success: boolean; ipAddress: string | null; city: string | null; country: string | null; browser: string | null; os: string | null; deviceType: string | null },
  now: Date,
): SignInRow {
  return {
    id: e.id,
    when: formatDateTime(e.at),
    ago: relativeTime(e.at, now),
    method: methodLabels[e.method] ?? "Other",
    success: e.success,
    device: deviceLabel(e.browser, e.os, e.deviceType),
    deviceType: asDeviceType(e.deviceType),
    location: locationLabel(e.city, e.country),
    ip: maskIp(e.ipAddress),
  };
}

export type SessionRow = { id: string; device: string; deviceType: DeviceType; location: string; ip: string | null; signedIn: string; lastActive: string; method: string | null; isCurrent: boolean };

export function sessionRow(
  s: {
    id: string;
    createdAt: Date;
    updatedAt: Date;
    ipAddress: string | null;
    userAgent: string | null;
    event: { method: string; city: string | null; country: string | null; browser: string | null; os: string | null; deviceType: string | null } | null;
  },
  currentSessionId: string | null,
  now: Date,
): SessionRow {
  // Sessions from before sign-in records began have no record, so the device is read from the session itself.
  const agent = s.event ?? parseUserAgent(s.userAgent);
  return {
    id: s.id,
    device: deviceLabel(agent.browser, agent.os, agent.deviceType),
    deviceType: asDeviceType(agent.deviceType),
    location: s.event ? locationLabel(s.event.city, s.event.country) : "Location not recorded",
    ip: maskIp(s.ipAddress),
    signedIn: formatDateTime(s.createdAt),
    lastActive: relativeTime(s.updatedAt, now),
    method: s.event ? (methodLabels[s.event.method] ?? null) : null,
    isCurrent: s.id === currentSessionId,
  };
}

export function asDeviceType(value: string | null | undefined): DeviceType {
  return value === "phone" || value === "tablet" ? value : "desktop";
}

/** Capitalises the first letter, for relative times at the start of a line. */
export const upperFirst = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

export type ActivityEntry = { id: string; action: string; actorId: string | null; actorName: string | null; targetId: string | null; meta: Record<string, unknown> | null; at: Date };

/** The latest few team and security changes to or by one person, newest first. */
export function activityFor<T extends Pick<ActivityEntry, "actorId" | "targetId" | "at">>(rows: T[], userId: string, limit = 4): T[] {
  return rows
    .filter((r) => r.targetId === userId || r.actorId === userId)
    .sort((a, b) => b.at.getTime() - a.at.getTime())
    .slice(0, limit);
}

// How each change reads on the person's own panel: done to them, done by them to themselves.
const doneToThem: Record<string, string> = {
  "team.member_added": "added them to the studio",
  "team.role_changed": "changed their role",
  "team.member_removed": "removed them from the studio",
  "team.invite_resent": "resent their invitation",
  "team.name_changed": "changed their name",
  "security.passkey_added": "added a passkey for them",
  "security.passkey_removed": "removed one of their passkeys",
  "security.sessions_revoked": "signed them out everywhere",
  "security.session_revoked": "signed out one of their devices",
  "security.passkeys_removed": "removed all their passkeys",
  "team.client_access_removed": "removed all their portal access",
};
const doneToSelf: Record<string, string> = {
  "team.name_changed": "changed their name",
  "security.passkey_added": "added a passkey",
  "security.passkey_removed": "removed a passkey",
  "security.sessions_revoked": "signed out their other devices",
  "security.session_revoked": "signed out a device",
};
const doneToOthers: Record<string, string> = {
  "team.member_added": "added a team member",
  "team.role_changed": "changed a team member's role",
  "team.member_removed": "removed a team member",
  "team.invite_resent": "resent an invitation",
  "team.name_changed": "renamed a team member",
  "security.passkey_added": "added a passkey for a team member",
  "security.passkey_removed": "removed a team member's passkey",
  "security.sessions_revoked": "signed a team member out everywhere",
  "security.session_revoked": "signed out a team member's device",
  "security.passkeys_removed": "removed all of a client's passkeys",
  "team.client_access_removed": "removed a client's portal access",
};

/** One change as a short line about the person whose row is open, such as "Ada changed their role to Designer". */
export function activitySentence(entry: Pick<ActivityEntry, "action" | "actorId" | "actorName" | "targetId" | "meta">, userId: string, roleNames: Record<string, string>): string {
  const byThem = entry.actorId === userId;
  const toThem = entry.targetId === userId;
  const map = byThem && toThem ? doneToSelf : toThem ? doneToThem : doneToOthers;
  const what = map[entry.action] ?? doneToThem[entry.action] ?? "made a change";
  const role = (key: unknown) => (typeof key === "string" ? (roleNames[key] ?? key) : null);
  const to = entry.action === "team.role_changed" && role(entry.meta?.to) ? ` to ${role(entry.meta?.to)}` : "";
  const as = entry.action === "team.member_added" && role(entry.meta?.role) ? ` as ${role(entry.meta?.role)}` : "";
  return `${byThem ? "They" : (entry.actorName ?? "Someone")} ${what}${to}${as}`;
}
