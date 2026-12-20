import { and, eq, exists, isNull, ne, notExists, sql, type SQL } from "drizzle-orm";
import { agreements, auditLog, leads } from "@/lib/db/schema";
import { ENQUIRY_ACTION } from "./enquiry";

// Which website enquiries are still waiting for their first proposal, as a condition on the leads table. Kept
// apart from the query that runs it so the condition itself is unit tested without a database.

/**
 * Leads in this studio that came in through the website enquiry form (they carry the enquiry marker in the
 * activity log), have no proposal of any version yet, are not lost and are not a project already.
 */
export function enquiriesWithoutProposalWhere(studioId: string): SQL {
  return and(
    eq(leads.studioId, studioId),
    ne(leads.status, "lost"),
    isNull(leads.projectId),
    exists(
      sql`(select 1 from ${auditLog} where ${and(eq(auditLog.studioId, studioId), eq(auditLog.action, ENQUIRY_ACTION), eq(auditLog.targetType, "lead"), eq(auditLog.targetId, sql`${leads.id}::text`))})`,
    ),
    notExists(sql`(select 1 from ${agreements} where ${and(eq(agreements.studioId, studioId), eq(agreements.leadId, leads.id))})`),
  ) as SQL;
}

/** At most this many are listed. The count says how many are waiting in all. */
export const WAITING_LIMIT = 20;
