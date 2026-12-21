import "server-only";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { presentations, projectMembers, projects, users } from "@/lib/db/schema";
import { sendEmail } from "@/lib/email";
import { clientActivityNoticeEmail, presentationEmail } from "@/lib/email/templates";
import { configuredOrigin } from "@/lib/net/app-origin";
import { sendSms } from "@/lib/sms";
import { safeError } from "@/lib/log/safe-error";

// The address links in messages point to. Always the configured address, never one taken from the request.
export async function appOrigin() {
  return configuredOrigin();
}


export async function listMembers(studioId: string, projectId: string) {
  return db
    .select({ id: projectMembers.id, userId: users.id, name: users.name, email: users.email, phone: projectMembers.phone, createdAt: projectMembers.createdAt })
    .from(projectMembers)
    .innerJoin(users, eq(projectMembers.userId, users.id))
    .where(and(eq(projectMembers.studioId, studioId), eq(projectMembers.projectId, projectId)));
}

// Tells invited clients a presentation is ready, by email and, where a mobile is on file, by text.
// A failed message never undoes the action that triggered it.
export async function notifyClients(input: { studioId: string; studioName: string; projectId: string; presentationTitle: string; origin: string; reminder?: boolean; only?: { name: string; email: string; phone: string | null }[] }) {
  const members = input.only ?? (await listMembers(input.studioId, input.projectId));
  const link = `${input.origin}/sign-in`;
  let sent = 0;
  for (const member of members) {
    try {
      // The first notice is part of the service. A reminder is optional: it carries an unsubscribe link and is
      // skipped for anyone who has turned reminders off.
      const result = await sendEmail({
        kind: input.reminder ? "presentation_reminder" : "presentation_ready",
        studioId: input.studioId,
        fromName: input.studioName,
        to: member.email,
        project: { studioId: input.studioId, projectId: input.projectId },
        ...presentationEmail({ name: member.name, studioName: input.studioName, title: input.presentationTitle, link, reminder: input.reminder }),
      });
      if (result.ok) sent++;
    } catch (error) {
      console.error("Client notice email failed", safeError(error));
    }
    await sendSms({
      kind: input.reminder ? "presentation_reminder" : "presentation_ready",
      studioId: input.studioId,
      studioName: input.studioName,
      to: member.phone,
      content: `${input.reminder ? "A reminder that " : ""}"${input.presentationTitle}" is ready for you to view. Sign in with your email at ${link}`,
      projectId: input.projectId,
    });
  }
  return sent;
}

// Tells the designer who made the presentation that a client has commented or decided.
export async function notifyDesigner(input: { presentationId: string; viewerName: string; what: string; detail: string | null; origin: string }) {
  try {
    const [row] = await db
      .select({ studioId: presentations.studioId, title: presentations.title, projectId: presentations.projectId, projectName: projects.name, email: users.email, name: users.name })
      .from(presentations)
      .innerJoin(projects, eq(presentations.projectId, projects.id))
      .innerJoin(users, eq(presentations.createdBy, users.id))
      .where(eq(presentations.id, input.presentationId))
      .limit(1);
    if (!row) return;
    const link = `${input.origin}/projects/${row.projectId}/presentations/${input.presentationId}`;
    await sendEmail({
      kind: "client_activity_notice",
      studioId: row.studioId,
      related: { type: "presentation", id: input.presentationId },
      to: row.email,
      ...clientActivityNoticeEmail({ viewerName: input.viewerName, what: input.what, detail: input.detail, title: row.title, projectName: row.projectName, link }),
    });
  } catch (error) {
    console.error("Designer notice failed", safeError(error));
  }
}
