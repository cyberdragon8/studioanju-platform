"use server";

import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { requirePermission } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { audit } from "@/lib/db/audit";
import { contactProjects, contacts, projects } from "@/lib/db/schema";
import { tradeSchema } from "@/lib/validation/mail";

// Trade contacts: builders, electricians, painters and so on. Studio admins and designers only, within the studio.

const uuid = z.uuid();
const fail = (formError: string) => ({ ok: false as const, formError });
const invalid = (error: z.ZodError) => ({ ok: false as const, fieldErrors: z.flattenError(error).fieldErrors as Record<string, string[] | undefined> });

export async function saveTrade(contactId: string | null, input: unknown) {
  const parsed = tradeSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const ctx = await requirePermission("projects.manage");
  const d = parsed.data;
  const values = { name: d.name, company: d.company || null, tradeType: d.tradeType, email: d.email.toLowerCase() || null, phone: d.phone || null, notes: d.notes || null, updatedAt: new Date() };
  if (contactId) {
    if (!uuid.safeParse(contactId).success) return fail("That contact no longer exists.");
    const updated = await db.update(contacts).set(values).where(and(eq(contacts.studioId, ctx.studio.id), eq(contacts.id, contactId))).returning({ id: contacts.id });
    if (!updated.length) return fail("That contact no longer exists.");
    return { ok: true as const, contactId };
  }
  const [created] = await db.insert(contacts).values({ studioId: ctx.studio.id, createdBy: ctx.user.id, ...values }).returning({ id: contacts.id });
  await audit({ studioId: ctx.studio.id, userId: ctx.user.id, action: "contact.created", targetType: "contact", targetId: created.id });
  return { ok: true as const, contactId: created.id };
}

export async function deleteTrade(contactId: string) {
  const ctx = await requirePermission("projects.manage");
  if (!uuid.safeParse(contactId).success) return fail("That contact no longer exists.");
  const deleted = await db.delete(contacts).where(and(eq(contacts.studioId, ctx.studio.id), eq(contacts.id, contactId))).returning({ id: contacts.id });
  return deleted.length ? { ok: true as const } : fail("That contact no longer exists.");
}

/** Puts a tradesperson on a project, so they are suggested when emailing about it and their mail files there. */
export async function linkTrade(contactId: string, projectId: string) {
  const ctx = await requirePermission("projects.manage");
  if (!uuid.safeParse(contactId).success || !uuid.safeParse(projectId).success) return fail("Choose a project.");
  const [[contact], [project]] = await Promise.all([
    db.select({ id: contacts.id }).from(contacts).where(and(eq(contacts.studioId, ctx.studio.id), eq(contacts.id, contactId))).limit(1),
    db.select({ id: projects.id }).from(projects).where(and(eq(projects.studioId, ctx.studio.id), eq(projects.id, projectId))).limit(1),
  ]);
  if (!contact || !project) return fail("That contact or project no longer exists.");
  await db.insert(contactProjects).values({ studioId: ctx.studio.id, contactId, projectId }).onConflictDoNothing();
  return { ok: true as const };
}

export async function unlinkTrade(contactId: string, projectId: string) {
  const ctx = await requirePermission("projects.manage");
  if (!uuid.safeParse(contactId).success || !uuid.safeParse(projectId).success) return fail("That link no longer exists.");
  await db.delete(contactProjects).where(and(eq(contactProjects.studioId, ctx.studio.id), eq(contactProjects.contactId, contactId), eq(contactProjects.projectId, projectId)));
  return { ok: true as const };
}
