"use server";

import { loadTourView } from "@/lib/tour/queries";
import { photoTourReady } from "@/lib/tour/ready";
import { randomUUID } from "node:crypto";
import { and, asc, eq, isNotNull, max } from "drizzle-orm";
import { after } from "next/server";
import { z } from "zod";
import { requirePermission, type StudioContext } from "@/lib/auth/session";
import { copyProductImages } from "@/lib/catalogue/upsert";
import { db } from "@/lib/db";
import { audit } from "@/lib/db/audit";
import { marginGate } from "@/lib/finance/margin-guard";
import { floorPlans, memberships, presentationComments, presentations, presentationSections, projectMembers, renders, shareLinks, users } from "@/lib/db/schema";
import { appOrigin, notifyClients } from "@/lib/presentations/notify";
import { loadSchedule } from "@/lib/selection/queries";
import { expiryFromDays, newToken } from "@/lib/presentations/tokens";
import { walkthroughSupported } from "@/lib/presentations/walkthrough";
import { getProject, getRoom } from "@/lib/projects/queries";
import { advanceStage } from "@/lib/projects/stage";
import { normaliseMobile } from "@/lib/sms";
import { commentSchema, inviteSchema, presentationSchema, sectionSchema, shareLinkSchema } from "@/lib/validation/presentations";
import { safeError } from "@/lib/log/safe-error";

const invalid = (error: z.ZodError) => ({ ok: false as const, fieldErrors: z.flattenError(error).fieldErrors as Record<string, string[] | undefined> });
const fail = (formError: string) => ({ ok: false as const, formError });
const missing = fail("That project or presentation no longer exists.");
const uuid = z.uuid();
const log = (ctx: StudioContext, action: string, targetId: string, meta?: Record<string, unknown>) => audit({ studioId: ctx.studio.id, userId: ctx.user.id, action, targetType: "presentation", targetId, meta });

async function projectScope(projectId: string) {
  const ctx = await requirePermission("projects.manage");
  const found = uuid.safeParse(projectId).success ? await getProject(ctx.studio.id, projectId) : null;
  return found ? { ctx, project: found.project } : null;
}

async function scope(presentationId: string) {
  const ctx = await requirePermission("projects.manage");
  if (!uuid.safeParse(presentationId).success) return null;
  const [presentation] = await db.select().from(presentations).where(and(eq(presentations.studioId, ctx.studio.id), eq(presentations.id, presentationId))).limit(1);
  return presentation ? { ctx, presentation } : null;
}

export async function createPresentation(projectId: string, input: unknown) {
  const parsed = presentationSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const s = await projectScope(projectId);
  if (!s) return missing;
  const [row] = await db.insert(presentations).values({ studioId: s.ctx.studio.id, projectId, title: parsed.data.title, intro: parsed.data.intro || null, createdBy: s.ctx.user.id }).returning({ id: presentations.id });
  await log(s.ctx, "presentation.created", row.id);
  return { ok: true as const, id: row.id };
}

export async function updatePresentation(presentationId: string, input: unknown) {
  const parsed = presentationSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const s = await scope(presentationId);
  if (!s) return missing;
  await db.update(presentations).set({ title: parsed.data.title, intro: parsed.data.intro || null, updatedAt: new Date() }).where(eq(presentations.id, presentationId));
  return { ok: true as const };
}

const defaultTitles = { moodboard: "Style and Moodboard", render: "Render", items: "Furniture and Finishes", note: "", tour: "Walk Through Your Home", walkthrough: "Walk the Home" };

export async function addSection(presentationId: string, input: unknown) {
  const parsed = sectionSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const s = await scope(presentationId);
  if (!s) return missing;
  const d = parsed.data;
  const { ctx, presentation } = s;

  let roomId: string | null = null;
  let renderId: string | null = null;
  let roomName: string | null = null;
  if (d.kind === "tour") {
    // The tour section shows the project's photo tour, so it needs at least one finished room.
    const view = (await photoTourReady()) ? await loadTourView(ctx.studio.id, presentation.projectId, () => "") : null;
    if (!view) return { ok: false as const, fieldErrors: { kind: ["Make at least one room on the Photo Tour page first"] } };
  } else if (d.kind === "walkthrough") {
    if (!(await walkthroughSupported())) return { ok: false as const, fieldErrors: { kind: ["Walk the Home is not available yet"] } };
    const plans = await db.select({ geometry: floorPlans.geometry, status: floorPlans.status }).from(floorPlans).where(and(eq(floorPlans.studioId, ctx.studio.id), eq(floorPlans.projectId, presentation.projectId)));
    if (!plans.some((p) => (p.status === "ready" || p.status === "draft") && p.geometry.walls.length > 0)) return { ok: false as const, fieldErrors: { kind: ["Draw or upload a floor plan for this project first"] } };
  } else if (d.kind === "render") {
    const [render] = await db.select().from(renders).where(and(eq(renders.studioId, ctx.studio.id), eq(renders.projectId, presentation.projectId), eq(renders.id, d.renderId))).limit(1);
    if (!render || render.status !== "ready") return { ok: false as const, fieldErrors: { renderId: ["Choose a finished render from this project"] } };
    renderId = render.id;
    roomId = render.roomId;
  } else if (d.roomId) {
    roomId = d.roomId;
  }
  if (roomId) {
    const room = await getRoom(ctx.studio.id, presentation.projectId, roomId);
    if (!room) return { ok: false as const, fieldErrors: { roomId: ["Choose a room from this project"] } };
    roomName = room.name;
  }

  const [{ last }] = await db.select({ last: max(presentationSections.sortOrder) }).from(presentationSections).where(eq(presentationSections.presentationId, presentationId));
  const title = d.title || (roomName && d.kind !== "note" ? `${roomName}: ${defaultTitles[d.kind]}` : defaultTitles[d.kind]);
  await db.insert(presentationSections).values({ studioId: ctx.studio.id, presentationId, kind: d.kind, title, body: d.body || null, roomId, renderId, sortOrder: (last ?? -1) + 1 });
  await db.update(presentations).set({ updatedAt: new Date() }).where(eq(presentations.id, presentationId));
  return { ok: true as const };
}

export async function moveSection(presentationId: string, sectionId: string, direction: "up" | "down") {
  const s = await scope(presentationId);
  if (!s || !uuid.safeParse(sectionId).success) return missing;
  const sections = await db.select({ id: presentationSections.id }).from(presentationSections).where(eq(presentationSections.presentationId, presentationId)).orderBy(asc(presentationSections.sortOrder));
  const index = sections.findIndex((x) => x.id === sectionId);
  const swap = direction === "up" ? index - 1 : index + 1;
  if (index < 0 || swap < 0 || swap >= sections.length) return { ok: true as const };
  [sections[index], sections[swap]] = [sections[swap], sections[index]];
  for (const [i, section] of sections.entries()) await db.update(presentationSections).set({ sortOrder: i }).where(eq(presentationSections.id, section.id));
  return { ok: true as const };
}

export async function removeSection(presentationId: string, sectionId: string) {
  const s = await scope(presentationId);
  if (!s || !uuid.safeParse(sectionId).success) return missing;
  await db.delete(presentationSections).where(and(eq(presentationSections.studioId, s.ctx.studio.id), eq(presentationSections.presentationId, presentationId), eq(presentationSections.id, sectionId)));
  return { ok: true as const };
}

// Publishing makes the presentation visible to invited clients and to one time links, and tells invited clients.
export async function setPublished(presentationId: string, published: boolean, marginAck?: unknown) {
  const s = await scope(presentationId);
  if (!s) return missing;
  const { ctx, presentation } = s;
  if (published) {
    const sections = await db.select({ id: presentationSections.id }).from(presentationSections).where(eq(presentationSections.presentationId, presentationId)).limit(1);
    if (!sections.length) return fail("Add at least one section before publishing.");
  }
  if ((presentation.status === "published") === published) return { ok: true as const, notified: 0 };
  if (published) {
    // Publishing puts prices in front of the client, so the project's margin is checked first.
    const found = await getProject(ctx.studio.id, presentation.projectId);
    const stop = found ? await marginGate(ctx, found.project, "publish_presentation", marginAck) : null;
    if (stop) return stop;
  }
  await db.update(presentations).set({ status: published ? "published" : "draft", publishedAt: published ? new Date() : null, reminderSentAt: null, updatedAt: new Date() }).where(eq(presentations.id, presentationId));
  await log(ctx, published ? "presentation.published" : "presentation.unpublished", presentationId);
  if (published) await advanceStage(ctx.studio.id, presentation.projectId, "presentation", { userId: ctx.user.id, reason: "presentation_published" });
  if (published) after(() => storeProductImages(ctx.studio.id, presentation.projectId, presentationId).catch((error) => console.error("Storing presentation images failed", safeError(error))));
  const notified = published ? await notifyClients({ studioId: ctx.studio.id, studioName: ctx.studio.name, projectId: presentation.projectId, presentationTitle: presentation.title, origin: await appOrigin() }) : 0;
  return { ok: true as const, notified };
}

// Keeps our own copy of every product picture a presentation shows, so a supplier moving or blocking an image
// cannot leave a gap in front of a client. Runs after publishing, without holding up the designer.
async function storeProductImages(studioId: string, projectId: string, presentationId: string) {
  const rooms = await db.select({ roomId: presentationSections.roomId }).from(presentationSections).where(and(eq(presentationSections.presentationId, presentationId), eq(presentationSections.kind, "items"), isNotNull(presentationSections.roomId)));
  if (!rooms.length) return;
  const wanted = new Set(rooms.map((r) => r.roomId));
  const schedule = await loadSchedule(studioId, projectId);
  const ids = schedule.rooms.filter((r) => wanted.has(r.id)).flatMap((r) => r.slots.flatMap((slot) => slot.options.filter((o) => o.selected && !o.imageBlobPathname).map((o) => o.productId)));
  await copyProductImages(studioId, null, 60, [...new Set(ids)]);
}

export async function deletePresentation(presentationId: string) {
  const s = await scope(presentationId);
  if (!s) return missing;
  await db.delete(presentations).where(eq(presentations.id, presentationId));
  await log(s.ctx, "presentation.deleted", presentationId);
  return { ok: true as const, projectId: s.presentation.projectId };
}

// ----- Clients -----

// Gives a client a sign in for this project. They sign in with an emailed code, the same as everyone else.
export async function inviteClient(projectId: string, input: unknown) {
  const parsed = inviteSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const s = await projectScope(projectId);
  if (!s) return missing;
  const { ctx } = s;
  const email = parsed.data.email.toLowerCase();
  const phone = normaliseMobile(parsed.data.phone);

  let [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
  if (user) {
    const theirs = await db.select().from(memberships).where(eq(memberships.userId, user.id));
    if (theirs.some((m) => m.studioId !== ctx.studio.id)) return { ok: false as const, fieldErrors: { email: ["That email already has an account with another studio and cannot be invited here yet."] } };
    if (theirs.some((m) => m.role !== "client")) return { ok: false as const, fieldErrors: { email: ["That email belongs to someone on your team. Team members can already see every presentation."] } };
    if (!theirs.length) await db.insert(memberships).values({ studioId: ctx.studio.id, userId: user.id, role: "client" });
  } else {
    [user] = await db.insert(users).values({ id: randomUUID(), email, name: parsed.data.name, emailVerified: true }).returning();
    await db.insert(memberships).values({ studioId: ctx.studio.id, userId: user.id, role: "client" });
  }

  const added = await db.insert(projectMembers).values({ studioId: ctx.studio.id, projectId, userId: user.id, phone, invitedBy: ctx.user.id }).onConflictDoNothing().returning({ id: projectMembers.id });
  if (!added.length) return { ok: false as const, fieldErrors: { email: ["That person is already invited to this project."] } };
  await audit({ studioId: ctx.studio.id, userId: ctx.user.id, action: "project.client_invited", targetType: "project", targetId: projectId, meta: { clientUserId: user.id } });

  // If something is already published, tell them straight away.
  const live = await db.select({ title: presentations.title }).from(presentations).where(and(eq(presentations.studioId, ctx.studio.id), eq(presentations.projectId, projectId), eq(presentations.status, "published"))).limit(1);
  if (live[0]) await notifyClients({ studioId: ctx.studio.id, studioName: ctx.studio.name, projectId, presentationTitle: live[0].title, origin: await appOrigin(), only: [{ name: user.name, email: user.email, phone }] });
  return { ok: true as const, notified: Boolean(live[0]) };
}

export async function removeClient(projectId: string, memberId: string) {
  const s = await projectScope(projectId);
  if (!s || !uuid.safeParse(memberId).success) return missing;
  const removed = await db.delete(projectMembers).where(and(eq(projectMembers.studioId, s.ctx.studio.id), eq(projectMembers.projectId, projectId), eq(projectMembers.id, memberId))).returning({ userId: projectMembers.userId });
  // Who was removed is kept, so the Portal page can show them as Removed for a while.
  await audit({ studioId: s.ctx.studio.id, userId: s.ctx.user.id, action: "project.client_removed", targetType: "project", targetId: projectId, meta: removed[0] ? { clientUserId: removed[0].userId } : undefined });
  return { ok: true as const };
}

// ----- One time links -----

// Makes a link that opens this presentation once. The link is shown here and never again, because only its hash is kept.
export async function createShareLink(presentationId: string, input: unknown, marginAck?: unknown) {
  const parsed = shareLinkSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const s = await scope(presentationId);
  if (!s) return missing;
  if (s.presentation.status !== "published") return fail("Publish the presentation first. A link to a draft would not open.");
  const found = await getProject(s.ctx.studio.id, s.presentation.projectId);
  const stop = found ? await marginGate(s.ctx, found.project, "share_presentation", marginAck) : null;
  if (stop) return stop;
  const { token, hash } = newToken();
  const expiresAt = expiryFromDays(Number(parsed.data.days));
  const [row] = await db.insert(shareLinks).values({ studioId: s.ctx.studio.id, presentationId, tokenHash: hash, recipient: parsed.data.recipient, expiresAt, createdBy: s.ctx.user.id }).returning({ id: shareLinks.id });
  await log(s.ctx, "presentation.link_created", presentationId, { linkId: row.id, recipient: parsed.data.recipient });
  return { ok: true as const, url: `${await appOrigin()}/present/${token}`, recipient: parsed.data.recipient };
}

export async function revokeShareLink(presentationId: string, linkId: string) {
  const s = await scope(presentationId);
  if (!s || !uuid.safeParse(linkId).success) return missing;
  await db.update(shareLinks).set({ revokedAt: new Date() }).where(and(eq(shareLinks.studioId, s.ctx.studio.id), eq(shareLinks.presentationId, presentationId), eq(shareLinks.id, linkId)));
  await log(s.ctx, "presentation.link_cancelled", presentationId, { linkId });
  return { ok: true as const };
}

export async function replyAsStudio(presentationId: string, sectionId: string, input: unknown) {
  const parsed = commentSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const s = await scope(presentationId);
  if (!s || !uuid.safeParse(sectionId).success) return missing;
  const [section] = await db.select({ id: presentationSections.id }).from(presentationSections).where(and(eq(presentationSections.presentationId, presentationId), eq(presentationSections.id, sectionId))).limit(1);
  if (!section) return missing;
  await db.insert(presentationComments).values({ studioId: s.ctx.studio.id, presentationId, sectionId, authorName: s.ctx.user.name, fromStudio: "yes", userId: s.ctx.user.id, body: parsed.data.body });
  return { ok: true as const };
}
