"use server";

import { and, asc, desc, eq, ilike, or, sql } from "drizzle-orm";
import { z } from "zod";
import { articlesFor } from "@/content/help/registry";
import { can } from "@/lib/auth/permissions";
import { getContext } from "@/lib/auth/session";
import { productTypeName } from "@/lib/catalogue/product-types";
import { smartSearch } from "@/lib/catalogue/search";
import { productImageSrc } from "@/lib/catalogue/upsert";
import { db } from "@/lib/db";
import { listConversations, getConversation } from "@/lib/assistant/conversations";
import { clients, documents, leads, mailThreads, projects, projectTasks, rooms, suppliers } from "@/lib/db/schema";
import { formatSupplierPrice } from "@/lib/pricing/poa";

export type PaletteResults = {
  projects: { id: string; name: string; detail: string | null }[];
  rooms: { id: string; name: string; projectId: string; projectName: string }[];
  clients: { id: string; name: string }[];
  suppliers: { id: string; name: string }[];
  help: { slug: string; title: string; summary: string }[];
  products: { id: string; name: string; detail: string; price: string | null; image: string | null }[];
  leads: { id: string; name: string; detail: string | null }[];
  documents: { id: string; name: string; projectId: string; projectName: string }[];
  emails: { id: string; subject: string; projectId: string | null; projectName: string | null }[];
  tasks: { id: string; title: string; projectId: string; projectName: string; done: boolean }[];
};

const empty: PaletteResults = { projects: [], rooms: [], clients: [], suppliers: [], help: [], products: [], leads: [], documents: [], emails: [], tasks: [] };
const like = (term: string) => `%${term.replace(/[%_\\]/g, "\\$&")}%`;

// The name of the project a page belongs to, so the assistant's example questions can name it. Studio users only.
export async function paletteProjectName(input: unknown): Promise<string | null> {
  const ctx = await getContext();
  if (!ctx || !z.uuid().safeParse(input).success) return null;
  if (!can({ platformRole: ctx.user.platformRole, role: ctx.role }, "projects.manage")) return null;
  const [row] = await db
    .select({ name: projects.name })
    .from(projects)
    .where(and(eq(projects.studioId, ctx.studio.id), eq(projects.id, input as string)))
    .limit(1);
  return row?.name ?? null;
}

// One search for the command palette: projects, rooms, clients, suppliers, help and products.
// Studio users only. Clients never reach the palette, and get nothing back if they call this.
export async function paletteSearch(input: unknown): Promise<PaletteResults> {
  const ctx = await getContext();
  if (!ctx || typeof input !== "string") return empty;
  const actor = { platformRole: ctx.user.platformRole, role: ctx.role };
  if (!can(actor, "projects.manage")) return empty;
  const q = input.replace(/\s+/g, " ").trim().slice(0, 100);
  if (q.length < 2) return empty;
  const studioId = ctx.studio.id;
  const term = like(q);
  const words = q.toLowerCase().split(" ");
  const canCatalogue = can(actor, "suppliers.manage");

  const [projectRows, roomRows, clientRows, supplierRows, productResult, leadRows, documentRows, emailRows, taskRows] = await Promise.all([
    db
      .select({ id: projects.id, name: projects.name, clientName: clients.name })
      .from(projects)
      .leftJoin(clients, eq(projects.clientId, clients.id))
      .where(and(eq(projects.studioId, studioId), or(ilike(projects.name, term), ilike(clients.name, term), ilike(projects.siteAddress, term))))
      .orderBy(desc(projects.updatedAt))
      .limit(5),
    db
      .select({ id: rooms.id, name: rooms.name, projectId: projects.id, projectName: projects.name })
      .from(rooms)
      .innerJoin(projects, eq(rooms.projectId, projects.id))
      .where(and(eq(rooms.studioId, studioId), or(ilike(rooms.name, term), ilike(projects.name, term))))
      .orderBy(desc(projects.updatedAt), asc(rooms.sortOrder))
      .limit(5),
    db
      .select({ id: clients.id, name: clients.name })
      .from(clients)
      .where(and(eq(clients.studioId, studioId), or(ilike(clients.name, term), ilike(clients.email, term))))
      .orderBy(asc(clients.name))
      .limit(4),
    canCatalogue
      ? db
          .select({ id: suppliers.id, name: suppliers.name })
          .from(suppliers)
          .where(and(eq(suppliers.studioId, studioId), ilike(suppliers.name, term)))
          .orderBy(asc(suppliers.name))
          .limit(4)
      : Promise.resolve([]),
    canCatalogue ? smartSearch(studioId, { q }, 6).catch(() => null) : Promise.resolve(null),
    db
      .select({ id: leads.id, name: leads.clientName, source: leads.source, status: leads.status })
      .from(leads)
      .where(and(eq(leads.studioId, studioId), or(ilike(leads.clientName, term), ilike(leads.contactName, term), ilike(leads.email, term))))
      .orderBy(desc(leads.updatedAt))
      .limit(3),
    db
      .select({ id: documents.id, name: documents.filename, projectId: projects.id, projectName: projects.name })
      .from(documents)
      .innerJoin(projects, eq(documents.projectId, projects.id))
      .where(and(eq(documents.studioId, studioId), ilike(documents.filename, term)))
      .orderBy(desc(documents.createdAt))
      .limit(3),
    db
      .select({ id: mailThreads.id, subject: mailThreads.subject, projectId: mailThreads.projectId, projectName: projects.name })
      .from(mailThreads)
      .leftJoin(projects, eq(mailThreads.projectId, projects.id))
      .where(and(eq(mailThreads.studioId, studioId), eq(mailThreads.system, false), ilike(mailThreads.subject, term)))
      .orderBy(desc(mailThreads.lastMessageAt))
      .limit(3),
    db
      .select({ id: projectTasks.id, title: projectTasks.title, projectId: projects.id, projectName: projects.name, done: projectTasks.done })
      .from(projectTasks)
      .innerJoin(projects, eq(projectTasks.projectId, projects.id))
      .where(and(eq(projectTasks.studioId, studioId), ilike(projectTasks.title, term)))
      .orderBy(asc(projectTasks.done), desc(projectTasks.updatedAt))
      .limit(4),
  ]);

  const help = articlesFor(ctx.role)
    .filter((a) => {
      const text = `${a.title} ${a.summary} ${a.keywords.join(" ")}`.toLowerCase();
      return words.every((w) => text.includes(w));
    })
    .slice(0, 4)
    .map(({ slug, title, summary }) => ({ slug, title, summary }));

  return {
    projects: projectRows.map((p) => ({ id: p.id, name: p.name, detail: p.clientName })),
    rooms: roomRows,
    clients: clientRows,
    leads: leadRows.map((l) => ({ id: l.id, name: l.name, detail: [l.source === "website" ? "Website enquiry" : null, l.status.replace(/_/g, " ")].filter(Boolean).join(", ") || null })),
    documents: documentRows,
    emails: emailRows,
    tasks: taskRows,
    suppliers: supplierRows,
    help,
    products: (productResult?.rows ?? []).map((p) => ({
      id: p.id,
      name: p.name,
      detail: [p.supplierName, p.productType ? productTypeName(p.productType) : p.category].filter(Boolean).join(", "),
      price: formatSupplierPrice(p.minRetailCents),
      image: productImageSrc(p) ?? null,
    })),
  };
}

export type PaletteRecent = {
  projects: { id: string; name: string; detail: string | null }[];
  conversations: { id: string; title: string; updatedAt: string }[];
};

// What the assistant panel shows before anything is typed: recently worked on projects and the person's own
// recent conversations. Studio users only.
export async function paletteRecent(): Promise<PaletteRecent> {
  const ctx = await getContext();
  if (!ctx || !can({ platformRole: ctx.user.platformRole, role: ctx.role }, "projects.manage")) return { projects: [], conversations: [] };
  const [projectRows, conversations] = await Promise.all([
    db
      .select({ id: projects.id, name: projects.name, clientName: clients.name })
      .from(projects)
      .leftJoin(clients, eq(projects.clientId, clients.id))
      .where(and(eq(projects.studioId, ctx.studio.id), sql`${projects.stage} <> 'complete'`))
      .orderBy(desc(projects.updatedAt))
      .limit(4),
    // Before the conversations table exists the list is simply empty.
    listConversations({ studioId: ctx.studio.id, userId: ctx.user.id }, 5).catch(() => []),
  ]);
  return {
    projects: projectRows.map((p) => ({ id: p.id, name: p.name, detail: p.clientName })),
    conversations: conversations.map((c) => ({ id: c.id, title: c.title, updatedAt: c.updatedAt.toISOString() })),
  };
}

// One of the person's own saved conversations, to reopen in the panel.
export async function paletteConversation(input: unknown): Promise<{ id: string; messages: unknown[] } | null> {
  const ctx = await getContext();
  if (!ctx || typeof input !== "string" || !/^[A-Za-z0-9_-]{6,64}$/.test(input)) return null;
  if (!can({ platformRole: ctx.user.platformRole, role: ctx.role }, "projects.manage")) return null;
  const row = await getConversation({ studioId: ctx.studio.id, userId: ctx.user.id }, input).catch(() => null);
  return row ? { id: row.id, messages: row.messages } : null;
}
