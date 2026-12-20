import "server-only";
import { and, desc, eq, inArray, max, notInArray, or } from "drizzle-orm";
import { db } from "@/lib/db";
import { auditLog, clients, invoices, projectMembers, projects, sessions, users } from "@/lib/db/schema";
import { brisbaneDate } from "@/lib/finance/periods";
import { describeActivity } from "@/lib/projects/activity-text";
import { stageLabel } from "@/lib/validation/projects";
import { clientState, isPracticeClient, latestProject, owedBy, realProjects, suburbOf, totalValue, type ClientInvoice, type ClientProject } from "./summary";

// Everything the Clients page shows: each client with their projects, money, portal access and latest activity,
// and the figures at the top. Learn's Practice Home and its made up client are left out of all of it.

export type ClientRowData = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  address: string | null;
  notes: string | null;
  suburb: string | null;
  state: "active" | "past" | "none";
  projects: { id: string; name: string; stage: string; stageLabel: string; valueCents: number | null }[];
  latest: { stage: string; stageLabel: string } | null;
  valueCents: number;
  money: { invoicedCents: number; paidCents: number; owedCents: number; overdueCents: number } | null;
  owedCents: number;
  portal: { name: string; email: string; lastSeen: string | null }[];
  activity: { id: string; text: string; at: string; href: string | null }[];
  lastActivity: string | null;
};

export type ClientFigures = { clients: number; activeClients: number; activeProjects: number; owedCents: number; overdueCents: number; newThisMonth: number };

const clientActions: Record<string, string> = {
  "client.created": "Client added",
  "client.updated": "Contact details changed",
  "client.portal_invite_sent": "Portal sign in email sent",
};

export async function loadClientsOverview(studioId: string, opts: { canSeeMoney: boolean; today: string }): Promise<{ rows: ClientRowData[]; figures: ClientFigures }> {
  const [clientRows, projectRows] = await Promise.all([
    db.select().from(clients).where(eq(clients.studioId, studioId)),
    db
      .select({ id: projects.id, clientId: projects.clientId, name: projects.name, stage: projects.stage, budgetCents: projects.budgetCents, updatedAt: projects.updatedAt, isPractice: projects.isPractice })
      .from(projects)
      .where(eq(projects.studioId, studioId)),
  ]);

  const byClient = new Map<string, ClientProject[]>();
  for (const p of projectRows) {
    if (!p.clientId) continue;
    const list = byClient.get(p.clientId) ?? [];
    list.push({ id: p.id, name: p.name, stage: p.stage, budgetCents: p.budgetCents, updatedAt: p.updatedAt.toISOString(), isPractice: p.isPractice });
    byClient.set(p.clientId, list);
  }
  const shown = clientRows.filter((c) => !isPracticeClient(byClient.get(c.id) ?? []));
  const projectIds = shown.flatMap((c) => realProjects(byClient.get(c.id) ?? []).map((p) => p.id));
  const clientOf = new Map(shown.flatMap((c) => realProjects(byClient.get(c.id) ?? []).map((p) => [p.id, c.id] as const)));

  const [invoiceRows, memberRows, auditRows] = await Promise.all([
    opts.canSeeMoney && projectIds.length
      ? db
          .select({ projectId: invoices.projectId, totalCents: invoices.totalCents, paidCents: invoices.amountPaidCents, dueDate: invoices.dueDate })
          .from(invoices)
          .where(and(eq(invoices.studioId, studioId), inArray(invoices.projectId, projectIds), notInArray(invoices.status, ["draft", "voided"])))
      : Promise.resolve([] as ClientInvoice[]),
    projectIds.length
      ? db
          .select({ projectId: projectMembers.projectId, name: users.name, email: users.email, lastSeen: max(sessions.updatedAt) })
          .from(projectMembers)
          .innerJoin(users, eq(projectMembers.userId, users.id))
          .leftJoin(sessions, eq(sessions.userId, users.id))
          .where(and(eq(projectMembers.studioId, studioId), inArray(projectMembers.projectId, projectIds)))
          .groupBy(projectMembers.projectId, users.name, users.email)
      : Promise.resolve([]),
    shown.length
      ? db
          .select({ id: auditLog.id, action: auditLog.action, targetType: auditLog.targetType, targetId: auditLog.targetId, meta: auditLog.meta, createdAt: auditLog.createdAt, actor: users.name })
          .from(auditLog)
          .leftJoin(users, eq(auditLog.userId, users.id))
          .where(
            and(
              eq(auditLog.studioId, studioId),
              or(
                and(eq(auditLog.targetType, "client"), inArray(auditLog.targetId, shown.map((c) => c.id))),
                projectIds.length ? and(eq(auditLog.targetType, "project"), inArray(auditLog.targetId, projectIds)) : undefined,
              ),
            ),
          )
          .orderBy(desc(auditLog.createdAt))
          .limit(600)
      : Promise.resolve([]),
  ]);

  const activityOf = new Map<string, ClientRowData["activity"]>();
  for (const a of auditRows) {
    const clientId = a.targetType === "client" ? a.targetId : a.targetId ? clientOf.get(a.targetId) : undefined;
    if (!clientId) continue;
    const list = activityOf.get(clientId) ?? [];
    if (list.length >= 5) continue;
    if (a.targetType === "client") {
      const text = clientActions[a.action];
      if (text) list.push({ id: a.id, text, at: a.createdAt.toISOString(), href: null });
    } else if (a.targetId) {
      const item = describeActivity(a, { projectId: a.targetId, rooms: [], labels: {}, canSeeCosts: opts.canSeeMoney });
      list.push({ id: a.id, text: item.text, at: a.createdAt.toISOString(), href: item.href });
    }
    activityOf.set(clientId, list);
  }

  const rows: ClientRowData[] = shown.map((c) => {
    const list = realProjects(byClient.get(c.id) ?? []);
    const ids = new Set(list.map((p) => p.id));
    const latest = latestProject(list);
    const money = opts.canSeeMoney ? owedBy(invoiceRows.filter((i) => ids.has(i.projectId)), opts.today) : null;
    const portal = new Map<string, ClientRowData["portal"][number]>();
    for (const m of memberRows) if (ids.has(m.projectId)) portal.set(m.email, { name: m.name, email: m.email, lastSeen: m.lastSeen ? new Date(m.lastSeen).toISOString() : null });
    const activity = activityOf.get(c.id) ?? [];
    const times = [c.updatedAt.toISOString(), ...list.map((p) => p.updatedAt), ...activity.map((a) => a.at)].sort();
    return {
      id: c.id,
      name: c.name,
      email: c.email,
      phone: c.phone,
      address: c.address,
      notes: c.notes,
      suburb: suburbOf(c.address),
      state: clientState(list),
      projects: [...list].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map((p) => ({ id: p.id, name: p.name, stage: p.stage, stageLabel: stageLabel(p.stage), valueCents: p.budgetCents })),
      latest: latest ? { stage: latest.stage, stageLabel: stageLabel(latest.stage) } : null,
      valueCents: totalValue(list),
      money: money ? { invoicedCents: money.invoicedCents, paidCents: money.paidCents, owedCents: money.owedCents, overdueCents: money.overdueCents } : null,
      owedCents: money?.owedCents ?? 0,
      portal: [...portal.values()],
      activity,
      lastActivity: times.at(-1) ?? null,
    };
  });

  const monthStart = `${opts.today.slice(0, 7)}-01`;
  const figures: ClientFigures = {
    clients: rows.length,
    activeClients: rows.filter((r) => r.state === "active").length,
    activeProjects: rows.reduce((n, r) => n + r.projects.filter((p) => p.stage !== "complete").length, 0),
    owedCents: rows.reduce((n, r) => n + (r.money?.owedCents ?? 0), 0),
    overdueCents: rows.reduce((n, r) => n + (r.money?.overdueCents ?? 0), 0),
    newThisMonth: shown.filter((c) => brisbaneDate(c.createdAt) >= monthStart).length,
  };
  return { rows, figures };
}

/** One client's latest activity, for the client page: the same lines the Clients list shows, newest first. */
export async function loadClientActivity(studioId: string, clientId: string, projectIds: string[], opts: { canSeeMoney: boolean; limit?: number }): Promise<ClientRowData["activity"]> {
  const limit = opts.limit ?? 6;
  const rows = await db
    .select({ id: auditLog.id, action: auditLog.action, targetType: auditLog.targetType, targetId: auditLog.targetId, meta: auditLog.meta, createdAt: auditLog.createdAt, actor: users.name })
    .from(auditLog)
    .leftJoin(users, eq(auditLog.userId, users.id))
    .where(
      and(
        eq(auditLog.studioId, studioId),
        or(and(eq(auditLog.targetType, "client"), eq(auditLog.targetId, clientId)), projectIds.length ? and(eq(auditLog.targetType, "project"), inArray(auditLog.targetId, projectIds)) : undefined),
      ),
    )
    .orderBy(desc(auditLog.createdAt))
    .limit(limit * 4);
  const out: ClientRowData["activity"] = [];
  for (const a of rows) {
    if (out.length >= limit) break;
    if (a.targetType === "client") {
      const text = clientActions[a.action];
      if (text) out.push({ id: a.id, text, at: a.createdAt.toISOString(), href: null });
    } else if (a.targetId) {
      const item = describeActivity(a, { projectId: a.targetId, rooms: [], labels: {}, canSeeCosts: opts.canSeeMoney });
      out.push({ id: a.id, text: item.text, at: a.createdAt.toISOString(), href: item.href });
    }
  }
  return out;
}
