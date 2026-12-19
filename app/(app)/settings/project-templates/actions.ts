"use server";

import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { requirePermission } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { audit } from "@/lib/db/audit";
import { taskTemplates } from "@/lib/db/schema";
import { listDesigners } from "@/lib/projects/designers";
import { savePlanningSettings } from "@/lib/planning/server";
import { getTemplate } from "@/lib/tasks/templates-server";
import { templateSchema } from "@/lib/validation/tasks";

// The studio's project templates are looked after by studio admins. Designers can apply one to a project.

const invalid = (error: z.ZodError) => ({ ok: false as const, fieldErrors: z.flattenError(error).fieldErrors as Record<string, string[] | undefined>, formError: error.issues[0]?.message ?? "Check the template and try again." });
const fail = (formError: string) => ({ ok: false as const, formError });
const gone = fail("That template no longer exists.");

export async function saveTemplate(templateId: string | null, input: unknown) {
  const parsed = templateSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const ctx = await requirePermission("studio.manage_team");
  const d = parsed.data;
  // A named person must be on this studio's team. Anyone else is dropped rather than saved.
  const team = new Set((await listDesigners(ctx.studio.id)).map((t) => t.id));
  const content = { phases: d.content.phases.map((p) => ({ ...p, tasks: p.tasks.map((t) => (t.assignee.kind === "person" && !team.has(t.assignee.userId) ? { ...t, assignee: { kind: "none" as const } } : t)) })) };
  if (!templateId) {
    const [row] = await db.insert(taskTemplates).values({ studioId: ctx.studio.id, name: d.name, description: d.description || null, content, createdBy: ctx.user.id }).returning({ id: taskTemplates.id });
    await audit({ studioId: ctx.studio.id, userId: ctx.user.id, action: "task.template_added", targetType: "studio", targetId: ctx.studio.id, meta: { name: d.name } });
    return { ok: true as const, id: row.id };
  }
  if (!z.uuid().safeParse(templateId).success || !(await getTemplate(ctx.studio.id, templateId))) return gone;
  await db
    .update(taskTemplates)
    .set({ name: d.name, description: d.description || null, content, updatedAt: new Date() })
    .where(and(eq(taskTemplates.studioId, ctx.studio.id), eq(taskTemplates.id, templateId), isNull(taskTemplates.archivedAt)));
  await audit({ studioId: ctx.studio.id, userId: ctx.user.id, action: "task.template_changed", targetType: "studio", targetId: ctx.studio.id, meta: { name: d.name } });
  return { ok: true as const, id: templateId };
}

/** Removes a template. Projects already made from it keep their tasks. */
export async function deleteTemplate(templateId: string) {
  const ctx = await requirePermission("studio.manage_team");
  const template = z.uuid().safeParse(templateId).success ? await getTemplate(ctx.studio.id, templateId) : null;
  if (!template) return gone;
  await db.update(taskTemplates).set({ archivedAt: new Date() }).where(and(eq(taskTemplates.studioId, ctx.studio.id), eq(taskTemplates.id, templateId)));
  await audit({ studioId: ctx.studio.id, userId: ctx.user.id, action: "task.template_removed", targetType: "studio", targetId: ctx.studio.id, meta: { name: template.name } });
  return { ok: true as const };
}

const planningDefaultsSchema = z.object({ leadTimeWeeks: z.coerce.number("Enter a number of weeks").int("Enter whole weeks").min(1, "Enter at least 1 week").max(52, "Enter at most 52 weeks") });

/** The studio's default lead time, used for any item whose supplier has none. Studio admins only. */
export async function savePlanningDefaults(input: unknown) {
  const parsed = planningDefaultsSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, formError: parsed.error.issues[0]?.message ?? "Check the lead time and try again." };
  const ctx = await requirePermission("studio.manage_team");
  await savePlanningSettings(ctx.studio.id, ctx.user.id, parsed.data.leadTimeWeeks * 7);
  return { ok: true as const };
}
