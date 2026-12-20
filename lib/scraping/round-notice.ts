// The summary sent when a supplier update round finishes: when a round counts as finished, who gets it, and what
// it says. Pure, so the tests can check them. The sending is in round-notice-server.ts, the email wording in
// lib/email/templates.ts (supplierUpdateFinishedEmail).

import { nightOf, type RoundSummary } from "./rounds";

/** Where the notice and the email take you: the Catalogue with See Details open. */
export const ROUND_NOTICE_HREF = "/catalogue?updates=open";
/** A round that finished longer ago than this is not announced, so turning this on never sends old news. */
export const NOTICE_WINDOW_HOURS = 12;

export type NoticeSupplierLine = {
  supplierId: string;
  name: string;
  status: "succeeded" | "partial" | "failed";
  productsNew: number;
  productsChanged: number;
  pricesChanged: number;
  discontinued: number;
  /** What went wrong, in plain words, for a supplier that failed or finished with gaps. */
  problem: string | null;
};

/** A price change on a product chosen on a project, raised as an alert by this round. */
export type NoticePriceAlert = { productName: string; supplierName: string; projectName: string; oldCents: number | null; newCents: number | null };

export type NoticeSummary = {
  roundKey: string;
  title: string;
  full: boolean;
  startedAt: string;
  finishedAt: string;
  suppliers: number;
  failed: number;
  totals: { productsNew: number; productsChanged: number; pricesChanged: number; discontinued: number };
  lines: NoticeSupplierLine[];
  priceAlerts: NoticePriceAlert[];
  /** Every price alert the round raised. priceAlerts holds the first few. */
  priceAlertCount: number;
};

const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

/** "Sunday Night Update" for a scheduled night, "Update All Suppliers" for a press of the button. */
export function roundTitle(key: string): string {
  if (key.startsWith("all:")) return "Update All Suppliers";
  const date = key.match(/^night:(\d{4}-\d{2}-\d{2})$/)?.[1];
  return date ? `${weekdays[new Date(`${date}T00:00:00Z`).getUTCDay()]} Night Update` : "Supplier Update";
}

/**
 * Whether a round has finished: every supplier in it is done or failed, and for a scheduled night, no supplier is
 * still to start later that night. slotsStillToCome counts the studio's scheduled suppliers whose time that night
 * has not come yet.
 */
export function isRoundFinished(round: RoundSummary | null, slotsStillToCome = 0): round is RoundSummary & { finishedAt: Date } {
  if (!round || !round.suppliers || round.finishedAt == null) return false;
  if (round.waiting + round.running > 0 || round.done < round.suppliers) return false;
  return round.kind === "update_all" || slotsStillToCome === 0;
}

/** Whether a scheduled supplier's next time still belongs to the round's night, so the night is not over yet. */
export function slotStillToCome(roundKey: string, nextRunAt: Date | null): boolean {
  const night = roundKey.match(/^night:(\d{4}-\d{2}-\d{2})$/)?.[1];
  if (!night || !nextRunAt) return false;
  return nightOf(nextRunAt) <= night;
}

/** Recent enough to announce. */
export const withinNoticeWindow = (finishedAt: Date, now: Date) => now.getTime() - finishedAt.getTime() <= NOTICE_WINDOW_HOURS * 60 * 60 * 1000;

export type StudioMember = { userId: string; role: "studio_admin" | "designer" | "client" };

/**
 * Who gets the summary, as user ids. The people ticked under Settings, Suppliers, or every studio admin when nobody
 * has chosen. Clients never get it. An Update All round also goes to the person who pressed the button. When
 * everyone ticked has left the studio, it falls back to the studio admins so the summary is never lost.
 */
export function summaryRecipients(input: { members: StudioMember[]; chosen: string[] | null | undefined; presserId?: string | null; kind: RoundSummary["kind"] }): string[] {
  const team = input.members.filter((m) => m.role !== "client");
  const ids = new Set(team.map((m) => m.userId));
  const admins = team.filter((m) => m.role === "studio_admin").map((m) => m.userId);
  const chosen = input.chosen ? input.chosen.filter((id) => ids.has(id)) : null;
  const out = new Set(chosen?.length ? chosen : admins);
  if (input.kind === "update_all" && input.presserId && ids.has(input.presserId)) out.add(input.presserId);
  return [...out];
}

const MAX_PRICE_ALERTS = 10;

/** The figures kept with the notice and used for the email, from a finished round and the price alerts it raised. */
export function buildNoticeSummary(round: RoundSummary & { finishedAt: Date }, priceAlerts: NoticePriceAlert[]): NoticeSummary {
  const lines: NoticeSupplierLine[] = round.rows
    .map((r) => ({
      supplierId: r.supplierId,
      name: r.supplierName,
      status: r.status === "failed" ? ("failed" as const) : r.status === "partial" ? ("partial" as const) : ("succeeded" as const),
      productsNew: r.productsNew,
      productsChanged: r.productsChanged,
      pricesChanged: r.pricesChanged,
      discontinued: r.discontinued,
      problem: r.problem,
    }))
    // Failures first, so they are seen, then by name.
    .sort((a, b) => Number(b.status === "failed") - Number(a.status === "failed") || a.name.localeCompare(b.name, "en-AU"));
  return {
    roundKey: round.key,
    title: roundTitle(round.key),
    full: round.full,
    startedAt: round.startedAt.toISOString(),
    finishedAt: round.finishedAt.toISOString(),
    suppliers: round.suppliers,
    failed: round.failed.length,
    totals: { productsNew: round.productsNew, productsChanged: round.productsChanged, pricesChanged: round.pricesChanged, discontinued: round.discontinued },
    lines,
    priceAlerts: priceAlerts.slice(0, MAX_PRICE_ALERTS),
    priceAlertCount: priceAlerts.length,
  };
}

const n = (v: number) => v.toLocaleString("en-AU");
const plural = (v: number, one: string, many: string) => `${n(v)} ${v === 1 ? one : many}`;

/** "12 new, 30 changed, 3 price changes, 2 possibly discontinued", leaving out what is nothing. "No changes" when all are. */
export function changeText(t: NoticeSummary["totals"]): string {
  const parts = [t.productsNew ? `${n(t.productsNew)} new` : null, t.productsChanged ? `${n(t.productsChanged)} changed` : null, t.pricesChanged ? plural(t.pricesChanged, "price change", "price changes") : null, t.discontinued ? `${n(t.discontinued)} possibly discontinued` : null].filter(Boolean);
  return parts.length ? parts.join(", ") : "no changes";
}

/** The notice's one line in the inbox. */
export function noticeDetail(s: NoticeSummary): string {
  const head = `${plural(s.suppliers, "supplier", "suppliers")}: ${changeText(s.totals)}.`;
  const alerts = s.priceAlertCount ? ` ${plural(s.priceAlertCount, "price change", "price changes")} on products in projects.` : "";
  const failed = s.failed ? ` ${n(s.failed)} failed: ${s.lines.filter((l) => l.status === "failed").map((l) => l.name).slice(0, 3).join(", ")}${s.failed > 3 ? " and others" : ""}.` : "";
  return `${head}${alerts}${failed}`;
}

/** The notice's title in the inbox and the email's subject. */
export const NOTICE_TITLE = "Supplier Update Finished";
