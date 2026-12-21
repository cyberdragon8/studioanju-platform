import "server-only";
import { and, eq } from "drizzle-orm";
import { after } from "next/server";
import { z } from "zod";
import { getContext } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { supplierRequestLines } from "@/lib/db/schema";
import { indexGroup, indexingEnabled, indexProject, indexRecords } from "./indexer";
import { groupFor } from "./sources";
import type { SourceType } from "./types";
import { safeError } from "@/lib/log/safe-error";

// Index on write. Server actions call these when they change something, and the index catches up straight after
// the response is sent, so nobody waits. Nothing here ever throws: a missed update is caught by the nightly job
// (app/api/cron/knowledge). The same change asked for twice at once runs once. Passages that did not change are
// skipped by hash, so calling this for an action that ended up changing nothing costs a few reads.

export type Target =
  // Every record of a project.
  | { projectId: string }
  // One kind of record for a project, such as its rooms after a selection changes.
  | { type: SourceType; projectId: string }
  // One record.
  | { type: SourceType; id: string }
  // An order, from one of its lines.
  | { orderLineId: string };

const pending = new Set<string>();
const isUuid = (v: unknown): v is string => z.uuid().safeParse(v).success;

// Runs the work once per label at a time, and never throws.
async function guarded(label: string, work: () => Promise<unknown>) {
  if (pending.has(label)) return;
  pending.add(label);
  try {
    await work();
  } catch (error) {
    console.error("Updating the assistant's index failed", label, safeError(error));
  } finally {
    pending.delete(label);
  }
}

const labelOf = (studioId: string, target: Target) => `${studioId}:${JSON.stringify(target)}`;

function valid(target: Target) {
  const ref = "orderLineId" in target ? target.orderLineId : "id" in target ? target.id : target.projectId;
  return isUuid(ref) || ("type" in target && (target.type === "help" || target.type === "lesson"));
}

async function run(studioId: string, target: Target) {
  if ("orderLineId" in target) {
    const [line] = await db
      .select({ requestId: supplierRequestLines.requestId })
      .from(supplierRequestLines)
      .where(and(eq(supplierRequestLines.studioId, studioId), eq(supplierRequestLines.id, target.orderLineId)))
      .limit(1);
    if (line) await indexRecords(studioId, "order", [line.requestId]);
    return;
  }
  if (!("type" in target)) return indexProject(studioId, target.projectId);
  if ("id" in target) return indexRecords(studioId, target.type, [target.id]);
  const group = groupFor(target.type);
  if (group?.projectScoped) await indexGroup(studioId, group, { projectId: target.projectId });
}

/** Refreshes the index for a studio's records once the current request is done. */
export function reindexLater(studioId: string, target: Target) {
  if (!indexingEnabled() || !valid(target)) return;
  const go = () => guarded(labelOf(studioId, target), () => run(studioId, target));
  try {
    after(go);
  } catch {
    // Outside a request (a script or a workflow step): run now, in the background.
    void go();
  }
}

/**
 * The same, for the signed in person's studio. Server actions call this first thing with the record they were
 * given. The studio comes from the session, so a record id from another studio simply matches nothing.
 */
export function reindexSoon(target: Target) {
  if (!indexingEnabled() || !valid(target)) return;
  try {
    after(async () => {
      const ctx = await getContext().catch(() => null);
      if (ctx && ctx.role !== "client") await guarded(labelOf(ctx.studio.id, target), () => run(ctx.studio.id, target));
    });
  } catch {
    // Not in a request: nothing to do.
  }
}

/** The same, waited for. For background jobs (workflow steps), which have no response to wait behind. */
export async function reindexNow(studioId: string, target: Target) {
  if (!indexingEnabled() || !valid(target)) return;
  await guarded(labelOf(studioId, target), () => run(studioId, target));
}
