import "server-only";
import { and, asc, count, desc, eq, gt, inArray, max } from "drizzle-orm";
import { db } from "@/lib/db";
import { auditLog, memberships, passkeys, projectMembers, projects, sessions, signInEvents, users } from "@/lib/db/schema";
import { formatTimestamp } from "@/lib/format";
import { latest, relativeTime } from "@/lib/team/rules";
import { signInRow, type SignInRow } from "@/lib/team/view";
import { formatAuPhone } from "@/lib/validation/common";
import { portalStatus, signInMethod, type PortalStatus } from "./status";

// Client sign ins for the studio: who can sign in to the portal, how they sign in, where from, and the changes a
// studio admin can make to them. Every read and change is scoped to one studio, and only ever touches clients.

/** One client with portal access, in the plain words the Portal page and Settings, Team, Clients show. */
export type ClientLoginView = {
  userId: string;
  /** Their access to the project being looked at, when there is one. */
  memberId: string | null;
  name: string;
  email: string;
  phone: string | null;
  status: PortalStatus;
  method: ReturnType<typeof signInMethod>;
  invited: string | null;
  projects: { id: string; name: string }[];
  signIns: SignInRow[];
  passkeys: { id: string; name: string; added: string | null }[];
  /** When they last signed in with a passkey. Passkeys do not each record their own last use. */
  passkeyLastUsed: string | null;
  sessions: number;
  lastSignInAt: string | null;
};

type Person = { userId: string; name: string; email: string; memberId?: string | null; phone?: string | null; invitedAt?: Date | null; removed?: boolean };

/** Everything shown about each person, read for all of them at once. */
async function describe(studioId: string, people: Person[], now: Date): Promise<ClientLoginView[]> {
  const ids = [...new Set(people.map((p) => p.userId))];
  if (!ids.length) return [];
  const [sessionStats, live, keys, events, lastEvents, passkeyUse, seen] = await Promise.all([
    db.select({ userId: sessions.userId, lastActive: max(sessions.updatedAt) }).from(sessions).where(inArray(sessions.userId, ids)).groupBy(sessions.userId),
    db
      .select({ userId: sessions.userId, n: count() })
      .from(sessions)
      .where(and(inArray(sessions.userId, ids), gt(sessions.expiresAt, now)))
      .groupBy(sessions.userId),
    db.select({ id: passkeys.id, userId: passkeys.userId, name: passkeys.name, createdAt: passkeys.createdAt }).from(passkeys).where(inArray(passkeys.userId, ids)).orderBy(asc(passkeys.createdAt)),
    // The latest few sign ins for each person, newest first.
    db
      .select({
        id: signInEvents.id,
        userId: signInEvents.userId,
        at: signInEvents.at,
        method: signInEvents.method,
        success: signInEvents.success,
        ipAddress: signInEvents.ipAddress,
        city: signInEvents.city,
        country: signInEvents.country,
        browser: signInEvents.browser,
        os: signInEvents.os,
        deviceType: signInEvents.deviceType,
      })
      .from(signInEvents)
      .where(inArray(signInEvents.userId, ids))
      .orderBy(desc(signInEvents.at))
      .limit(Math.min(2000, ids.length * 40)),
    // Each person's latest successful sign in, read on its own so a busy account never hides a quiet one.
    db
      .selectDistinctOn([signInEvents.userId], { userId: signInEvents.userId, at: signInEvents.at, os: signInEvents.os, deviceType: signInEvents.deviceType })
      .from(signInEvents)
      .where(and(inArray(signInEvents.userId, ids), eq(signInEvents.success, true)))
      .orderBy(signInEvents.userId, desc(signInEvents.at)),
    db
      .select({ userId: signInEvents.userId, at: max(signInEvents.at) })
      .from(signInEvents)
      .where(and(inArray(signInEvents.userId, ids), eq(signInEvents.method, "passkey"), eq(signInEvents.success, true)))
      .groupBy(signInEvents.userId),
    db
      .select({ userId: projectMembers.userId, id: projects.id, name: projects.name })
      .from(projectMembers)
      .innerJoin(projects, and(eq(projectMembers.projectId, projects.id), eq(projects.studioId, studioId)))
      .where(and(eq(projectMembers.studioId, studioId), inArray(projectMembers.userId, ids)))
      .orderBy(asc(projects.name)),
  ]);

  return people.map((p) => {
    const mine = events.filter((e) => e.userId === p.userId).sort((a, b) => b.at.getTime() - a.at.getTime());
    const lastGood = lastEvents.find((e) => e.userId === p.userId) ?? null;
    const lastSeen = latest(sessionStats.find((s) => s.userId === p.userId)?.lastActive ?? null, lastGood?.at ?? null);
    const theirKeys = keys.filter((k) => k.userId === p.userId);
    const used = passkeyUse.find((u) => u.userId === p.userId)?.at ?? null;
    return {
      userId: p.userId,
      memberId: p.memberId ?? null,
      name: p.name,
      email: p.email,
      phone: p.phone ? formatAuPhone(p.phone) : null,
      status: portalStatus({ removed: p.removed, lastSignIn: lastGood, lastSeen }, now),
      method: signInMethod(theirKeys.length),
      invited: p.invitedAt ? formatTimestamp(p.invitedAt) : null,
      projects: seen.filter((s) => s.userId === p.userId).map((s) => ({ id: s.id, name: s.name })),
      signIns: mine.slice(0, 5).map((e) => signInRow(e, now)),
      passkeys: theirKeys.map((k, i) => ({ id: k.id, name: k.name?.trim() || `Passkey ${i + 1}`, added: k.createdAt ? formatTimestamp(k.createdAt) : null })),
      passkeyLastUsed: used ? relativeTime(used, now) : null,
      sessions: live.find((s) => s.userId === p.userId)?.n ?? 0,
      lastSignInAt: lastGood ? lastGood.at.toISOString() : null,
    };
  });
}

const REMOVED_SHOWN_DAYS = 90;

/** Who can sign in to see one project, newest activity first, then anyone removed from it in the last 90 days. */
export async function loadProjectLogins(studioId: string, projectId: string, now: Date = new Date()): Promise<ClientLoginView[]> {
  const members = await db
    .select({ memberId: projectMembers.id, userId: users.id, name: users.name, email: users.email, phone: projectMembers.phone, invitedAt: projectMembers.createdAt })
    .from(projectMembers)
    .innerJoin(users, eq(projectMembers.userId, users.id))
    .where(and(eq(projectMembers.studioId, studioId), eq(projectMembers.projectId, projectId)));
  const since = new Date(now.getTime() - REMOVED_SHOWN_DAYS * 24 * 60 * 60 * 1000);
  const removals = await db
    .select({ meta: auditLog.meta, at: auditLog.createdAt })
    .from(auditLog)
    .where(and(eq(auditLog.studioId, studioId), eq(auditLog.action, "project.client_removed"), eq(auditLog.targetId, projectId), gt(auditLog.createdAt, since)))
    .orderBy(desc(auditLog.createdAt))
    .limit(50);
  const current = new Set(members.map((m) => m.userId));
  const removedIds = [...new Set(removals.map((r) => r.meta?.clientUserId).filter((id): id is string => typeof id === "string" && !current.has(id)))];
  const removed = removedIds.length ? await db.select({ userId: users.id, name: users.name, email: users.email }).from(users).where(inArray(users.id, removedIds)) : [];

  const views = await describe(studioId, [...members, ...removed.map((r) => ({ ...r, removed: true }))], now);
  const order = { active: 0, invited: 1, removed: 2 } as const;
  return views.sort((a, b) => order[a.status.kind] - order[b.status.kind] || (b.lastSignInAt ?? "").localeCompare(a.lastSignInAt ?? "") || a.name.localeCompare(b.name));
}

/** Every client in the studio, with or without access today. A client with no projects left shows as Removed. */
export async function loadStudioClientLogins(studioId: string, now: Date = new Date()): Promise<ClientLoginView[]> {
  const rows = await db
    .select({ userId: users.id, name: users.name, email: users.email })
    .from(memberships)
    .innerJoin(users, eq(memberships.userId, users.id))
    .where(and(eq(memberships.studioId, studioId), eq(memberships.role, "client")));
  const access = rows.length
    ? await db
        .select({ userId: projectMembers.userId })
        .from(projectMembers)
        .innerJoin(projects, and(eq(projectMembers.projectId, projects.id), eq(projects.studioId, studioId)))
        .where(and(eq(projectMembers.studioId, studioId), inArray(projectMembers.userId, rows.map((r) => r.userId))))
    : [];
  const withAccess = new Set(access.map((a) => a.userId));
  const views = await describe(studioId, rows.map((r) => ({ ...r, removed: !withAccess.has(r.userId) })), now);
  return views.sort((a, b) => a.name.localeCompare(b.name));
}

// ----- Changes, used by the server actions after they have checked who is asking -----

/** A client of this studio by their user id, or null. Team members are never returned. */
export async function findStudioClient(studioId: string, userId: string): Promise<{ userId: string; name: string; email: string } | null> {
  const [row] = await db
    .select({ userId: users.id, name: users.name, email: users.email })
    .from(memberships)
    .innerJoin(users, eq(memberships.userId, users.id))
    .where(and(eq(memberships.studioId, studioId), eq(memberships.userId, userId), eq(memberships.role, "client")))
    .limit(1);
  return row ?? null;
}

/** Ends every signed in device for a person. Returns how many were ended. */
export async function endAllSessions(userId: string): Promise<number> {
  return (await db.delete(sessions).where(eq(sessions.userId, userId)).returning({ id: sessions.id })).length;
}

/** Removes every passkey from a person's account. They can still sign in with an email code. */
export async function removeAllPasskeys(userId: string): Promise<number> {
  return (await db.delete(passkeys).where(eq(passkeys.userId, userId)).returning({ id: passkeys.id })).length;
}

/** Takes away a person's access to every project in this studio. Returns the projects they could see. */
export async function removeStudioAccess(studioId: string, userId: string): Promise<{ id: string; name: string }[]> {
  const rows = await db
    .select({ memberId: projectMembers.id, id: projects.id, name: projects.name })
    .from(projectMembers)
    .innerJoin(projects, and(eq(projectMembers.projectId, projects.id), eq(projects.studioId, studioId)))
    .where(and(eq(projectMembers.studioId, studioId), eq(projectMembers.userId, userId)));
  if (rows.length) await db.delete(projectMembers).where(and(eq(projectMembers.studioId, studioId), inArray(projectMembers.id, rows.map((r) => r.memberId))));
  return rows.map((r) => ({ id: r.id, name: r.name }));
}

/** A person's access to one project in this studio, with the names of every project they can see. */
export async function projectAccessFor(studioId: string, projectId: string, userId: string) {
  const rows = await db
    .select({ projectId: projects.id, projectName: projects.name, name: users.name, email: users.email })
    .from(projectMembers)
    .innerJoin(projects, and(eq(projectMembers.projectId, projects.id), eq(projects.studioId, studioId)))
    .innerJoin(users, eq(projectMembers.userId, users.id))
    .where(and(eq(projectMembers.studioId, studioId), eq(projectMembers.userId, userId)))
    .orderBy(asc(projects.name));
  if (!rows.some((r) => r.projectId === projectId)) return null;
  return { name: rows[0].name, email: rows[0].email, projectNames: rows.map((r) => r.projectName) };
}
