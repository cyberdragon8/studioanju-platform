import "server-only";
import { and, desc, eq, gte, inArray, lt, or, sql } from "drizzle-orm";
import { cache } from "react";
import { db } from "@/lib/db";
import { auditLog, bills, documents, invoices, presentations, proposals, rooms, supplierRequests, suppliers, users } from "@/lib/db/schema";
import { describeActivity, type ActivityEntry, type ActivityItem } from "./activity-text";

// A project's activity, newest first, built from the audit log.
// Entries belong to a project in one of three ways, depending on how each action records itself:
// the project is the target, the project id is in the entry's details, or the target is something
// that belongs to the project (a presentation, document, proposal, supplier request, invoice or bill).
export async function loadProjectActivity(studioId: string, projectId: string, opts: { limit: number; canSeeCosts: boolean; from?: Date; to?: Date }): Promise<{ items: ActivityItem[]; more: boolean }> {
  const [roomRows, presentationRows, documentRows, proposalRows, requestRows, invoiceRows, billRows] = await Promise.all([
    db.select({ id: rooms.id, name: rooms.name }).from(rooms).where(and(eq(rooms.studioId, studioId), eq(rooms.projectId, projectId))),
    db.select({ id: presentations.id, title: presentations.title }).from(presentations).where(and(eq(presentations.studioId, studioId), eq(presentations.projectId, projectId))),
    db.select({ id: documents.id, filename: documents.filename }).from(documents).where(and(eq(documents.studioId, studioId), eq(documents.projectId, projectId))),
    db.select({ id: proposals.id }).from(proposals).where(and(eq(proposals.studioId, studioId), eq(proposals.projectId, projectId))),
    db
      .select({ id: supplierRequests.id, supplierName: suppliers.name })
      .from(supplierRequests)
      .innerJoin(suppliers, eq(supplierRequests.supplierId, suppliers.id))
      .where(and(eq(supplierRequests.studioId, studioId), eq(supplierRequests.projectId, projectId))),
    db.select({ id: invoices.id }).from(invoices).where(and(eq(invoices.studioId, studioId), eq(invoices.projectId, projectId))),
    db.select({ id: bills.id }).from(bills).where(and(eq(bills.studioId, studioId), eq(bills.projectId, projectId))),
  ]);

  const labels: Record<string, string> = {};
  for (const p of presentationRows) labels[p.id] = p.title;
  for (const d of documentRows) if (d.filename !== "Pasted Text") labels[d.id] = d.filename;
  for (const r of requestRows) labels[r.id] = r.supplierName;
  const owned = [...presentationRows, ...documentRows, ...proposalRows, ...requestRows, ...invoiceRows, ...billRows].map((r) => r.id);

  const rows = await db
    .select({
      id: auditLog.id,
      action: auditLog.action,
      targetType: auditLog.targetType,
      targetId: auditLog.targetId,
      meta: auditLog.meta,
      createdAt: auditLog.createdAt,
      actor: users.name,
    })
    .from(auditLog)
    .leftJoin(users, eq(auditLog.userId, users.id))
    .where(
      and(
        eq(auditLog.studioId, studioId),
        // An optional window, for the weekly summary. The end is not included.
        opts.from ? gte(auditLog.createdAt, opts.from) : undefined,
        opts.to ? lt(auditLog.createdAt, opts.to) : undefined,
        or(
          and(eq(auditLog.targetType, "project"), eq(auditLog.targetId, projectId)),
          sql`${auditLog.meta}->>'projectId' = ${projectId}`,
          owned.length ? inArray(auditLog.targetId, owned) : undefined,
        ),
      ),
    )
    .orderBy(desc(auditLog.createdAt))
    .limit(opts.limit + 1);

  const ctx = { projectId, rooms: roomRows, labels, canSeeCosts: opts.canSeeCosts };
  return { items: rows.slice(0, opts.limit).map((row: ActivityEntry) => describeActivity(row, ctx)), more: rows.length > opts.limit };
}

/** The latest activity, read once per request, for the Activity panel in the Overview's menu row. */
export const loadRecentActivity = cache((studioId: string, projectId: string, limit: number, canSeeCosts: boolean) => loadProjectActivity(studioId, projectId, { limit, canSeeCosts }));
