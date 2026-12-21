import "server-only";
import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { renders, roomSchemes } from "@/lib/db/schema";
import { checkPending, loadChecks } from "@/lib/renders/checks";
import type { SchemeState } from "./compare";
import { safeError } from "@/lib/log/safe-error";

// Where the work on a scheme is up to, written as it goes so the page can show it live. Writes happen one at a
// time and in order, and a failed write never stops the work itself.

export function progressWriter(studioId: string, schemeIds: string[]) {
  let chain: Promise<unknown> = Promise.resolve();
  let last: string | null | undefined;
  const say = (text: string | null) => {
    if (text === last || !schemeIds.length) return chain;
    last = text;
    chain = chain
      .then(() => db.update(roomSchemes).set({ progress: text }).where(and(eq(roomSchemes.studioId, studioId), inArray(roomSchemes.id, schemeIds))))
      .catch((error) => console.error("Could not record scheme progress", safeError(error)));
    return chain;
  };
  return { say, done: () => chain };
}

export async function setProgress(studioId: string, schemeIds: string[], text: string | null) {
  await progressWriter(studioId, schemeIds).say(text);
}

// The status of a few schemes and whether each is being rendered, for the page to check every few seconds.
export async function schemeStates(studioId: string, projectId: string, schemeIds: string[]): Promise<SchemeState[]> {
  if (!schemeIds.length) return [];
  const [rows, renderRows] = await Promise.all([
    db
      .select({ id: roomSchemes.id, status: roomSchemes.status, progress: roomSchemes.progress })
      .from(roomSchemes)
      .where(and(eq(roomSchemes.studioId, studioId), eq(roomSchemes.projectId, projectId), inArray(roomSchemes.id, schemeIds))),
    db
      .select({ id: renders.id, schemeId: renders.schemeId, status: renders.status })
      .from(renders)
      .where(and(eq(renders.studioId, studioId), inArray(renders.schemeId, schemeIds)))
      .orderBy(desc(renders.createdAt)),
  ]);
  const latest = rows.map((r) => renderRows.find((x) => x.schemeId === r.id));
  const checks = await loadChecks(studioId, latest.flatMap((x) => (x?.status === "ready" ? [x.id] : [])));
  return rows.map((r, i) => {
    const render = latest[i];
    return { ...r, rendering: render?.status === "generating", checking: render?.status === "ready" ? checkPending(checks.get(render.id)) : false };
  });
}
