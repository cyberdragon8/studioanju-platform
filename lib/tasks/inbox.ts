import "server-only";
import { and, desc, eq, gte, isNotNull, lt, ne } from "drizzle-orm";
import { db } from "@/lib/db";
import { projects, projectTasks, taskComments, taskMentions, users } from "@/lib/db/schema";
import { formatDate } from "@/lib/format";
import { oneLine, overdueFrom, todayIn, type InboxItem } from "@/lib/inbox/group";
import { safeError } from "@/lib/log/safe-error";

// Task items for one person's inbox: tasks someone else gave them, their tasks that are overdue, and comments
// that name them. Read from records that already exist, like the rest of the inbox. Every query filters on the studio.

const DAY = 24 * 60 * 60 * 1000;

export async function taskInboxItems(studioId: string, userId: string, limit: number, now: Date): Promise<InboxItem[]> {
  const today = todayIn(now);
  const recent = new Date(now.getTime() - 30 * DAY);
  const open = and(eq(projectTasks.studioId, studioId), eq(projectTasks.ownerUserId, userId), eq(projectTasks.done, false));
  const fields = { id: projectTasks.id, title: projectTasks.title, dueDate: projectTasks.dueDate, projectId: projects.id, projectName: projects.name };
  try {
    const [assigned, overdue, mentions] = await Promise.all([
      db
        .select({ ...fields, at: projectTasks.assignedAt, by: users.name })
        .from(projectTasks)
        .innerJoin(projects, and(eq(projectTasks.projectId, projects.id), eq(projects.studioId, studioId)))
        .innerJoin(users, eq(projectTasks.assignedBy, users.id))
        .where(and(open, isNotNull(projectTasks.assignedAt), gte(projectTasks.assignedAt, recent), ne(projectTasks.assignedBy, userId)))
        .orderBy(desc(projectTasks.assignedAt))
        .limit(limit),
      db
        .select(fields)
        .from(projectTasks)
        .innerJoin(projects, and(eq(projectTasks.projectId, projects.id), eq(projects.studioId, studioId)))
        .where(and(open, isNotNull(projectTasks.dueDate), lt(projectTasks.dueDate, today)))
        .orderBy(desc(projectTasks.dueDate))
        .limit(limit),
      db
        .select({ id: taskMentions.id, at: taskMentions.createdAt, author: taskComments.authorName, body: taskComments.body, taskId: projectTasks.id, title: projectTasks.title, projectId: projects.id, projectName: projects.name })
        .from(taskMentions)
        .innerJoin(taskComments, eq(taskMentions.commentId, taskComments.id))
        .innerJoin(projectTasks, eq(taskMentions.taskId, projectTasks.id))
        .innerJoin(projects, and(eq(projectTasks.projectId, projects.id), eq(projects.studioId, studioId)))
        .where(and(eq(taskMentions.studioId, studioId), eq(taskMentions.userId, userId), gte(taskMentions.createdAt, recent)))
        .orderBy(desc(taskMentions.createdAt))
        .limit(limit),
    ]);
    const href = (projectId: string, taskId: string) => `/projects/${projectId}/tasks/${taskId}`;
    return [
      ...assigned.map((t): InboxItem => ({ id: `task-assigned:${t.id}`, kind: "task", title: `Task Assigned to You: ${t.title}`, detail: `By ${t.by}${t.dueDate ? `, due ${formatDate(t.dueDate)}` : ", with no due date"}.`, projectName: t.projectName, at: t.at!.toISOString(), href: href(t.projectId, t.id) })),
      ...overdue.map((t): InboxItem => ({ id: `task-overdue:${t.id}`, kind: "task", title: `Task Overdue: ${t.title}`, detail: `It was due ${formatDate(t.dueDate)}.`, projectName: t.projectName, at: overdueFrom(t.dueDate!), href: href(t.projectId, t.id), problem: true })),
      ...mentions.map((m): InboxItem => ({ id: `task-mention:${m.id}`, kind: "task", title: `${m.author} Mentioned You`, detail: `On the task ${m.title}: "${oneLine(m.body, 100)}"`, projectName: m.projectName, at: m.at.toISOString(), href: `${href(m.projectId, m.taskId)}#comments` })),
    ];
  } catch (error) {
    // The rest of the inbox still loads.
    console.error("Task inbox items failed", safeError(error));
    return [];
  }
}
