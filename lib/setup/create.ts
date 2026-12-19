import "server-only";
import { and, desc, eq, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import type { StudioContext } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { audit } from "@/lib/db/audit";
import { agreements, clients, leads, memberships, pinterestBoards, projectMembers, projects, projectSetups, rooms, signatureRequests, users } from "@/lib/db/schema";
import { getMarginSettings } from "@/lib/finance/margin-guard";
import { parseBoardUrl } from "@/lib/inspiration/pinterest";
import { syncBoard } from "@/lib/inspiration/pinterest-sync";
import { statusAfter } from "@/lib/leads/pipeline";
import { getLead, leadStatusOf, type Lead } from "@/lib/leads/queries";
import { emailPortalWelcome, planClientUser } from "@/lib/portal/access";
import { catalogueMarginTargetBps } from "@/lib/pricing/guardrail";
import { parseMoney } from "@/lib/pricing/money";
import { getClient, getProject } from "@/lib/projects/queries";
import { convertLead } from "@/lib/proposals/conversion";
import { derivedId, roomTypeFor } from "@/lib/proposals/convert";
import { proposalTypeLabels, proposalTypes, type ProposalType } from "@/lib/proposals/types";
import { normaliseAuPhone } from "@/lib/validation/common";
import { timingLabel, type EnquiryTiming } from "@/lib/validation/enquiry";
import { metresToMm, percentToBps } from "@/lib/validation/projects";
import type { SetupRow } from "./queries";
import type { SetupData } from "./wizard";
import { ensureProjectSchedule } from "@/lib/planning/server";

// Create: turns a finished wizard into the client, the project, its rooms and the rest, in one database batch.
// Every record gets an id worked out from the setup's id and every insert skips a record already there, so a
// double click or a retried request finds the work done and adds nothing. A signed lead goes through the usual
// signed lead conversion, unchanged, and the wizard's own choices are added to the project it makes.

export type SetupResult = { projectId: string; projectName: string; created: boolean; portal: "invited" | "skipped" | "none"; leadId: string | null; proposalFirst: boolean };

const isAdmin = (ctx: StudioContext) => ctx.user.platformRole === "super_admin" || ctx.role === "studio_admin";
const blank = (v: string) => (v.trim() === "" ? null : v.trim());
const isProposalType = (v: string): v is ProposalType => (proposalTypes as readonly string[]).includes(v);

/** Whether this person may start a project for an unsigned lead straight away, for work agreed offline. */
export const mayStartUnsigned = isAdmin;

// The designer chosen, when they are still one of the studio's own people. Otherwise nobody.
async function designer(studioId: string, userId: string | null): Promise<string | null> {
  if (!userId) return null;
  const [row] = await db
    .select({ userId: memberships.userId })
    .from(memberships)
    .where(and(eq(memberships.studioId, studioId), eq(memberships.userId, userId), sql`${memberships.role} in ('studio_admin', 'designer')`))
    .limit(1);
  return row?.userId ?? null;
}

function roomValues(data: SetupData) {
  return data.rooms.map((r, i) => ({
    name: r.name.trim().slice(0, 80),
    type: roomTypeFor(r.name),
    lengthMm: r.length.trim() ? metresToMm(r.length.trim()) : null,
    widthMm: r.width.trim() ? metresToMm(r.width.trim()) : null,
    budgetCents: parseMoney(r.budget),
    sortOrder: i,
  }));
}

async function marginBps(ctx: StudioContext, data: SetupData, canPrice: boolean): Promise<number> {
  const typed = data.project.targetMargin.trim();
  if (canPrice && typed && /^\d{1,2}(\.\d{1,2})?$/.test(typed) && Number(typed) <= 90) return percentToBps(typed);
  return catalogueMarginTargetBps(await getMarginSettings(ctx.studio.id));
}

// Anything of this lead's still out for signature is withdrawn, as when a lead is marked as signed by hand.
async function withdrawOpenRequests(studioId: string, leadId: string) {
  const mine = await db.select({ id: agreements.id }).from(agreements).where(and(eq(agreements.studioId, studioId), eq(agreements.leadId, leadId)));
  for (const a of mine) {
    const now = new Date();
    const done = await db
      .update(signatureRequests)
      .set({ status: "cancelled", tokenHash: null, respondedAt: now, updatedAt: now })
      .where(and(eq(signatureRequests.studioId, studioId), eq(signatureRequests.kind, "agreement"), eq(signatureRequests.targetId, a.id), eq(signatureRequests.status, "sent")))
      .returning({ id: signatureRequests.id });
    if (done.length) await db.update(agreements).set({ status: "draft", updatedAt: now }).where(and(eq(agreements.studioId, studioId), eq(agreements.id, a.id), eq(agreements.status, "sent")));
  }
}

async function syncNewBoard(studioId: string, boardId: string) {
  try {
    const [board] = await db.select().from(pinterestBoards).where(and(eq(pinterestBoards.studioId, studioId), eq(pinterestBoards.id, boardId))).limit(1);
    if (board && !board.lastSyncedAt) await syncBoard(board);
  } catch (error) {
    // The board stays linked. Its pins can be fetched again from the Inspiration tab.
    console.error("Fetching the Pinterest board after setup failed", error instanceof Error ? error.message : error);
  }
}

function boardInsert(studioId: string, projectId: string, setupId: string, url: string) {
  const ref = parseBoardUrl(url);
  if (!ref) return null;
  const id = derivedId(setupId, "board");
  return { id, query: db.insert(pinterestBoards).values({ id, studioId, projectId, url: ref.url, username: ref.username, boardSlug: ref.boardSlug }).onConflictDoNothing() };
}

const completeSetup = (studioId: string, setupId: string, projectId: string) =>
  db
    .update(projectSetups)
    .set({ completedProjectId: projectId, step: "review", updatedAt: new Date() })
    .where(and(eq(projectSetups.studioId, studioId), eq(projectSetups.id, setupId)));

// ----- A signed lead: the usual conversion, then the wizard's own choices -----

async function fromSignedLead(ctx: StudioContext, setup: SetupRow, data: SetupData, lead: Lead, canPrice: boolean): Promise<SetupResult | null> {
  const studioId = ctx.studio.id;
  if (data.client.existingId && !lead.clientId && (await getClient(studioId, data.client.existingId))) {
    await db.update(leads).set({ clientId: data.client.existingId, updatedAt: new Date() }).where(and(eq(leads.studioId, studioId), eq(leads.id, lead.id)));
    lead = { ...lead, clientId: data.client.existingId };
  }
  const mine = await db.select().from(agreements).where(and(eq(agreements.studioId, studioId), eq(agreements.leadId, lead.id))).orderBy(desc(agreements.version));
  const agreement = mine.find((a) => a.status === "signed") ?? mine[0] ?? null;
  const conversion = await convertLead(studioId, lead, agreement, { actorUserId: ctx.user.id, invitePortal: data.team.invite === "now", depositInvoice: true });
  if (!conversion) return null;

  const batch: BatchItem<"pg">[] = [completeSetup(studioId, setup.id, conversion.projectId)];
  let boardId: string | null = null;
  if (conversion.created) {
    const budget = parseMoney(data.project.budget);
    batch.push(
      db
        .update(projects)
        .set({
          name: data.project.name.trim() || conversion.projectName,
          assignedTo: (await designer(studioId, data.team.assignedTo)) ?? undefined,
          gstInclusive: data.project.gstInclusive,
          targetMarginBps: await marginBps(ctx, data, canPrice),
          ...(budget != null ? { budgetCents: budget } : {}),
          ...(blank(data.project.address) ? { siteAddress: blank(data.project.address) } : {}),
          updatedAt: new Date(),
        })
        .where(and(eq(projects.studioId, studioId), eq(projects.id, conversion.projectId))),
    );
    // Sizes and budgets go on the rooms the conversion made. Rooms it did not make are added.
    const made = await db.select({ id: rooms.id, name: rooms.name }).from(rooms).where(and(eq(rooms.studioId, studioId), eq(rooms.projectId, conversion.projectId)));
    const values = roomValues(data);
    values.forEach((r, i) => {
      const match = made.find((m) => m.name.trim().toLowerCase() === r.name.toLowerCase());
      if (match) batch.push(db.update(rooms).set({ lengthMm: r.lengthMm, widthMm: r.widthMm, budgetCents: r.budgetCents }).where(and(eq(rooms.studioId, studioId), eq(rooms.id, match.id))));
      else batch.push(db.insert(rooms).values({ id: derivedId(setup.id, `room-${i}`), studioId, projectId: conversion.projectId, ...r, sortOrder: made.length + i }).onConflictDoNothing());
    });
    const board = boardInsert(studioId, conversion.projectId, setup.id, data.brief.pinterestUrl);
    if (board) {
      boardId = board.id;
      batch.push(board.query);
    }
  }
  await db.batch(batch as [BatchItem<"pg">, ...BatchItem<"pg">[]]);
  if (conversion.created && conversion.portal === "invited" && conversion.portalEmail) {
    await emailPortalWelcome({ studioId, to: conversion.portalEmail, name: lead.contactName || lead.clientName, studioName: ctx.studio.name, projectNames: [data.project.name.trim() || conversion.projectName] });
  }
  if (boardId) await syncNewBoard(studioId, boardId);
  await audit({ studioId, userId: ctx.user.id, action: "setup.completed", targetType: "project", targetId: conversion.projectId, meta: { setupId: setup.id, leadId: lead.id, via: "signed_lead" } });
  return { projectId: conversion.projectId, projectName: data.project.name.trim() || conversion.projectName, created: conversion.created, portal: conversion.portal, leadId: lead.id, proposalFirst: false };
}

// ----- Everything else: an unsigned lead, or a fresh start -----

export async function createFromSetup(ctx: StudioContext, setup: SetupRow, data: SetupData, opts: { canPrice: boolean }): Promise<SetupResult | { error: string } | null> {
  const studioId = ctx.studio.id;
  const lead = data.start === "lead" && data.leadId ? await getLead(studioId, data.leadId) : null;
  if (data.start === "lead" && !lead) return { error: "That lead no longer exists. Go back to the first step and choose another." };

  // Already made: by an earlier press of Create, or the lead became a project somewhere else.
  if (setup.completedProjectId) {
    const done = await getProject(studioId, setup.completedProjectId);
    if (done) return { projectId: done.project.id, projectName: done.project.name, created: false, portal: "none", leadId: lead?.id ?? null, proposalFirst: data.next === "proposal" && Boolean(lead) && leadStatusOf(lead!) !== "signed" };
  }
  if (lead?.projectId) {
    const done = await getProject(studioId, lead.projectId);
    if (done) {
      await db.batch([completeSetup(studioId, setup.id, done.project.id)]);
      return { projectId: done.project.id, projectName: done.project.name, created: false, portal: "none", leadId: lead.id, proposalFirst: data.next === "proposal" && leadStatusOf(lead) !== "signed" };
    }
  }
  if (lead && leadStatusOf(lead) === "lost") return { error: "This lead is marked as lost. Reopen it on its page first." };
  if (lead && leadStatusOf(lead) === "signed") return fromSignedLead(ctx, setup, data, lead, opts.canPrice);

  const startNow = !lead || data.next === "start";
  if (lead && startNow && !mayStartUnsigned(ctx)) return { error: "Only a studio admin can start a project before the proposal is signed. Choose Send a Proposal First." };
  if (lead && !data.next) return { error: "Choose what happens next on the Next Step screen." };

  const ids = {
    client: derivedId(setup.id, "client"),
    project: derivedId(setup.id, "project"),
    user: derivedId(setup.id, "user"),
    member: derivedId(setup.id, "member"),
  };
  const created = !(await getProject(studioId, ids.project));
  const batch: BatchItem<"pg">[] = [];

  // The client: the one chosen as already on file, the lead's own, or a new one.
  const chosen = data.client.existingId ? await getClient(studioId, data.client.existingId) : null;
  const email = data.client.email.trim().toLowerCase();
  const phone = normaliseAuPhone(data.client.phone);
  const clientName = (chosen?.name ?? data.client.name.trim()).slice(0, 120) || "New Client";
  let clientId = chosen?.id ?? lead?.clientId ?? null;
  let newClient = false;
  if (!clientId) {
    clientId = ids.client;
    newClient = true;
    batch.push(
      db
        .insert(clients)
        .values({ id: clientId, studioId, name: clientName, email: email || null, phone: phone ?? (blank(data.client.phone) ?? null), address: blank(data.project.address) ?? blank(data.client.suburb), notes: lead?.notes ? `From the enquiry:\n${lead.notes}`.slice(0, 4000) : null })
        .onConflictDoNothing(),
    );
  }

  const type = data.project.type;
  const timing = data.project.timing ? timingLabel(data.project.timing as EnquiryTiming) : null;
  const name = data.project.name.trim().slice(0, 120) || `${clientName} Project`;
  batch.push(
    db
      .insert(projects)
      .values({
        id: ids.project,
        studioId,
        clientId,
        name,
        stage: "brief",
        siteAddress: blank(data.project.address) ?? blank(data.client.suburb),
        brief: blank(data.brief.text),
        scope: isProposalType(type) ? `${proposalTypeLabels[type]}.` : null,
        constraints: timing ? `Timing: ${timing}.` : null,
        budgetCents: parseMoney(data.project.budget),
        gstInclusive: data.project.gstInclusive,
        targetMarginBps: await marginBps(ctx, data, opts.canPrice),
        createdBy: ctx.user.id,
        assignedTo: await designer(studioId, data.team.assignedTo),
      })
      .onConflictDoNothing(),
  );
  const roomRows = roomValues(data);
  if (roomRows.length) batch.push(db.insert(rooms).values(roomRows.map((r, i) => ({ id: derivedId(setup.id, `room-${i}`), studioId, projectId: ids.project, ...r }))).onConflictDoNothing());
  const board = boardInsert(studioId, ids.project, setup.id, data.brief.pinterestUrl);
  if (board) batch.push(board.query);

  // The client portal, when asked for now and there is an email to invite.
  let portal: SetupResult["portal"] = "none";
  const inviteEmail = email || chosen?.email?.toLowerCase() || "";
  if (data.team.invite === "now" && inviteEmail) {
    const planUser = await planClientUser(studioId, { name: lead?.contactName || clientName, email: inviteEmail }, ids.user);
    if (planUser.ok) {
      if (planUser.newUser) batch.push(db.insert(users).values({ ...planUser.newUser, emailVerified: true }).onConflictDoNothing());
      if (planUser.needsMembership) batch.push(db.insert(memberships).values({ studioId, userId: planUser.userId, role: "client" }).onConflictDoNothing());
      batch.push(db.insert(projectMembers).values({ id: ids.member, studioId, projectId: ids.project, userId: planUser.userId, phone: phone?.startsWith("+614") ? phone : null, invitedBy: ctx.user.id }).onConflictDoNothing());
      portal = "invited";
    } else portal = "skipped";
  }

  // The lead: linked to the client and project, its blanks filled in so a proposal written from it has the
  // details, and marked as signed when an admin starts the project for work agreed offline.
  if (lead) {
    if (startNow) await withdrawOpenRequests(studioId, lead.id);
    batch.push(
      db
        .update(leads)
        .set({
          clientId,
          projectId: ids.project,
          email: lead.email ?? (email || null),
          phone: lead.phone ?? (phone || null),
          siteAddress: lead.siteAddress ?? blank(data.project.address),
          proposalType: lead.proposalType ?? (isProposalType(type) ? type : null),
          rooms: lead.rooms.length ? lead.rooms : roomRows.map((r) => r.name),
          budgetCents: lead.budgetCents ?? parseMoney(data.project.budget),
          ...(startNow ? { status: statusAfter(leadStatusOf(lead), "marked_signed"), lostReason: null, convertedAt: sql`coalesce(${leads.convertedAt}, now())` } : {}),
          updatedAt: new Date(),
        })
        .where(and(eq(leads.studioId, studioId), eq(leads.id, lead.id))),
    );
  }
  batch.push(completeSetup(studioId, setup.id, ids.project));
  await db.batch(batch as [BatchItem<"pg">, ...BatchItem<"pg">[]]);

  if (created) {
    const log = (action: string, targetType: string, targetId: string, meta?: Record<string, unknown>) => audit({ studioId, userId: ctx.user.id, action, targetType, targetId, meta });
    if (newClient) await log("client.created", "client", clientId);
    await log("project.created", "project", ids.project, { via: "setup", setupId: setup.id, leadId: lead?.id ?? null });
    if (lead && startNow) {
      await log("lead.marked_signed", "lead", lead.id, { via: "setup" });
      await log("lead.converted", "lead", lead.id, { projectId: ids.project, projectName: name });
    } else if (lead) await log("lead.project_set_up", "lead", lead.id, { projectId: ids.project, projectName: name });
    await log("setup.completed", "project", ids.project, { setupId: setup.id, leadId: lead?.id ?? null, via: lead ? (startNow ? "lead_started" : "lead_proposal_first") : "fresh" });
    if (portal === "invited") await emailPortalWelcome({ studioId, to: inviteEmail, name: lead?.contactName || clientName, studioName: ctx.studio.name, projectNames: [name] });
    if (board) await syncNewBoard(studioId, board.id);
  }
  // Phases and the Installation and Target Completion milestones (see lib/planning). A lead started for work agreed
  // offline is dated like a signed agreement; otherwise this waits until the project has a start date. Safe to repeat,
  // and a problem here never undoes the project.
  try {
    await ensureProjectSchedule(studioId, ids.project, { userId: ctx.user.id, userName: ctx.user.name, fillDates: created && Boolean(lead) && startNow });
  } catch (error) {
    console.error("Planning the new project failed", error instanceof Error ? error.message : error);
  }
  return { projectId: ids.project, projectName: name, created, portal, leadId: lead?.id ?? null, proposalFirst: Boolean(lead) && !startNow };
}
