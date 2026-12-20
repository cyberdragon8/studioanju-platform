// Spotting supplier imports that have stopped moving. Pure, so the tests can check it. The cron acts on the answer
// (lib/scraping/stalls-server.ts): a run that has made no progress for STALL_MINUTES is started again once, and a
// run that stalls again is closed as failed, so it never blocks its supplier and shows as Failed with Retry.

import type { ScrapeLogEntry } from "@/lib/db/schema";
import { STALE_RUN_HOURS, WAITING_NOTE } from "./schedule";

/** No new log line or page for this long means the run has stalled. */
export const STALL_MINUTES = 20;
export const RESTART_NOTE = "Restarted after stalling";
export const STALLED_ERROR = "Stalled, will retry next update";

export type StallCandidate = {
  status: string;
  error: string | null;
  startedAt: Date;
  log: ScrapeLogEntry[];
};

/** The last sign of life: the newest log line, or when the run was given its place. */
export function lastActivity(run: Pick<StallCandidate, "startedAt" | "log">): Date {
  let latest = run.startedAt.getTime();
  for (const entry of run.log) {
    const at = Date.parse(entry.at);
    if (Number.isFinite(at) && at > latest) latest = at;
  }
  return new Date(latest);
}

export const wasRestarted = (log: ScrapeLogEntry[]) => log.some((e) => e.message === RESTART_NOTE);

/**
 * What to do with a run: nothing while it moves or is still waiting for a place, "restart" the first time it
 * stalls, "fail" when it stalls again after a restart or has been going longer than any run should.
 */
export function stallAction(run: StallCandidate, now: Date): "restart" | "fail" | null {
  const started = run.status === "running" || (run.status === "queued" && run.error !== WAITING_NOTE);
  if (!started) return null;
  if (now.getTime() - lastActivity(run).getTime() < STALL_MINUTES * 60 * 1000) return null;
  if (wasRestarted(run.log)) return "fail";
  if (now.getTime() - run.startedAt.getTime() > STALE_RUN_HOURS * 60 * 60 * 1000) return "fail";
  return "restart";
}
