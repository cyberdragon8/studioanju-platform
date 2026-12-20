import { describe, expect, it } from "vitest";
import { lastActivity, RESTART_NOTE, STALLED_ERROR, stallAction, type StallCandidate } from "@/lib/scraping/stalls";
import { plainProblem } from "@/lib/scraping/rounds";
import { WAITING_NOTE } from "@/lib/scraping/schedule";

// The watchdog for supplier imports that stopped moving: started again once, then closed as failed.

const now = new Date("2026-12-21T14:30:00Z");
const minsAgo = (m: number) => new Date(now.getTime() - m * 60 * 1000);
const run = (over: Partial<StallCandidate>): StallCandidate => ({ status: "queued", error: null, startedAt: minsAgo(50), log: [], ...over });

describe("spotting a stalled import", () => {
  it("restarts a run that was given its place but never began", () => {
    expect(stallAction(run({}), now)).toBe("restart");
  });

  it("restarts a running import with no new log line for 20 minutes", () => {
    expect(stallAction(run({ status: "running", log: [{ at: minsAgo(25).toISOString(), message: "Read 10 pages" }] }), now)).toBe("restart");
  });

  it("leaves an import alone while it is moving", () => {
    expect(stallAction(run({ status: "running", log: [{ at: minsAgo(3).toISOString(), message: "Read 10 pages" }] }), now)).toBeNull();
    expect(stallAction(run({ startedAt: minsAgo(10) }), now)).toBeNull();
  });

  it("never touches a run still waiting for a place, or one that has finished", () => {
    expect(stallAction(run({ error: WAITING_NOTE, startedAt: minsAgo(600) }), now)).toBeNull();
    for (const status of ["succeeded", "partial", "failed"]) expect(stallAction(run({ status }), now)).toBeNull();
  });

  it("fails a run that stalls again after its restart", () => {
    const restarted = [{ at: minsAgo(21).toISOString(), message: RESTART_NOTE }];
    expect(stallAction(run({ log: restarted }), now)).toBe("fail");
    // Within 20 minutes of the restart it is given its chance.
    expect(stallAction(run({ log: [{ at: minsAgo(5).toISOString(), message: RESTART_NOTE }] }), now)).toBeNull();
  });

  it("fails a run older than any run should be, rather than restarting it", () => {
    expect(stallAction(run({ startedAt: minsAgo(60 * 7) }), now)).toBe("fail");
  });

  it("takes the newest log line as the last sign of life", () => {
    expect(lastActivity(run({ log: [{ at: minsAgo(40).toISOString(), message: "a" }, { at: "not a time", message: "b" }, { at: minsAgo(30).toISOString(), message: "c" }] }))).toEqual(minsAgo(30));
    expect(lastActivity(run({}))).toEqual(minsAgo(50));
  });

  it("reads as Failed with its reason in See Details", () => {
    expect(plainProblem({ status: "failed", error: STALLED_ERROR })).toBe("Stalled, will retry next update");
  });
});
