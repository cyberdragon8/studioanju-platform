"use server";

import { reindexSoon } from "@/lib/knowledge/sync";
import { and, eq, inArray, max } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { generateProposal } from "@/lib/ai/generate-proposal";
import { can } from "@/lib/auth/permissions";
import { requirePermission, type StudioContext } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { audit } from "@/lib/db/audit";
import { clients, documents, projects, proposals, rooms } from "@/lib/db/schema";
import { marginGate } from "@/lib/finance/margin-guard";
import { jobs } from "@/lib/jobs/start";
import { ensureProjectSchedule, syncTargetMilestone } from "@/lib/planning/server";
import { formatMoney, parseMoney } from "@/lib/pricing/money";
import { getClient, getDocument, getProject, getProposal, getRoom, listRooms } from "@/lib/projects/queries";
import { copyName } from "@/lib/projects/rooms-table";
import { isPhase, stageForPhase } from "@/lib/projects/steps";
import { signatureLocked } from "@/lib/signatures/queries";
import { projectPrefix } from "@/lib/storage";
import {
  blank,
  draftSchema,
  importTextSchema,
  metresToMm,
  percentToBps,
  projectSchema,
  proposalContentSchema,
  proposalNotesSchema,
  registerUploadSchema,
  roomSchema,
  stageSchema,
  type RoomInput,
} from "@/lib/validation/projects";
import { safeError } from "@/lib/log/safe-error";

const invalid = (error: z.ZodError) => ({ ok: false as const, fieldErrors: z.flattenError(error).fieldErrors as Record<string, string[] | undefined> });
const gone = (what: string) => ({ ok: false as const, formError: `That ${what} no longer exists.` });
const id = z.uuid();

const actor = (ctx: StudioContext) => ({ platformRole: ctx.user.platformRole, role: ctx.role });
const log = (ctx: StudioContext, action: string, targetType: string, targetId: string, meta?: Record<string, unknown>) =>
  audit({ studioId: ctx.studio.id, userId: ctx.user.id, action, targetType, targetId, meta });
const touch = (ctx: StudioContext, projectId: string) =>
  db.update(projects).set({ updatedAt: new Date() }).where(and(eq(projects.studioId, ctx.studio.id), eq(projects.id, projectId)));

const roomValues = (d: RoomInput) => ({
  name: d.name,
  type: blank(d.type),
  lengthMm: metresToMm(d.length),
  widthMm: metresToMm(d.width),
  heightMm: metresToMm(d.height),
  budgetCents: parseMoney(d.budget),
  notes: blank(d.notes),
});

async function findOrCreateClient(ctx: StudioContext, name: string, extra: { email?: string | null; phone?: string | null } = {}) {
  const existing = await db
    .select({ id: clients.id })
    .from(clients)
    .where(and(eq(clients.studioId, ctx.studio.id), eq(clients.name, name)))
    .limit(1);
  if (existing[0]) return existing[0].id;
  const [row] = await db.insert(clients).values({ studioId: ctx.studio.id, name, email: extra.email, phone: extra.phone }).returning({ id: clients.id });
  await log(ctx, "client.created", "client", row.id);
  return row.id;
}

export async function saveProject(projectId: string | null, input: unknown, marginAck?: unknown) {
  const ctx = await requirePermission("projects.manage");
  const parsed = projectSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const d = parsed.data;

  let clientId: string | null = null;
  if (d.clientId === "new") clientId = await findOrCreateClient(ctx, d.newClientName);
  else if (d.clientId) {
    if (!id.safeParse(d.clientId).success || !(await getClient(ctx.studio.id, d.clientId))) return { ok: false as const, fieldErrors: { clientId: ["Choose a client from the list"] } };
    clientId = d.clientId;
  }

  const values = {
    name: d.name,
    clientId,
    siteAddress: blank(d.siteAddress),
    budgetCents: parseMoney(d.budget),
    gstInclusive: d.gstInclusive,
    startDate: blank(d.startDate),
    targetDate: blank(d.targetDate),
    brief: blank(d.brief),
    scope: blank(d.scope),
    constraints: blank(d.constraints),
    // Only people who manage margin policy can change the target margin or how client prices are set.
    ...(can(actor(ctx), "studio.manage_pricing_policy")
      ? { targetMarginBps: percentToBps(d.targetMargin), sellPolicy: d.sellPolicy, sellAdjustBps: d.sellPolicy === "retail" ? 0 : percentToBps(d.sellAdjust) }
      : {}),
  };

  if (projectId) {
    // Changing how client prices are set, such as a discount off retail, reprices every item. The margin is checked
    // as the project would stand under the new pricing.
    if ("sellPolicy" in values && id.safeParse(projectId).success) {
      const [current] = await db.select({ sellPolicy: projects.sellPolicy, sellAdjustBps: projects.sellAdjustBps, targetMarginBps: projects.targetMarginBps }).from(projects).where(and(eq(projects.studioId, ctx.studio.id), eq(projects.id, projectId))).limit(1);
      if (current && (current.sellPolicy !== values.sellPolicy || current.sellAdjustBps !== values.sellAdjustBps)) {
        const stop = await marginGate(ctx, { id: projectId, targetMarginBps: values.targetMarginBps ?? current.targetMarginBps }, "project_pricing", marginAck, { policy: { policy: values.sellPolicy ?? "retail", adjustBps: values.sellAdjustBps ?? 0 } });
        if (stop) return stop;
      }
    }
    const updated = await db
      .update(projects)
      .set({ ...values, updatedAt: new Date() })
      .where(and(eq(projects.studioId, ctx.studio.id), eq(projects.id, projectId)))
      .returning({ id: projects.id });
    if (!updated[0]) return gone("project");
    await log(ctx, "project.updated", "project", projectId);
    await planFromDates(ctx, projectId, values);
    reindexSoon({ projectId });
    return { ok: true as const, id: projectId };
  }
  const [row] = await db.insert(projects).values({ studioId: ctx.studio.id, createdBy: ctx.user.id, assignedTo: ctx.user.id, ...values }).returning({ id: projects.id });
  await log(ctx, "project.created", "project", row.id);
  await planFromDates(ctx, row.id, values);
  reindexSoon({ projectId: row.id });
  return { ok: true as const, id: row.id };
}

// A project with a start and a target completion gets its phase dates and its Installation and Target Completion
// milestones (see lib/planning). It never makes them twice. A problem here never undoes the save.
async function planFromDates(ctx: StudioContext, projectId: string, values: { startDate?: string | null; targetDate?: string | null }) {
  if (!values.startDate || !values.targetDate) return;
  try {
    await ensureProjectSchedule(ctx.studio.id, projectId, { userId: ctx.user.id, userName: ctx.user.name });
    await syncTargetMilestone(ctx.studio.id, projectId, values.targetDate, { id: ctx.user.id, name: ctx.user.name });
  } catch (error) {
    console.error("Planning the project from its dates failed", safeError(error));
  }
}

/**
 * Moves a project to a step by hand. Takes one of the six steps (Design saves selection, Handover saves complete),
 * or a stored stage for older callers. Installation cannot be chosen: it starts by itself once everything has arrived.
 */
export async function setStage(projectId: string, stage: unknown) {
  reindexSoon({ type: "project", id: projectId });
  const ctx = await requirePermission("projects.manage");
  if (stage === "installation") return { ok: false as const, formError: "Installation starts by itself once everything on order has arrived." };
  const parsed = stageSchema.safeParse(isPhase(stage) ? stageForPhase[stage] : stage);
  if (!parsed.success || !id.safeParse(projectId).success) return { ok: false as const, formError: "Choose a stage from the list." };
  const updated = await db
    .update(projects)
    .set({ stage: parsed.data, updatedAt: new Date() })
    .where(and(eq(projects.studioId, ctx.studio.id), eq(projects.id, projectId)))
    .returning({ id: projects.id });
  if (!updated[0]) return gone("project");
  await log(ctx, "project.stage_changed", "project", projectId, { stage: parsed.data });
  return { ok: true as const };
}

export async function saveRoom(projectId: string, roomId: string | null, input: unknown) {
  reindexSoon({ type: "room", projectId });
  const ctx = await requirePermission("projects.manage");
  const parsed = roomSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  if (!id.safeParse(projectId).success || !(await getProject(ctx.studio.id, projectId))) return gone("project");

  if (roomId) {
    if (!id.safeParse(roomId).success || !(await getRoom(ctx.studio.id, projectId, roomId))) return gone("room");
    await db.update(rooms).set(roomValues(parsed.data)).where(and(eq(rooms.studioId, ctx.studio.id), eq(rooms.id, roomId)));
  } else {
    const [{ last }] = await db.select({ last: max(rooms.sortOrder) }).from(rooms).where(and(eq(rooms.studioId, ctx.studio.id), eq(rooms.projectId, projectId)));
    await db.insert(rooms).values({ studioId: ctx.studio.id, projectId, sortOrder: (last ?? -1) + 1, ...roomValues(parsed.data) });
  }
  await touch(ctx, projectId);
  await log(ctx, roomId ? "room.updated" : "room.created", "project", projectId);
  refresh();
  return { ok: true as const };
}

export async function deleteRoom(projectId: string, roomId: string) {
  reindexSoon({ projectId });
  const ctx = await requirePermission("projects.manage");
  if (!id.safeParse(projectId).success || !id.safeParse(roomId).success) return gone("room");
  await db.delete(rooms).where(and(eq(rooms.studioId, ctx.studio.id), eq(rooms.projectId, projectId), eq(rooms.id, roomId)));
  await touch(ctx, projectId);
  await log(ctx, "room.deleted", "project", projectId);
  refresh();
  return { ok: true as const };
}

const roomIds = z.array(id).min(1, "Choose at least one room").max(200);

/** A copy of a room's details (name, type, size, budget and notes), placed straight after it. */
export async function duplicateRoom(projectId: string, roomId: string) {
  reindexSoon({ type: "room", projectId });
  const ctx = await requirePermission("projects.manage");
  if (!id.safeParse(projectId).success || !id.safeParse(roomId).success) return gone("room");
  const list = await listRooms(ctx.studio.id, projectId);
  const at = list.findIndex((r) => r.id === roomId);
  if (at < 0) return gone("room");
  const source = list[at];
  const name = copyName(source.name);
  const [copy] = await db
    .insert(rooms)
    .values({ studioId: ctx.studio.id, projectId, name, type: source.type, lengthMm: source.lengthMm, widthMm: source.widthMm, heightMm: source.heightMm, budgetCents: source.budgetCents, notes: source.notes, sortOrder: at + 1 })
    .returning({ id: rooms.id });
  // Every room gets its place in the list again, with the copy straight after the room it came from.
  const order = [...list.slice(0, at + 1).map((r) => r.id), copy.id, ...list.slice(at + 1).map((r) => r.id)];
  await writeRoomOrder(ctx, order);
  await touch(ctx, projectId);
  await log(ctx, "room.created", "project", projectId, { duplicateOf: roomId });
  refresh();
  return { ok: true as const, roomId: copy.id };
}

async function writeRoomOrder(ctx: StudioContext, order: string[]) {
  const updates = order.map((roomId, i) => db.update(rooms).set({ sortOrder: i }).where(and(eq(rooms.studioId, ctx.studio.id), eq(rooms.id, roomId))));
  if (updates.length) await db.batch(updates as [(typeof updates)[number], ...typeof updates]);
}

/** Moves a room one place up or down the list. The order is used everywhere rooms are listed. */
export async function moveRoom(projectId: string, roomId: string, direction: unknown) {
  reindexSoon({ type: "room", projectId });
  const ctx = await requirePermission("projects.manage");
  if (!id.safeParse(projectId).success || !id.safeParse(roomId).success) return gone("room");
  if (direction !== "up" && direction !== "down") return { ok: false as const, formError: "Choose up or down." };
  const ids = (await listRooms(ctx.studio.id, projectId)).map((r) => r.id);
  const at = ids.indexOf(roomId);
  if (at < 0) return gone("room");
  const to = direction === "up" ? at - 1 : at + 1;
  if (to < 0 || to >= ids.length) return { ok: true as const };
  [ids[at], ids[to]] = [ids[to], ids[at]];
  await writeRoomOrder(ctx, ids);
  await touch(ctx, projectId);
  await log(ctx, "room.moved", "project", projectId, { roomId, direction });
  refresh();
  return { ok: true as const };
}

const bulkRoomSchema = z
  .object({ ids: roomIds, type: z.string().trim().max(60, "Keep the type under 60 characters").optional(), budget: roomSchema.shape.budget.optional() })
  .refine((v) => v.type !== undefined || v.budget !== undefined, "Choose a type or a budget to set");

/** Sets the same type, budget or both on many rooms at once. An empty value clears it. */
export async function updateRooms(projectId: string, input: unknown) {
  reindexSoon({ type: "room", projectId });
  const ctx = await requirePermission("projects.manage");
  const parsed = bulkRoomSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, formError: parsed.error.issues[0]?.message ?? "Check the values" };
  if (!id.safeParse(projectId).success || !(await getProject(ctx.studio.id, projectId))) return gone("project");
  const { ids, type, budget } = parsed.data;
  const set: Partial<typeof rooms.$inferInsert> = {};
  if (type !== undefined) set.type = blank(type);
  if (budget !== undefined) set.budgetCents = parseMoney(budget);
  const updated = await db
    .update(rooms)
    .set(set)
    .where(and(eq(rooms.studioId, ctx.studio.id), eq(rooms.projectId, projectId), inArray(rooms.id, ids)))
    .returning({ id: rooms.id });
  await touch(ctx, projectId);
  await log(ctx, "room.updated", "project", projectId, { rooms: updated.length, bulk: true });
  refresh();
  return { ok: true as const, count: updated.length };
}

/** Removes many rooms at once. */
export async function deleteRooms(projectId: string, input: unknown) {
  reindexSoon({ projectId });
  const ctx = await requirePermission("projects.manage");
  const parsed = roomIds.safeParse(input);
  if (!parsed.success || !id.safeParse(projectId).success) return gone("room");
  const removed = await db
    .delete(rooms)
    .where(and(eq(rooms.studioId, ctx.studio.id), eq(rooms.projectId, projectId), inArray(rooms.id, parsed.data)))
    .returning({ id: rooms.id });
  await touch(ctx, projectId);
  await log(ctx, "room.deleted", "project", projectId, { rooms: removed.length, bulk: true });
  refresh();
  return { ok: true as const, count: removed.length };
}

// ----- Importing a proposal or specification -----

async function ensureProject(ctx: StudioContext, projectId: string | null) {
  if (projectId) return id.safeParse(projectId).success && (await getProject(ctx.studio.id, projectId)) ? projectId : null;
  const [row] = await db.insert(projects).values({ studioId: ctx.studio.id, createdBy: ctx.user.id, assignedTo: ctx.user.id, name: "Untitled Project" }).returning({ id: projects.id });
  await log(ctx, "project.created", "project", row.id, { via: "import" });
  return row.id;
}

// Used by the upload flow when starting a brand new project from a file.
export async function createProjectForImport() {
  const ctx = await requirePermission("projects.manage");
  const projectId = await ensureProject(ctx, null);
  return { ok: true as const, projectId: projectId!, uploadPrefix: projectPrefix(ctx.studio.id, projectId!) };
}

export async function getUploadPrefix(projectId: string) {
  const ctx = await requirePermission("projects.manage");
  if (!(await ensureProject(ctx, projectId))) return gone("project");
  return { ok: true as const, projectId, uploadPrefix: projectPrefix(ctx.studio.id, projectId) };
}

export async function importPastedText(projectId: string | null, input: unknown) {
  const ctx = await requirePermission("projects.manage");
  const parsed = importTextSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const target = await ensureProject(ctx, projectId);
  if (!target) return gone("project");

  const [doc] = await db
    .insert(documents)
    .values({ studioId: ctx.studio.id, projectId: target, kind: parsed.data.kind, filename: "Pasted Text", textContent: parsed.data.text, contentType: "text/plain", sizeBytes: parsed.data.text.length, status: "extracting", createdBy: ctx.user.id })
    .returning({ id: documents.id });
  await log(ctx, "document.imported", "document", doc.id, { source: "pasted" });
  await jobs.readDocument(ctx.studio.id, doc.id);
  return { ok: true as const, projectId: target, documentId: doc.id };
}

export async function registerUpload(input: unknown) {
  const ctx = await requirePermission("projects.manage");
  const parsed = registerUploadSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, formError: "That upload could not be saved. Try again." };
  const d = parsed.data;
  if (!(await getProject(ctx.studio.id, d.projectId))) return gone("project");
  if (!d.pathname.startsWith(projectPrefix(ctx.studio.id, d.projectId)) || d.pathname.includes("..")) return { ok: false as const, formError: "That upload could not be saved. Try again." };

  const [doc] = await db
    .insert(documents)
    .values({ studioId: ctx.studio.id, projectId: d.projectId, kind: d.kind, filename: d.filename, blobPathname: d.pathname, contentType: d.contentType, sizeBytes: d.sizeBytes, status: "extracting", createdBy: ctx.user.id })
    .returning({ id: documents.id });
  await log(ctx, "document.imported", "document", doc.id, { source: "upload" });
  await jobs.readDocument(ctx.studio.id, doc.id);
  return { ok: true as const, projectId: d.projectId, documentId: doc.id };
}

export async function retryExtraction(projectId: string, documentId: string) {
  reindexSoon({ type: "document", id: documentId });
  const ctx = await requirePermission("projects.manage");
  if (!id.safeParse(projectId).success || !id.safeParse(documentId).success) return gone("document");
  const doc = await getDocument(ctx.studio.id, projectId, documentId);
  if (!doc) return gone("document");
  await db.update(documents).set({ status: "extracting", error: null }).where(and(eq(documents.studioId, ctx.studio.id), eq(documents.id, documentId)));
  await jobs.readDocument(ctx.studio.id, documentId);
  return { ok: true as const };
}

// Applies the reviewed draft to the project. Nothing from the model reaches the project without this step.
export async function acceptDraft(projectId: string, documentId: string, input: unknown) {
  reindexSoon({ projectId });
  const ctx = await requirePermission("projects.manage");
  const parsed = draftSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  if (!id.safeParse(projectId).success || !id.safeParse(documentId).success) return gone("document");
  const doc = await getDocument(ctx.studio.id, projectId, documentId);
  if (!doc || doc.status !== "draft") return { ok: false as const, formError: "This draft has already been used or is no longer available." };
  const d = parsed.data;

  const clientId = d.clientName ? await findOrCreateClient(ctx, d.clientName, { email: blank(d.clientEmail.toLowerCase()), phone: blank(d.clientPhone) }) : undefined;
  await db
    .update(projects)
    .set({
      name: d.name,
      ...(clientId ? { clientId } : {}),
      siteAddress: blank(d.siteAddress),
      budgetCents: parseMoney(d.budget),
      gstInclusive: d.gstInclusive,
      startDate: blank(d.startDate),
      targetDate: blank(d.targetDate),
      brief: blank(d.brief),
      scope: blank(d.scope),
      constraints: blank(d.constraints),
      updatedAt: new Date(),
    })
    .where(and(eq(projects.studioId, ctx.studio.id), eq(projects.id, projectId)));

  const existing = await listRooms(ctx.studio.id, projectId);
  const taken = new Set(existing.map((r) => r.name.toLowerCase()));
  const newRooms = d.rooms.filter((r) => r.include && !taken.has(r.name.toLowerCase()));
  if (newRooms.length) {
    await db.insert(rooms).values(newRooms.map((r, i) => ({ studioId: ctx.studio.id, projectId, sortOrder: existing.length + i, ...roomValues(r) })));
  }
  await db.update(documents).set({ status: "accepted" }).where(and(eq(documents.studioId, ctx.studio.id), eq(documents.id, documentId)));
  await log(ctx, "document.draft_accepted", "document", documentId, { roomsAdded: newRooms.length });
  return { ok: true as const, roomsAdded: newRooms.length };
}

// ----- Proposals -----

export async function createProposal(projectId: string, input: unknown) {
  const ctx = await requirePermission("projects.manage");
  const parsed = proposalNotesSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  if (!id.safeParse(projectId).success) return gone("project");
  const found = await getProject(ctx.studio.id, projectId);
  if (!found) return gone("project");
  const { project, client } = found;
  const projectRooms = await listRooms(ctx.studio.id, projectId);
  const fee = parseMoney(parsed.data.designFee);

  let content;
  try {
    content = await generateProposal({
      studioName: ctx.studio.name,
      projectName: project.name,
      clientName: client?.name ?? null,
      siteAddress: project.siteAddress,
      brief: project.brief,
      scope: project.scope,
      constraints: project.constraints,
      budget: project.budgetCents == null ? null : `${formatMoney(project.budgetCents)} ${project.gstInclusive ? "including GST" : "plus GST"}`,
      designFee: fee == null ? null : `${formatMoney(fee)} including GST`,
      startDate: project.startDate,
      targetDate: project.targetDate,
      rooms: projectRooms.map((r) => ({ name: r.name, notes: r.notes })),
      designerNotes: parsed.data.notes,
    });
  } catch (error) {
    console.error("Proposal generation failed", safeError(error));
    return { ok: false as const, formError: "The proposal could not be written just now. Try again in a moment." };
  }

  const [row] = await db
    .insert(proposals)
    .values({ studioId: ctx.studio.id, projectId, content, designerNotes: blank(parsed.data.notes), createdBy: ctx.user.id })
    .returning({ id: proposals.id });
  await touch(ctx, projectId);
  await log(ctx, "proposal.generated", "proposal", row.id);
  return { ok: true as const, id: row.id };
}

export async function saveProposal(projectId: string, proposalId: string, input: unknown) {
  const ctx = await requirePermission("projects.manage");
  const parsed = proposalContentSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  if (!id.safeParse(projectId).success || !id.safeParse(proposalId).success || !(await getProposal(ctx.studio.id, projectId, proposalId))) return gone("proposal");
  // A proposal out for signature, or signed, stays exactly as the client was sent it.
  if (await signatureLocked(ctx.studio.id, "proposal", proposalId)) return { ok: false as const, formError: "This proposal has been sent for signature, so it cannot be changed. Cancel the request, or write a new version." };
  await db
    .update(proposals)
    .set({ content: parsed.data, updatedAt: new Date() })
    .where(and(eq(proposals.studioId, ctx.studio.id), eq(proposals.id, proposalId)));
  await log(ctx, "proposal.updated", "proposal", proposalId);
  return { ok: true as const };
}
