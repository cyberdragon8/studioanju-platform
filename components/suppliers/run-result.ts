// How an import's result reads in the suppliers list, on a supplier's page and in its import history.
// Plain data, so server and client components share one set of words and colours.

export type RunStatus = "queued" | "running" | "succeeded" | "partial" | "failed";
export type RunTone = "good" | "ochre" | "warn" | "brand" | "neutral";

export const runResult: Record<RunStatus, { label: string; tone: RunTone; text: string }> = {
  succeeded: { label: "Imported", tone: "good", text: "Everything was read." },
  partial: { label: "Partial", tone: "ochre", text: "Some pages could not be read, or the product limit was reached. What was read is saved." },
  failed: { label: "Failed", tone: "warn", text: "Nothing could be read." },
  running: { label: "Running", tone: "brand", text: "Reading the supplier's site now." },
  queued: { label: "Waiting", tone: "neutral", text: "About to start." },
};

export const isActiveRun = (status: string) => status === "running" || status === "queued";

const plural = (n: number, one: string, many: string) => `${n.toLocaleString("en-AU")} ${n === 1 ? one : many}`;

/** "12 new, 30 changed, 840 unchanged, 1 price change", the short line under a finished import. */
export function runCounts(run: { productsNew: number; productsChanged: number; productsUnchanged: number; pricesChanged: number }) {
  const n = (v: number) => v.toLocaleString("en-AU");
  return `${n(run.productsNew)} new, ${n(run.productsChanged)} changed, ${n(run.productsUnchanged)} unchanged, ${plural(run.pricesChanged, "price change", "price changes")}`;
}

/** How long an import took, in words: "40 sec", "3 min", "1 hr 12 min". */
export function runDuration(startedAt: Date, finishedAt: Date | null) {
  if (!finishedAt) return null;
  const seconds = Math.max(0, Math.round((finishedAt.getTime() - startedAt.getTime()) / 1000));
  if (seconds < 60) return `${seconds} sec`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return minutes % 60 ? `${hours} hr ${minutes % 60} min` : `${hours} hr`;
}
