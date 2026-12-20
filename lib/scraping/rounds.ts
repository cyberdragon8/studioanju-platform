// Update rounds: the supplier imports that ran together, and how the round reads in the Catalogue's status banner.
// Pure, so the tests can check them. No database columns of their own: a round is worked out from each run's
// trigger and start time.
//
//   "schedule"            a scheduled run. Runs started in the same night (noon to noon, Brisbane time) are one round.
//   "update_all:<id>"     a run queued by one press of Update All Suppliers. Same id, same round.
//   "retry:<round key>"   a run queued by Retry. It joins the round it retries and replaces that supplier's earlier run.
//   anything else         a run started by hand on a supplier's page. Not part of a round.

export type RoundRunStatus = "waiting" | "queued" | "running" | "succeeded" | "partial" | "failed";

export type RoundRun = {
  id: string;
  supplierId: string;
  supplierName: string;
  trigger: string;
  status: RoundRunStatus;
  startedAt: Date;
  finishedAt: Date | null;
  productsNew: number;
  /** Products read again that had changed. */
  productsChanged: number;
  /** Products skipped because nothing about them had moved. */
  productsUnchanged: number;
  pricesChanged: number;
  /** Products no longer listed by the supplier, marked as possibly discontinued. */
  discontinued: number;
  pagesFetched: number;
  /** A full refresh read every product again. Otherwise only new and changed ones were read. */
  fullRefresh: boolean;
  error: string | null;
};

export type SupplierRoundRow = RoundRun & { problem: string | null };

export type RoundSummary = {
  key: string;
  /** Update All, Retry or a scheduled night. */
  kind: "night" | "update_all";
  startedAt: Date;
  /** When the last supplier finished. Null while any are still to finish. */
  finishedAt: Date | null;
  suppliers: number;
  done: number;
  running: number;
  waiting: number;
  productsNew: number;
  productsChanged: number;
  productsUnchanged: number;
  pricesChanged: number;
  discontinued: number;
  /** Any run in the round was a full refresh. Retry keeps the same choice. */
  full: boolean;
  failed: { supplierId: string; name: string }[];
  rows: SupplierRoundRow[];
};

export type BannerState = "none" | "running" | "failed" | "clean";

const BRISBANE_OFFSET_MS = 10 * 60 * 60 * 1000;
const HALF_DAY_MS = 12 * 60 * 60 * 1000;

/** The date of the night a time belongs to, noon to noon in Brisbane, as YYYY-MM-DD. 2 am Monday is Sunday's night. */
export function nightOf(at: Date): string {
  return new Date(at.getTime() + BRISBANE_OFFSET_MS - HALF_DAY_MS).toISOString().slice(0, 10);
}

export const updateAllTrigger = (id: string) => `update_all:${id}`;
export const retryTrigger = (roundKey: string) => `retry:${roundKey}`;

/** The round a run belongs to, or null for a run started by hand. */
export function roundKeyOf(trigger: string, startedAt: Date): string | null {
  if (trigger === "schedule") return `night:${nightOf(startedAt)}`;
  if (trigger.startsWith("update_all:")) return `all:${trigger.slice("update_all:".length)}`;
  if (trigger.startsWith("retry:")) {
    const key = trigger.slice("retry:".length);
    return /^(night:\d{4}-\d{2}-\d{2}|all:[\w-]+)$/.test(key) ? key : null;
  }
  return null;
}

/** Whether a round key is one this code can retry into. */
export const isRoundKey = (key: string) => /^(night:\d{4}-\d{2}-\d{2}|all:[\w-]+)$/.test(key);

const active = (s: RoundRunStatus) => s === "waiting" || s === "queued" || s === "running";

/** What went wrong, in plain words, for a run that failed or finished with gaps. */
export function plainProblem(run: Pick<RoundRun, "status" | "error">): string | null {
  if (run.status === "succeeded" || active(run.status)) return null;
  const text = run.error?.trim();
  if (!text) return run.status === "failed" ? "Nothing could be read from the supplier's site." : "Some pages could not be read.";
  if (/timed? ?out|ETIMEDOUT|ECONNRESET|socket/i.test(text)) return "The supplier's site took too long to answer.";
  if (/\b403\b|forbidden|blocked/i.test(text) && !/robots/i.test(text)) return "The supplier's site turned the request away.";
  if (/\b404\b/.test(text)) return "A start page could not be found. Check the address in the import settings.";
  if (/\b5\d\d\b/.test(text)) return "The supplier's site had a problem of its own.";
  return text;
}

/** Groups runs into rounds and returns the latest round, by when it began. */
export function latestRound(runs: RoundRun[]): RoundSummary | null {
  const groups = new Map<string, RoundRun[]>();
  for (const run of runs) {
    const key = roundKeyOf(run.trigger, run.startedAt);
    if (!key) continue;
    const list = groups.get(key);
    if (list) list.push(run);
    else groups.set(key, [run]);
  }
  let best: { key: string; began: number } | null = null;
  for (const [key, list] of groups) {
    // A round began with its first run that was not a retry. A round of only retries began with its first retry.
    const own = list.filter((r) => !r.trigger.startsWith("retry:"));
    const began = Math.min(...(own.length ? own : list).map((r) => r.startedAt.getTime()));
    if (!best || began > best.began) best = { key, began };
  }
  return best ? summariseRound(best.key, groups.get(best.key)!) : null;
}

/** The round's figures, counting each supplier's latest run only, so a retry replaces the run it retried. */
export function summariseRound(key: string, runs: RoundRun[]): RoundSummary {
  const latest = new Map<string, RoundRun>();
  for (const run of runs) {
    const seen = latest.get(run.supplierId);
    if (!seen || run.startedAt > seen.startedAt) latest.set(run.supplierId, run);
  }
  const rows = [...latest.values()]
    .map((run): SupplierRoundRow => ({ ...run, problem: plainProblem(run) }))
    .sort((a, b) => order(a.status) - order(b.status) || a.supplierName.localeCompare(b.supplierName, "en-AU"));
  const finished = rows.filter((r) => !active(r.status));
  const stillGoing = rows.length - finished.length;
  const lastFinish = finished.reduce<number | null>((max, r) => (r.finishedAt && (max == null || r.finishedAt.getTime() > max) ? r.finishedAt.getTime() : max), null);
  return {
    key,
    kind: key.startsWith("all:") ? "update_all" : "night",
    startedAt: new Date(Math.min(...runs.map((r) => r.startedAt.getTime()))),
    finishedAt: stillGoing || lastFinish == null ? null : new Date(lastFinish),
    suppliers: rows.length,
    done: finished.length,
    running: rows.filter((r) => r.status === "running" || r.status === "queued").length,
    waiting: rows.filter((r) => r.status === "waiting").length,
    productsNew: sum(rows, "productsNew"),
    productsChanged: sum(rows, "productsChanged"),
    productsUnchanged: sum(rows, "productsUnchanged"),
    pricesChanged: sum(rows, "pricesChanged"),
    discontinued: sum(rows, "discontinued"),
    full: rows.some((r) => r.fullRefresh),
    failed: rows.filter((r) => r.status === "failed").map((r) => ({ supplierId: r.supplierId, name: r.supplierName })),
    rows,
  };
}

// Problems first, then what is still going, then the rest.
const order = (s: RoundRunStatus) => ({ failed: 0, partial: 1, running: 2, queued: 3, waiting: 4, succeeded: 5 })[s];
const sum = (rows: RoundRun[], field: "productsNew" | "productsChanged" | "productsUnchanged" | "pricesChanged" | "discontinued") => rows.reduce((n, r) => n + r[field], 0);

export function bannerState(round: RoundSummary | null): BannerState {
  if (!round) return "none";
  if (round.waiting + round.running > 0) return "running";
  return round.failed.length ? "failed" : "clean";
}

const plural = (n: number, one: string, many: string) => `${n.toLocaleString("en-AU")} ${n === 1 ? one : many}`;

const timeFormat = new Intl.DateTimeFormat("en-AU", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Australia/Brisbane" });
const weekdayFormat = new Intl.DateTimeFormat("en-AU", { weekday: "long", timeZone: "Australia/Brisbane" });
const dateFormat = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "short", timeZone: "Australia/Brisbane" });

/** "Monday 2:14 am" within the last six days, "2:14 am today", or "14 Dec 2:14 am" before that. */
export function whenText(at: Date, now: Date): string {
  const time = timeFormat.format(at).replace(/\s/g, " ").replace(/\b(AM|PM)\b/, (m) => m.toLowerCase());
  const day = (d: Date) => Math.floor((d.getTime() + BRISBANE_OFFSET_MS) / (24 * 60 * 60 * 1000));
  const daysAgo = day(now) - day(at);
  if (daysAgo === 0) return `${time} today`;
  if (daysAgo > 0 && daysAgo < 7) return `${weekdayFormat.format(at)} ${time}`;
  return `${dateFormat.format(at)} ${time}`;
}

/** Names in a list: "RJ Living, Living Edge and Space", with the rest counted after five. */
export function nameList(names: string[]): string {
  const shown = names.slice(0, 5);
  const rest = names.length - shown.length;
  if (rest > 0) return `${shown.join(", ")} and ${plural(rest, "other", "others")}`;
  return shown.length <= 1 ? (shown[0] ?? "") : `${shown.slice(0, -1).join(", ")} and ${shown.at(-1)}`;
}

/** The banner's one line. */
export function bannerText(round: RoundSummary | null, now: Date): string {
  const state = bannerState(round);
  if (!round || state === "none") return "No catalogue updates yet. Suppliers update on Sunday night, or press Update All Suppliers.";
  if (state === "running") return `Updating ${round.done.toLocaleString("en-AU")} of ${plural(round.suppliers, "supplier", "suppliers")}, ${round.running.toLocaleString("en-AU")} running.`;
  const when = whenText(round.finishedAt ?? round.startedAt, now);
  if (state === "failed") return `Last update ${when}. ${plural(round.failed.length, "supplier", "suppliers")} failed: ${nameList(round.failed.map((f) => f.name))}.`;
  return `Catalogue updated ${when}. ${plural(round.suppliers, "supplier", "suppliers")}: ${runFigures(round)}.`;
}

/** "12 new, 30 changed, 840 unchanged, 3 price changes, 2 possibly discontinued", for a run or a whole round. */
export function runFigures(run: Pick<RoundRun, "productsNew" | "productsChanged" | "productsUnchanged" | "pricesChanged" | "discontinued">): string {
  const n = (v: number) => v.toLocaleString("en-AU");
  return [`${n(run.productsNew)} new`, `${n(run.productsChanged)} changed`, `${n(run.productsUnchanged)} unchanged`, plural(run.pricesChanged, "price change", "price changes"), `${n(run.discontinued)} possibly discontinued`].join(", ");
}

/** "under a minute", "14 min", "1 hr 5 min": how long a supplier took. */
export function durationText(ms: number): string {
  const minutes = Math.round(ms / 60000);
  if (minutes < 1) return "under a minute";
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return `${hours} hr${rest ? ` ${rest} min` : ""}`;
}

export type DrawerRow = SupplierRoundRow & { group: "running" | "failed" | "waiting" | "done"; queuePosition: number | null };

const groupOf = (s: RoundRunStatus): DrawerRow["group"] => (s === "running" || s === "queued" ? "running" : s === "failed" || s === "partial" ? "failed" : s === "waiting" ? "waiting" : "done");
const groupRank = { running: 0, failed: 1, waiting: 2, done: 3 } as const;

/**
 * The rows for See Details: running first, then failed (and finished with gaps), then waiting, then done. Waiting rows
 * carry their place in the queue, first to start being 1, in the order they were queued.
 */
export function drawerRows(rows: SupplierRoundRow[]): DrawerRow[] {
  const waiting = rows.filter((r) => r.status === "waiting").sort((a, b) => new Date(a.startedAt).getTime() - new Date(b.startedAt).getTime() || a.supplierName.localeCompare(b.supplierName, "en-AU"));
  const position = new Map(waiting.map((r, i) => [r.id, i + 1]));
  return rows
    .map((r): DrawerRow => ({ ...r, group: groupOf(r.status), queuePosition: position.get(r.id) ?? null }))
    .sort((a, b) => groupRank[a.group] - groupRank[b.group] || (a.queuePosition ?? 0) - (b.queuePosition ?? 0) || a.supplierName.localeCompare(b.supplierName, "en-AU"));
}
