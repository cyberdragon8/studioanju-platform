"use server";

import { and, desc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { startAgreement } from "@/app/(app)/proposals/actions";
import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { audit } from "@/lib/db/audit";
import { agreements, documents, projectSetups } from "@/lib/db/schema";
import { getLead } from "@/lib/leads/queries";
import { getProject } from "@/lib/projects/queries";
import { proposalTypes, type ProposalType } from "@/lib/proposals/types";
import { createFromSetup } from "@/lib/setup/create";
import { CHECKLIST_DISMISSED, getSetup } from "@/lib/setup/queries";
import { checkStep, isSetupStep, readSetupData, setupSteps } from "@/lib/setup/wizard";
import { projectPrefix } from "@/lib/storage";
import { uploadMeta } from "@/lib/validation/projects";
import { safeError } from "@/lib/log/safe-error";

const uuid = z.uuid();
const fail = (formError: string) => ({ ok: false as const, formError });
const gone = fail("That setup no longer exists. It may have been finished or discarded.");

// Saves the wizard after a step. Nothing but the draft itself is written.
export async function saveSetup(id: string | null, input: unknown) {
  const ctx = await requirePermission("projects.manage");
  const raw = (input ?? {}) as { step?: unknown; data?: unknown };
  const step = isSetupStep(raw.step) ? raw.step : "start";
  const data = readSetupData(raw.data);
  // A lead from another studio, or one that has gone, is never kept on the draft.
  if (data.leadId && !(await getLead(ctx.studio.id, data.leadId))) data.leadId = null;
  const now = new Date();
  if (id) {
    if (!uuid.safeParse(id).success) return gone;
    const updated = await db
      .update(projectSetups)
      .set({ step, data, leadId: data.start === "lead" ? data.leadId : null, updatedAt: now })
      .where(and(eq(projectSetups.studioId, ctx.studio.id), eq(projectSetups.id, id), isNull(projectSetups.completedProjectId)))
      .returning({ id: projectSetups.id });
    if (!updated[0]) return gone;
    return { ok: true as const, id };
  }
  const [row] = await db
    .insert(projectSetups)
    .values({ studioId: ctx.studio.id, createdBy: ctx.user.id, step, data, leadId: data.start === "lead" ? data.leadId : null })
    .returning({ id: projectSetups.id });
  await audit({ studioId: ctx.studio.id, userId: ctx.user.id, action: "setup.started", targetType: "setup", targetId: row.id, meta: { leadId: data.leadId } });
  return { ok: true as const, id: row.id };
}

export async function discardSetup(id: string) {
  const ctx = await requirePermission("projects.manage");
  if (!uuid.safeParse(id).success) return gone;
  const removed = await db
    .delete(projectSetups)
    .where(and(eq(projectSetups.studioId, ctx.studio.id), eq(projectSetups.id, id), isNull(projectSetups.completedProjectId)))
    .returning({ id: projectSetups.id });
  if (!removed[0]) return gone;
  await audit({ studioId: ctx.studio.id, userId: ctx.user.id, action: "setup.discarded", targetType: "setup", targetId: id });
  return { ok: true as const };
}

// Create: saves the last answers, then makes everything at once. Safe to press twice.
export async function createProjectFromSetup(id: string, input: unknown) {
  const ctx = await requirePermission("projects.manage");
  if (!uuid.safeParse(id).success) return gone;
  const existing = await getSetup(ctx.studio.id, id);
  if (!existing) return gone;
  const data = existing.completedProjectId ? readSetupData(existing.data) : readSetupData((input as { data?: unknown } | null)?.data ?? existing.data);
  for (const s of setupSteps) {
    const problems = checkStep(s.key, data);
    const first = Object.values(problems)[0];
    if (first) return { ok: false as const, formError: `${s.label}: ${first}.`, step: s.key };
  }
  if (!existing.completedProjectId) {
    await db
      .update(projectSetups)
      .set({ step: "review", data, leadId: data.start === "lead" ? data.leadId : null, updatedAt: new Date() })
      .where(and(eq(projectSetups.studioId, ctx.studio.id), eq(projectSetups.id, id)));
  }
  const canPrice = can({ platformRole: ctx.user.platformRole, role: ctx.role }, "studio.manage_pricing_policy");
  let result;
  try {
    result = await createFromSetup(ctx, { ...existing, data }, data, { canPrice });
  } catch (error) {
    console.error("Creating the project from a setup failed", safeError(error));
    return fail("The project could not be created just now. Nothing was changed. Try again in a moment.");
  }
  if (!result) return fail("That lead no longer exists.");
  if ("error" in result) return fail(result.error);

  const uploadPrefix = projectPrefix(ctx.studio.id, result.projectId);
  let next = `/projects/${result.projectId}`;
  if (result.proposalFirst && result.leadId) {
    // The proposal builder for the lead: its newest proposal if one is started, otherwise a new one.
    const [latest] = await db
      .select({ id: agreements.id })
      .from(agreements)
      .where(and(eq(agreements.studioId, ctx.studio.id), eq(agreements.leadId, result.leadId)))
      .orderBy(desc(agreements.version))
      .limit(1);
    const lead = await getLead(ctx.studio.id, result.leadId);
    const type = [data.project.type, lead?.proposalType].find((t): t is ProposalType => (proposalTypes as readonly string[]).includes(t ?? ""));
    if (latest) next = `/proposals/${latest.id}`;
    else if (type) {
      const started = await startAgreement({ leadId: result.leadId }, { type, notes: "" }).catch(() => null);
      next = started?.ok ? `/proposals/${started.id}` : `/leads/${result.leadId}#write-proposal`;
    } else next = `/leads/${result.leadId}#write-proposal`;
  }
  return { ok: true as const, projectId: result.projectId, projectName: result.projectName, portal: result.portal, next, uploadPrefix };
}

const documentSchema = z.object({
  projectId: z.uuid(),
  kind: z.enum(["plan", "other", "photo", "specification", "proposal"]),
  pathname: z.string().min(1).max(600),
  filename: z.string().trim().min(1).max(200),
  contentType: z.string().refine((t) => Boolean(uploadMeta.types[t]), "Unsupported file type"),
  sizeBytes: z.number().int().positive().max(uploadMeta.maxBytes),
});

// A file attached in the wizard, kept with the project's documents. It is stored as it is, not read by AI.
export async function registerSetupDocument(input: unknown) {
  const ctx = await requirePermission("projects.manage");
  const parsed = documentSchema.safeParse(input);
  if (!parsed.success) return fail("That file could not be saved. Try again from the project's Documents tab.");
  const d = parsed.data;
  if (!(await getProject(ctx.studio.id, d.projectId))) return fail("That project no longer exists.");
  if (!d.pathname.startsWith(projectPrefix(ctx.studio.id, d.projectId)) || d.pathname.includes("..")) return fail("That file could not be saved.");
  const [doc] = await db
    .insert(documents)
    .values({ studioId: ctx.studio.id, projectId: d.projectId, kind: d.kind, filename: d.filename, blobPathname: d.pathname, contentType: d.contentType, sizeBytes: d.sizeBytes, status: "stored", createdBy: ctx.user.id })
    .returning({ id: documents.id });
  await audit({ studioId: ctx.studio.id, userId: ctx.user.id, action: "document.imported", targetType: "document", targetId: doc.id, meta: { source: "setup" } });
  return { ok: true as const };
}

// Hides the setup checklist on one project, for everyone in the studio.
export async function dismissSetupChecklist(projectId: string) {
  const ctx = await requirePermission("projects.manage");
  if (!uuid.safeParse(projectId).success || !(await getProject(ctx.studio.id, projectId))) return fail("That project no longer exists.");
  await audit({ studioId: ctx.studio.id, userId: ctx.user.id, action: CHECKLIST_DISMISSED, targetType: "project", targetId: projectId });
  return { ok: true as const };
}
