import "server-only";
import { and, asc, count, desc, eq, inArray, isNull, or } from "drizzle-orm";
import { can } from "@/lib/auth/permissions";
import type { StudioContext } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { memberships, presentations, projectMembers, projectMessages, projects, users } from "@/lib/db/schema";
import { sendEmail } from "@/lib/email";
import { clientMessageNoticeEmail, portalMessageEmail } from "@/lib/email/templates";
import { listMembers } from "@/lib/presentations/notify";
import type { MessageSide } from "./unread";
import { safeError } from "@/lib/log/safe-error";

export type ThreadMessage = { id: string; authorName: string; fromStudio: boolean; body: string; at: string; unread: boolean };

const isStudio = (ctx: StudioContext) => ctx.role !== "client" && can({ platformRole: ctx.user.platformRole, role: ctx.role }, "projects.manage");

/** The projects a signed-in client has been invited to in their studio, most recently changed first. */
export async function clientProjects(ctx: StudioContext) {
  if (ctx.role !== "client") return [];
  return db
    .select({ id: projects.id, name: projects.name, stage: projects.stage, targetDate: projects.targetDate, createdBy: projects.createdBy })
    .from(projectMembers)
    .innerJoin(projects, and(eq(projectMembers.projectId, projects.id), eq(projects.studioId, ctx.studio.id)))
    .where(and(eq(projectMembers.studioId, ctx.studio.id), eq(projectMembers.userId, ctx.user.id)))
    .orderBy(desc(projects.updatedAt));
}

/**
 * Which side of a project's thread the signed-in person is on, or null when they may not see it. Clients must be
 * invited to the project. Studio admins and designers must belong to the studio that owns it.
 */
export async function threadSide(ctx: StudioContext, projectId: string): Promise<MessageSide | null> {
  if (!/^[0-9a-f-]{36}$/.test(projectId)) return null;
  if (ctx.role === "client") {
    const [member] = await db
      .select({ id: projectMembers.id })
      .from(projectMembers)
      .innerJoin(projects, and(eq(projectMembers.projectId, projects.id), eq(projects.studioId, ctx.studio.id)))
      .where(and(eq(projectMembers.studioId, ctx.studio.id), eq(projectMembers.projectId, projectId), eq(projectMembers.userId, ctx.user.id)))
      .limit(1);
    return member ? "client" : null;
  }
  if (!isStudio(ctx)) return null;
  const [project] = await db.select({ id: projects.id }).from(projects).where(and(eq(projects.studioId, ctx.studio.id), eq(projects.id, projectId))).limit(1);
  return project ? "studio" : null;
}

/** The latest messages in a project's thread, oldest first, marked unread for the side looking at them. */
export async function loadThread(studioId: string, projectId: string, side: MessageSide, limit = 200): Promise<{ messages: ThreadMessage[]; total: number }> {
  const [rows, [{ total }]] = await Promise.all([
    db
      .select()
      .from(projectMessages)
      .where(and(eq(projectMessages.studioId, studioId), eq(projectMessages.projectId, projectId)))
      .orderBy(desc(projectMessages.createdAt))
      .limit(limit),
    db
      .select({ total: count() })
      .from(projectMessages)
      .where(and(eq(projectMessages.studioId, studioId), eq(projectMessages.projectId, projectId))),
  ]);
  const messages = rows.reverse().map((m) => ({
    id: m.id,
    authorName: m.authorName,
    fromStudio: m.fromStudio,
    body: m.body,
    at: m.createdAt.toISOString(),
    unread: side === "client" ? m.fromStudio && !m.readByClientAt : !m.fromStudio && !m.readByStudioAt,
  }));
  return { messages, total };
}

/** Unread messages for one side, per project, across the given projects. */
export async function unreadCounts(studioId: string, projectIds: string[], side: MessageSide): Promise<Map<string, number>> {
  if (!projectIds.length) return new Map();
  const rows = await db
    .select({ projectId: projectMessages.projectId, n: count() })
    .from(projectMessages)
    .where(
      and(
        eq(projectMessages.studioId, studioId),
        inArray(projectMessages.projectId, projectIds),
        side === "client" ? and(eq(projectMessages.fromStudio, true), isNull(projectMessages.readByClientAt)) : and(eq(projectMessages.fromStudio, false), isNull(projectMessages.readByStudioAt)),
      ),
    )
    .groupBy(projectMessages.projectId);
  return new Map(rows.map((r) => [r.projectId, Number(r.n)]));
}

/** Marks everything the other side wrote in a thread as read by this side. */
export async function markThreadRead(studioId: string, projectId: string, side: MessageSide) {
  const now = new Date();
  if (side === "client") {
    await db
      .update(projectMessages)
      .set({ readByClientAt: now })
      .where(and(eq(projectMessages.studioId, studioId), eq(projectMessages.projectId, projectId), eq(projectMessages.fromStudio, true), isNull(projectMessages.readByClientAt)));
  } else {
    await db
      .update(projectMessages)
      .set({ readByStudioAt: now })
      .where(and(eq(projectMessages.studioId, studioId), eq(projectMessages.projectId, projectId), eq(projectMessages.fromStudio, false), isNull(projectMessages.readByStudioAt)));
  }
}

export async function insertMessage(ctx: StudioContext, projectId: string, side: MessageSide, body: string) {
  const now = new Date();
  const [row] = await db
    .insert(projectMessages)
    .values({
      studioId: ctx.studio.id,
      projectId,
      authorUserId: ctx.user.id,
      authorName: ctx.user.name,
      fromStudio: side === "studio",
      body,
      readByClientAt: side === "client" ? now : null,
      readByStudioAt: side === "studio" ? now : null,
    })
    .returning({ id: projectMessages.id });
  return row;
}

/**
 * The designers looking after a project: whoever created it or any of its presentations, if they are still a
 * studio admin or designer in the studio. When none can be found, every studio admin is told instead, so a
 * client's message never goes unseen.
 */
export async function projectDesigners(studioId: string, projectId: string): Promise<{ userId: string; name: string; email: string }[]> {
  const [creators, presenters] = await Promise.all([
    db.select({ userId: projects.createdBy }).from(projects).where(and(eq(projects.studioId, studioId), eq(projects.id, projectId))),
    db.select({ userId: presentations.createdBy }).from(presentations).where(and(eq(presentations.studioId, studioId), eq(presentations.projectId, projectId))),
  ]);
  const ids = [...new Set([...creators, ...presenters].flatMap((r) => (r.userId ? [r.userId] : [])))];
  const staff = (where: ReturnType<typeof and>) =>
    db
      .select({ userId: users.id, name: users.name, email: users.email })
      .from(memberships)
      .innerJoin(users, eq(memberships.userId, users.id))
      .where(where)
      .orderBy(asc(memberships.createdAt));
  const found = ids.length ? await staff(and(eq(memberships.studioId, studioId), inArray(memberships.userId, ids), or(eq(memberships.role, "designer"), eq(memberships.role, "studio_admin")))) : [];
  if (found.length) return found;
  return staff(and(eq(memberships.studioId, studioId), eq(memberships.role, "studio_admin")));
}

/** Emails the project's designers that a client has written. A failed email never undoes the message. */
export async function emailDesigners(input: { studioId: string; studioName: string; projectId: string; projectName: string; clientName: string; body: string; origin: string }) {
  const link = `${input.origin}/projects/${input.projectId}/messages`;
  for (const designer of await projectDesigners(input.studioId, input.projectId)) {
    try {
      await sendEmail({
        kind: "client_message_notice",
        studioId: input.studioId,
        to: designer.email,
        ...clientMessageNoticeEmail({ clientName: input.clientName, projectName: input.projectName, body: input.body, link }),
      });
    } catch (error) {
      console.error("Message notice to designer failed", safeError(error));
    }
  }
}

/** Emails the project's invited clients that the studio has replied, with a link to sign in and read it. */
export async function emailClients(input: { studioId: string; studioName: string; projectId: string; projectName: string; authorName: string; body: string; origin: string }) {
  const link = `${input.origin}/messages?project=${input.projectId}`;
  for (const member of await listMembers(input.studioId, input.projectId)) {
    try {
      await sendEmail({
        kind: "portal_message",
        studioId: input.studioId,
        fromName: input.studioName,
        to: member.email,
        project: { studioId: input.studioId, projectId: input.projectId },
        ...portalMessageEmail({ name: member.name, studioName: input.studioName, authorName: input.authorName, projectName: input.projectName, body: input.body, link }),
      });
    } catch (error) {
      console.error("Message notice to client failed", safeError(error));
    }
  }
}
