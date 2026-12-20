import "server-only";
import { and, asc, count, desc, eq, gt, inArray, like, max, or } from "drizzle-orm";
import type { StudioRole } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { auditLog, memberships, passkeys, projectMembers, projects, sessions, signInEvents, users } from "@/lib/db/schema";
import { latest } from "./rules";

export type LastSignIn = {
  at: Date;
  method: string;
  city: string | null;
  country: string | null;
  browser: string | null;
  os: string | null;
  deviceType: string | null;
};

export type MemberSummary = {
  membershipId: string;
  userId: string;
  name: string;
  email: string;
  role: StudioRole;
  joinedAt: Date;
  /** Latest session activity, sign in or inbox visit. Null when they have never signed in. */
  lastSeen: Date | null;
  lastActive: Date | null;
  lastSignIn: LastSignIn | null;
  lastSignInAt: Date | null;
  activeSessions: number;
  passkeys: number;
  projects: { id: string; name: string }[];
};

/** Everyone in the studio, team and clients, with what the Team page shows about each. Always scoped to one studio. */
export async function loadMembers(studioId: string): Promise<MemberSummary[]> {
  const rows = await db
    .select({ membershipId: memberships.id, userId: users.id, name: users.name, email: users.email, role: memberships.role, joinedAt: memberships.createdAt, inboxSeenAt: memberships.inboxSeenAt })
    .from(memberships)
    .innerJoin(users, eq(memberships.userId, users.id))
    .where(eq(memberships.studioId, studioId));
  const ids = rows.map((r) => r.userId);
  if (!ids.length) return [];
  const now = new Date();

  const [sessionStats, liveSessions, keyCounts, lastEvents, clientProjects] = await Promise.all([
    db
      .select({ userId: sessions.userId, lastActive: max(sessions.updatedAt), lastCreated: max(sessions.createdAt) })
      .from(sessions)
      .where(inArray(sessions.userId, ids))
      .groupBy(sessions.userId),
    db
      .select({ userId: sessions.userId, n: count() })
      .from(sessions)
      .where(and(inArray(sessions.userId, ids), gt(sessions.expiresAt, now)))
      .groupBy(sessions.userId),
    db.select({ userId: passkeys.userId, n: count() }).from(passkeys).where(inArray(passkeys.userId, ids)).groupBy(passkeys.userId),
    db
      .selectDistinctOn([signInEvents.userId], {
        userId: signInEvents.userId,
        at: signInEvents.at,
        method: signInEvents.method,
        city: signInEvents.city,
        country: signInEvents.country,
        browser: signInEvents.browser,
        os: signInEvents.os,
        deviceType: signInEvents.deviceType,
      })
      .from(signInEvents)
      .where(and(inArray(signInEvents.userId, ids), eq(signInEvents.success, true)))
      .orderBy(signInEvents.userId, desc(signInEvents.at)),
    db
      .select({ userId: projectMembers.userId, id: projects.id, name: projects.name })
      .from(projectMembers)
      .innerJoin(projects, and(eq(projectMembers.projectId, projects.id), eq(projects.studioId, studioId)))
      .where(and(eq(projectMembers.studioId, studioId), inArray(projectMembers.userId, ids)))
      .orderBy(asc(projects.name)),
  ]);

  return rows.map((r) => {
    const stats = sessionStats.find((s) => s.userId === r.userId);
    const event = lastEvents.find((e) => e.userId === r.userId) ?? null;
    const lastActive = latest(stats?.lastActive ?? null, event?.at ?? null);
    const lastSignInAt = latest(event?.at ?? null, stats?.lastCreated ?? null);
    return {
      membershipId: r.membershipId,
      userId: r.userId,
      name: r.name,
      email: r.email,
      role: r.role,
      joinedAt: r.joinedAt,
      lastSeen: latest(lastActive, r.inboxSeenAt),
      lastActive,
      lastSignIn: event,
      lastSignInAt,
      activeSessions: liveSessions.find((s) => s.userId === r.userId)?.n ?? 0,
      passkeys: keyCounts.find((k) => k.userId === r.userId)?.n ?? 0,
      projects: clientProjects.filter((p) => p.userId === r.userId).map((p) => ({ id: p.id, name: p.name })),
    };
  });
}

export const teamActivityLabels: Record<string, string> = {
  "team.member_added": "added",
  "team.role_changed": "changed the role of",
  "team.member_removed": "removed",
  "team.invite_resent": "resent the invitation to",
  "team.name_changed": "renamed",
  "security.passkey_added": "added a passkey for",
  "security.passkey_removed": "removed a passkey for",
  "security.sessions_revoked": "signed out",
  "security.session_revoked": "signed out a device for",
  "security.passkeys_removed": "removed every passkey for",
  "team.client_access_removed": "removed all portal access for",
};

/** Team and security changes in the studio, newest first, with each person's name and email today if they still exist. */
export async function recentTeamActivity(studioId: string, limit = 15) {
  const rows = await db
    .select({ id: auditLog.id, action: auditLog.action, actorId: auditLog.userId, actorName: users.name, actorEmail: users.email, targetId: auditLog.targetId, meta: auditLog.meta, at: auditLog.createdAt })
    .from(auditLog)
    .leftJoin(users, eq(auditLog.userId, users.id))
    .where(and(eq(auditLog.studioId, studioId), or(like(auditLog.action, "team.%"), like(auditLog.action, "security.%"))))
    .orderBy(desc(auditLog.createdAt))
    .limit(limit);
  const targetIds = [...new Set(rows.map((r) => r.targetId).filter((id): id is string => Boolean(id)))];
  const targets = targetIds.length ? await db.select({ id: users.id, name: users.name, email: users.email }).from(users).where(inArray(users.id, targetIds)) : [];
  return rows.map((r) => {
    const target = targets.find((t) => t.id === r.targetId);
    return { ...r, targetName: target?.name ?? null, targetEmail: target?.email ?? null };
  });
}

/** One person in the studio, with their sign-in history, devices and passkeys. Null when they are not in this studio. */
export async function loadMemberDetail(studioId: string, userId: string) {
  const [member] = await db
    .select({ membershipId: memberships.id, userId: users.id, name: users.name, email: users.email, role: memberships.role, joinedAt: memberships.createdAt, inboxSeenAt: memberships.inboxSeenAt })
    .from(memberships)
    .innerJoin(users, eq(memberships.userId, users.id))
    .where(and(eq(memberships.studioId, studioId), eq(memberships.userId, userId)))
    .limit(1);
  if (!member) return null;
  const [history, devices, keys, projectsSeen] = await Promise.all([
    loadSignInHistory(userId, 50),
    loadActiveSessions(userId),
    db.select({ id: passkeys.id, name: passkeys.name, createdAt: passkeys.createdAt, backedUp: passkeys.backedUp }).from(passkeys).where(eq(passkeys.userId, userId)).orderBy(asc(passkeys.createdAt)),
    db
      .select({ id: projects.id, name: projects.name })
      .from(projectMembers)
      .innerJoin(projects, and(eq(projectMembers.projectId, projects.id), eq(projects.studioId, studioId)))
      .where(and(eq(projectMembers.studioId, studioId), eq(projectMembers.userId, userId)))
      .orderBy(asc(projects.name)),
  ]);
  return { member, history, devices, keys, projects: projectsSeen };
}

export async function loadSignInHistory(userId: string, limit: number) {
  return db
    .select({
      id: signInEvents.id,
      at: signInEvents.at,
      method: signInEvents.method,
      success: signInEvents.success,
      ipAddress: signInEvents.ipAddress,
      city: signInEvents.city,
      region: signInEvents.region,
      country: signInEvents.country,
      browser: signInEvents.browser,
      os: signInEvents.os,
      deviceType: signInEvents.deviceType,
    })
    .from(signInEvents)
    .where(eq(signInEvents.userId, userId))
    .orderBy(desc(signInEvents.at))
    .limit(limit);
}

/** Sessions that have not expired, newest activity first, with where each one signed in from. Never the session token. */
export async function loadActiveSessions(userId: string) {
  const rows = await db
    .select({ id: sessions.id, createdAt: sessions.createdAt, updatedAt: sessions.updatedAt, expiresAt: sessions.expiresAt, ipAddress: sessions.ipAddress, userAgent: sessions.userAgent })
    .from(sessions)
    .where(and(eq(sessions.userId, userId), gt(sessions.expiresAt, new Date())))
    .orderBy(desc(sessions.updatedAt));
  const ids = rows.map((r) => r.id);
  const events = ids.length
    ? await db
        .select({ sessionId: signInEvents.sessionId, method: signInEvents.method, city: signInEvents.city, country: signInEvents.country, browser: signInEvents.browser, os: signInEvents.os, deviceType: signInEvents.deviceType })
        .from(signInEvents)
        .where(and(eq(signInEvents.userId, userId), inArray(signInEvents.sessionId, ids)))
    : [];
  return rows.map((r) => ({ ...r, event: events.find((e) => e.sessionId === r.id) ?? null }));
}

/**
 * What the Team list shows when a person's row is opened, for everyone on the list at once: their last five sign
 * ins, their passkeys, who added them, and the latest team and security changes to or by them. Read only.
 */
export async function loadTeamPanels(studioId: string, userIds: string[]) {
  if (!userIds.length) return { signIns: new Map<string, Awaited<ReturnType<typeof loadSignInHistory>>>(), keys: [], added: [], activity: [] };
  const [signIns, keys, added, activity] = await Promise.all([
    Promise.all(userIds.map(async (id) => [id, await loadSignInHistory(id, 5)] as const)),
    db.select({ id: passkeys.id, userId: passkeys.userId, name: passkeys.name, createdAt: passkeys.createdAt }).from(passkeys).where(inArray(passkeys.userId, userIds)).orderBy(asc(passkeys.createdAt)),
    db
      .select({ targetId: auditLog.targetId, actorName: users.name, at: auditLog.createdAt })
      .from(auditLog)
      .leftJoin(users, eq(auditLog.userId, users.id))
      .where(and(eq(auditLog.studioId, studioId), eq(auditLog.action, "team.member_added"), inArray(auditLog.targetId, userIds)))
      .orderBy(desc(auditLog.createdAt)),
    db
      .select({ id: auditLog.id, action: auditLog.action, actorId: auditLog.userId, actorName: users.name, targetId: auditLog.targetId, meta: auditLog.meta, at: auditLog.createdAt })
      .from(auditLog)
      .leftJoin(users, eq(auditLog.userId, users.id))
      .where(and(eq(auditLog.studioId, studioId), or(like(auditLog.action, "team.%"), like(auditLog.action, "security.%")), or(inArray(auditLog.targetId, userIds), inArray(auditLog.userId, userIds))))
      .orderBy(desc(auditLog.createdAt))
      .limit(Math.min(500, userIds.length * 40)),
  ]);
  return { signIns: new Map(signIns), keys, added, activity };
}
