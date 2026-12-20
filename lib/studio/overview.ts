import "server-only";
import { and, count, desc, eq, gte, inArray, ne } from "drizzle-orm";
import { db } from "@/lib/db";
import { clients, inspirationItems, presentations, projects, renders, rooms, roomSchemes } from "@/lib/db/schema";
import { notPractice, notPracticeProject } from "@/lib/learn/practice";
import { installingIds } from "@/lib/projects/installation";

// What the studio dashboard shows: the projects in progress with a picture for each.
// Every query is scoped to the studio.

export type ProjectCard = { id: string; name: string; clientName: string | null; stage: string; budgetCents: number | null; rooms: number; cover: string | null; updatedAt: Date; arrived: boolean };

export async function studioOverview(studioId: string) {
  const projectRows = await db
    .select({ id: projects.id, name: projects.name, stage: projects.stage, budgetCents: projects.budgetCents, updatedAt: projects.updatedAt, clientName: clients.name })
    .from(projects)
    .leftJoin(clients, eq(projects.clientId, clients.id))
    .where(and(eq(projects.studioId, studioId), ne(projects.stage, "complete"), notPractice()))
    .orderBy(desc(projects.updatedAt))
    .limit(6);
  const ids = projectRows.map((p) => p.id);

  const [roomCounts, latestRenders, latestInspiration, arrived] = await Promise.all([
    ids.length ? db.select({ projectId: rooms.projectId, n: count() }).from(rooms).where(and(eq(rooms.studioId, studioId), inArray(rooms.projectId, ids))).groupBy(rooms.projectId) : [],
    ids.length
      ? db
          .selectDistinctOn([renders.projectId], { projectId: renders.projectId, id: renders.id })
          .from(renders)
          .where(and(eq(renders.studioId, studioId), inArray(renders.projectId, ids), eq(renders.status, "ready")))
          .orderBy(renders.projectId, desc(renders.createdAt))
      : [],
    ids.length
      ? db
          .selectDistinctOn([inspirationItems.projectId], { projectId: inspirationItems.projectId, id: inspirationItems.id })
          .from(inspirationItems)
          .where(and(eq(inspirationItems.studioId, studioId), inArray(inspirationItems.projectId, ids)))
          .orderBy(inspirationItems.projectId, desc(inspirationItems.createdAt))
      : [],
    installingIds(studioId, projectRows),
  ]);

  const cards: ProjectCard[] = projectRows.map((p) => {
    const render = latestRenders.find((r) => r.projectId === p.id);
    const pin = latestInspiration.find((i) => i.projectId === p.id);
    return {
      id: p.id,
      name: p.name,
      clientName: p.clientName,
      stage: p.stage,
      budgetCents: p.budgetCents,
      rooms: roomCounts.find((r) => r.projectId === p.id)?.n ?? 0,
      cover: render ? `/api/renders/${render.id}/image` : pin ? `/api/inspiration/${pin.id}/image` : null,
      updatedAt: p.updatedAt,
      arrived: arrived.has(p.id),
    };
  });

  const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const [[inProgress], [chosen], [published], [rendersThisWeek]] = await Promise.all([
    db.select({ n: count() }).from(projects).where(and(eq(projects.studioId, studioId), ne(projects.stage, "complete"), notPractice())),
    db.select({ n: count() }).from(roomSchemes).where(and(eq(roomSchemes.studioId, studioId), eq(roomSchemes.status, "chosen"), notPracticeProject(roomSchemes.projectId))),
    db.select({ n: count() }).from(presentations).where(and(eq(presentations.studioId, studioId), eq(presentations.status, "published"), notPracticeProject(presentations.projectId))),
    db.select({ n: count() }).from(renders).where(and(eq(renders.studioId, studioId), eq(renders.status, "ready"), gte(renders.createdAt, weekAgo), notPracticeProject(renders.projectId))),
  ]);
  return { projects: cards, figures: { inProgress: inProgress.n, chosenSchemes: chosen.n, published: published.n, rendersThisWeek: rendersThisWeek.n } };
}
