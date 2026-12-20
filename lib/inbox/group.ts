// The pure parts of the inbox: item shape, labels, sorting, what counts as new, and grouping by day.
// Nothing here touches the database, so it is shared by the server, the bell and the tests.

export type InboxKind = "enquiry" | "message" | "mail" | "comment" | "decision" | "signature" | "supplier" | "supplier_update" | "price_alert" | "sample" | "render" | "scheme" | "plan" | "document" | "invoice" | "bill" | "task";

export type InboxItem = {
  /** Stable across loads, such as "comment:<id>", so React keys and tests can rely on it. */
  id: string;
  kind: InboxKind;
  title: string;
  detail: string;
  projectName: string;
  /** When it happened, as an ISO string so it can cross from server to browser. */
  at: string;
  href: string;
  /** Something went wrong or is late, rather than simply finished. */
  problem?: boolean;
  /** A shortcut shown beside the item on the inbox page, such as Start Proposal on a website enquiry. */
  action?: { label: string; href: string };
  /** A second, quieter shortcut beside the first, such as Set Up Project on a website enquiry. */
  secondary?: { label: string; href: string };
};

/** The filter chips on the inbox page. Several kinds can share a chip. */
export const inboxFilters = [
  { key: "enquiry", label: "Enquiries", kinds: ["enquiry"] },
  { key: "message", label: "Messages", kinds: ["message"] },
  { key: "mail", label: "Project Mail", kinds: ["mail"] },
  { key: "comment", label: "Comments", kinds: ["comment"] },
  { key: "decision", label: "Decisions and Signatures", kinds: ["decision", "signature"] },
  { key: "supplier", label: "Suppliers", kinds: ["supplier", "supplier_update"] },
  { key: "sourcing", label: "Prices and Samples", kinds: ["price_alert", "sample"] },
  { key: "render", label: "Renders", kinds: ["render"] },
  { key: "scheme", label: "Schemes", kinds: ["scheme"] },
  { key: "plan", label: "Plans and Documents", kinds: ["plan", "document"] },
  { key: "money", label: "Invoices and Bills", kinds: ["invoice", "bill"] },
  { key: "task", label: "Tasks", kinds: ["task"] },
] as const satisfies readonly { key: string; label: string; kinds: readonly InboxKind[] }[];

export type InboxFilterKey = (typeof inboxFilters)[number]["key"];

/** Fails to compile when a kind is added without a filter chip to find it under. */
export const everyKindHasAFilter: [InboxKind] extends [(typeof inboxFilters)[number]["kinds"][number]] ? true : never = true;

export function isFilterKey(value: unknown): value is InboxFilterKey {
  return typeof value === "string" && inboxFilters.some((f) => f.key === value);
}

export function filterItems(items: InboxItem[], key: InboxFilterKey | null | undefined): InboxItem[] {
  if (!key) return items;
  const filter = inboxFilters.find((f) => f.key === key);
  if (!filter) return items;
  const kinds: readonly InboxKind[] = filter.kinds;
  return items.filter((i) => kinds.includes(i.kind));
}

/** Newest first. Items at the same moment keep a stable order by id. */
export function sortNewestFirst(items: InboxItem[]): InboxItem[] {
  return [...items].sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || a.id.localeCompare(b.id));
}

/** An item is new when it happened after the person last marked the inbox as seen. Never seen means all are new. */
export function isUnread(item: Pick<InboxItem, "at">, seenAt: Date | string | null | undefined): boolean {
  if (!seenAt) return true;
  return Date.parse(item.at) > new Date(seenAt).getTime();
}

export function countUnread(items: Pick<InboxItem, "at">[], seenAt: Date | string | null | undefined): number {
  return items.filter((i) => isUnread(i, seenAt)).length;
}

export type InboxGroupLabel = "Today" | "This Week" | "Earlier";
export type InboxGroup = { label: InboxGroupLabel; items: InboxItem[] };

const DAY = 24 * 60 * 60 * 1000;

/** The calendar day of a moment in a time zone, as days since 1970, so two moments can be compared by day. */
function dayNumber(at: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone }).format(at);
  return Math.round(Date.parse(`${parts}T00:00:00Z`) / DAY);
}

/**
 * Splits items into Today, This Week (the six days before today) and Earlier, by the calendar in the given time
 * zone. Items keep their order within each group. Empty groups are left out. Anything dated in the future counts
 * as today.
 */
export function groupByWhen(items: InboxItem[], now: Date, timeZone = "Australia/Brisbane"): InboxGroup[] {
  const today = dayNumber(now, timeZone);
  const groups: Record<InboxGroupLabel, InboxItem[]> = { Today: [], "This Week": [], Earlier: [] };
  for (const item of items) {
    const ago = today - dayNumber(new Date(item.at), timeZone);
    groups[ago <= 0 ? "Today" : ago < 7 ? "This Week" : "Earlier"].push(item);
  }
  return (["Today", "This Week", "Earlier"] as const).filter((label) => groups[label].length).map((label) => ({ label, items: groups[label] }));
}

/** A short "when" for a row: a time today, a weekday this week, a date before that. */
export function whenLabel(at: string, now: Date, timeZone = "Australia/Brisbane"): string {
  const date = new Date(at);
  const ago = dayNumber(now, timeZone) - dayNumber(date, timeZone);
  if (ago <= 0) return new Intl.DateTimeFormat("en-AU", { hour: "numeric", minute: "2-digit", timeZone }).format(date);
  if (ago === 1) return "Yesterday";
  if (ago < 7) return new Intl.DateTimeFormat("en-AU", { weekday: "long", timeZone }).format(date);
  return new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "short", timeZone }).format(date);
}

/** Trims text to one line of about the given length, ending on a word. */
export function oneLine(text: string | null | undefined, max = 140): string {
  const flat = (text ?? "").replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,.;:]+$/, "")}...`;
}

export type SchemeRow = { id: string; batchId: string; status: "proposing" | "ready" | "failed" | "chosen" | "set_aside"; error: string | null; createdAt: Date; projectId: string; projectName: string; roomId: string; roomName: string };

/**
 * One inbox item per batch of proposed schemes that has finished and is still waiting on the designer.
 * A batch still being made, or one where a scheme has been chosen or all were set aside, needs nothing.
 */
export function schemeBatchItems(rows: SchemeRow[]): InboxItem[] {
  const batches = new Map<string, SchemeRow[]>();
  for (const row of rows) batches.set(row.batchId, [...(batches.get(row.batchId) ?? []), row]);
  const items: InboxItem[] = [];
  for (const [batchId, batch] of batches) {
    if (batch.some((s) => s.status === "proposing" || s.status === "chosen")) continue;
    const ready = batch.filter((s) => s.status === "ready").length;
    const failed = batch.filter((s) => s.status === "failed");
    if (!ready && !failed.length) continue;
    const first = batch[0];
    const at = new Date(Math.max(...batch.map((s) => s.createdAt.getTime()))).toISOString();
    items.push({
      id: `scheme:${batchId}`,
      kind: "scheme",
      title: ready ? `Schemes Ready for ${first.roomName}` : `Schemes Failed for ${first.roomName}`,
      detail: ready ? `${ready === 1 ? "One scheme is" : `${ready} schemes are`} ready to compare and choose from.` : oneLine(failed[0].error) || "The schemes could not be made. Try proposing again.",
      projectName: first.projectName,
      at,
      href: `/projects/${first.projectId}/rooms/${first.roomId}/schemes`,
      problem: !ready,
    });
  }
  return items;
}

/** The moment an invoice becomes overdue: the start of the day after it was due, in the studio's time zone. */
export function overdueFrom(dueDate: string): string {
  const next = new Date(Date.parse(`${dueDate}T00:00:00Z`) + DAY).toISOString().slice(0, 10);
  // Brisbane has no daylight saving, so midnight there is always 14:00 UTC the day before.
  return new Date(Date.parse(`${next}T00:00:00+10:00`)).toISOString();
}

/** Today's date in Brisbane as YYYY-MM-DD, for comparing with date only columns. */
export function todayIn(now: Date, timeZone = "Australia/Brisbane"): string {
  return new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone }).format(now);
}

/**
 * Folds repeats of the same thing on the same project (for example two batches of schemes ready for one room)
 * into one entry with a count, keeping the newest. Order is kept.
 */
export function foldRepeats<T extends Pick<InboxItem, "kind" | "title" | "projectName">>(items: T[]): { item: T; count: number }[] {
  const out: { item: T; count: number }[] = [];
  const seen = new Map<string, { item: T; count: number }>();
  for (const item of items) {
    const key = `${item.kind}|${item.title}|${item.projectName}`;
    const found = seen.get(key);
    if (found) {
      found.count++;
      continue;
    }
    const entry = { item, count: 1 };
    seen.set(key, entry);
    out.push(entry);
  }
  return out;
}
