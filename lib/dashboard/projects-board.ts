import "server-only";
import { and, asc, eq, gte, inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { projectTasks, users } from "@/lib/db/schema";
import { studioProjects } from "@/lib/reports/data";
import { installingIds } from "@/lib/projects/installation";
import type { BoardProject } from "./board";

// The rows behind the dashboard's Projects section. Starts from the same studio project list the dashboard figures
// use, then adds who runs each project and its next open task. Every query is scoped to the studio.

export async function projectsBoard(studioId: string, today: string): Promise<BoardProject[]> {
  const running = (await studioProjects(studioId)).filter((p) => p.stage !== "complete");
  if (!running.length) return [];
  const ids = running.map((p) => p.id);
  // The person who runs a project: whoever it is assigned to, or whoever made it when nobody is.
  const runnerIds = [...new Set(running.flatMap((p) => (p.assignedTo ?? p.createdBy ? [(p.assignedTo ?? p.createdBy) as string] : [])))];
  const [people, tasks, arrived] = await Promise.all([
    runnerIds.length ? db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, runnerIds)) : [],
    db
      .selectDistinctOn([projectTasks.projectId], { projectId: projectTasks.projectId, title: projectTasks.title, dueDate: projectTasks.dueDate })
      .from(projectTasks)
      .where(and(eq(projectTasks.studioId, studioId), inArray(projectTasks.projectId, ids), eq(projectTasks.done, false), gte(projectTasks.dueDate, today)))
      .orderBy(projectTasks.projectId, asc(projectTasks.dueDate)),
    installingIds(studioId, running),
  ]);
  const names = new Map(people.map((u) => [u.id, u.name]));
  return running.map((p) => {
    const task = tasks.find((t) => t.projectId === p.id);
    const runner = p.assignedTo ?? p.createdBy;
    return {
      id: p.id,
      name: p.name,
      stage: p.stage,
      arrived: arrived.has(p.id),
      clientName: p.clientName,
      targetDate: p.targetDate,
      designer: runner ? (names.get(runner) ?? null) : null,
      nextTask: task?.dueDate ? { title: task.title, dueDate: task.dueDate } : null,
    };
  });
}
