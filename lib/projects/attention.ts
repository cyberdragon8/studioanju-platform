import { formatDate } from "@/lib/format";
import type { ItemOrderBy, Risk } from "@/lib/planning/rules";
import { marginPercent } from "@/lib/pricing/guardrail";
import { formatMoney } from "@/lib/pricing/money";
import type { AlertKind } from "@/lib/sourcing/alerts";

// The Needs Attention card at the top of a project's overview rail: every outstanding problem on the project, one
// short row each, worst first. Pure, so the order, the cap and the empty state are tested without a database.

/** How many rows show before Show All. */
export const ATTENTION_SHOWN = 5;

/** The order rows are listed in: what will hurt the install first, then money, then gaps in the setup. */
export const projectAttentionKinds = [
  "at_risk",
  "overdue_milestone",
  "overdue_task",
  "order_by",
  "late_order",
  "invoice",
  "approval",
  "over_budget",
  "margin",
  "alert",
  "supplier_update",
  "no_install_date",
  "no_budget",
  "room_sizes",
] as const;
export type ProjectAttentionKind = (typeof projectAttentionKinds)[number];

/** Which small icon a row shows. The card maps each to a picture. */
export type AttentionIcon = "calendar" | "task" | "milestone" | "cart" | "truck" | "invoice" | "approval" | "budget" | "margin" | "tag" | "refresh" | "ruler";

export type ProjectAttentionRow = {
  /** Stable across loads, such as "task:<id>". */
  key: string;
  kind: ProjectAttentionKind;
  icon: AttentionIcon;
  title: string;
  /** One short line. */
  detail: string;
  href: string;
  /** The small button on the right, such as Set Date. */
  action: string;
  /** How long it has been late or waiting, so the worst of a kind comes first. */
  days: number;
};

export type AttentionInput = {
  projectId: string;
  today: string;
  /** From lib/planning. Null when the plan could not be read. */
  planning: {
    installDate: string | null;
    risks: Risk[];
    /** Chosen items to order within a week or already past their order by date, not already a risk. */
    orderSoon: ItemOrderBy[];
    /** Goods on order with an expected date before today that have not arrived. */
    lateLines: { id: string; requestId: string; productName: string; expectedDeliveryDate: string }[];
  } | null;
  /** Open tasks past their due date, milestones included. */
  overdueTasks: { id: string; title: string; dueDate: string; milestone: boolean }[];
  unsizedRooms: number;
  /** Null when budget figures are not shown to this person. */
  budget: { budgetCents: number | null; selectedCents: number } | null;
  /** Null when costs are hidden or the margin is fine. */
  margin: { marginBps: number | null; floorBps: number; level: "warn" | "block" } | null;
  alerts: { kind: AlertKind; count: number }[];
  /** Client approvals that have waited longer than they should. */
  approvals: { waiting: number; days: number } | null;
  /** Unpaid invoices past their due date. Empty when costs are hidden. */
  invoices: { id: string; title: string; dueDate: string; owingCents: number }[];
  /** Suppliers of this project's chosen products whose last catalogue update failed. */
  failedSuppliers: { id: string; name: string }[];
};

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const daysFrom = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
const late = (days: number) => (days === 1 ? "1 day late" : `${days} days late`);

const alertWords: Record<AlertKind, { one: string; many: string; detail: string }> = {
  price: { one: "Price Changed", many: "Prices Changed", detail: "since they were chosen" },
  out_of_stock: { one: "Product Out of Stock", many: "Products Out of Stock", detail: "chosen and now out of stock" },
  discontinued: { one: "Product Discontinued", many: "Products Discontinued", detail: "chosen and now discontinued" },
};

/** Worst first: by kind, then whatever has waited longest, then by title. */
export function attentionSort(rows: ProjectAttentionRow[]): ProjectAttentionRow[] {
  return [...rows].sort((a, b) => projectAttentionKinds.indexOf(a.kind) - projectAttentionKinds.indexOf(b.kind) || b.days - a.days || a.title.localeCompare(b.title));
}

/** Every outstanding problem on the project as a row, worst first. Empty when nothing needs attention. */
export function buildProjectAttention(input: AttentionInput): ProjectAttentionRow[] {
  const base = `/projects/${input.projectId}`;
  const rows: ProjectAttentionRow[] = [];
  const plan = input.planning;

  if (plan) {
    for (const r of plan.risks) {
      rows.push({
        key: `risk:${r.key}`,
        kind: "at_risk",
        icon: "truck",
        title: r.text,
        detail: `${plural(r.days, "day", "days")} after installation on ${plan.installDate ? formatDate(plan.installDate) : "the day"}`,
        href: r.requestId ? `${base}/orders/${r.requestId}` : `${base}/schedule`,
        action: r.requestId ? "Open Order" : "Review",
        days: r.days,
      });
    }
    for (const o of plan.orderSoon) {
      const overdue = daysFrom(o.date, input.today);
      rows.push({
        key: `order-by:${o.item.id}`,
        kind: "order_by",
        icon: "cart",
        title: `Order ${o.item.name}`,
        detail: overdue > 0 ? `Was due to be ordered ${formatDate(o.date)}` : o.date === input.today ? "Order today to arrive by installation" : `Order by ${formatDate(o.date)}`,
        href: `${base}/orders#order-by`,
        action: "Order",
        days: overdue,
      });
    }
    const risky = new Set(plan.risks.map((r) => r.lineId));
    for (const l of plan.lateLines) {
      if (risky.has(l.id)) continue;
      const days = daysFrom(l.expectedDeliveryDate, input.today);
      rows.push({ key: `late:${l.id}`, kind: "late_order", icon: "truck", title: `${l.productName} Is Late`, detail: `Expected ${formatDate(l.expectedDeliveryDate)}, ${late(days)}`, href: `${base}/orders/${l.requestId}`, action: "Chase", days });
    }
    if (!plan.installDate) {
      rows.push({ key: "no-install-date", kind: "no_install_date", icon: "calendar", title: "No Installation Date", detail: "Add a target date to plan order by dates", href: `${base}/edit#details-dates`, action: "Set Date", days: 0 });
    }
  }

  for (const t of input.overdueTasks) {
    const days = daysFrom(t.dueDate, input.today);
    if (days <= 0) continue;
    rows.push({
      key: `task:${t.id}`,
      kind: t.milestone ? "overdue_milestone" : "overdue_task",
      icon: t.milestone ? "milestone" : "task",
      title: t.title,
      detail: `${t.milestone ? "Milestone" : "Task"} due ${formatDate(t.dueDate)}, ${late(days)}`,
      href: `${base}/tasks/${t.id}`,
      action: "Open",
      days,
    });
  }

  for (const inv of input.invoices) {
    const days = daysFrom(inv.dueDate, input.today);
    if (days <= 0 || inv.owingCents <= 0) continue;
    rows.push({ key: `invoice:${inv.id}`, kind: "invoice", icon: "invoice", title: `Invoice Overdue: ${inv.title}`, detail: `${formatMoney(inv.owingCents)} owing, ${late(days)}`, href: `${base}/money`, action: "Open", days });
  }

  if (input.approvals && input.approvals.waiting > 0) {
    const { waiting, days } = input.approvals;
    rows.push({ key: "approvals", kind: "approval", icon: "approval", title: "Client Approvals Overdue", detail: `${plural(waiting, "item", "items")} waiting ${plural(days, "day", "days")}`, href: `${base}/approvals`, action: "Follow Up", days });
  }

  if (input.budget) {
    const { budgetCents, selectedCents } = input.budget;
    if (budgetCents == null || budgetCents <= 0) {
      rows.push({ key: "no-budget", kind: "no_budget", icon: "budget", title: "No Budget Set", detail: "Add the client budget to check choices", href: `${base}/edit`, action: "Add Budget", days: 0 });
    } else if (selectedCents > budgetCents) {
      rows.push({ key: "over-budget", kind: "over_budget", icon: "budget", title: "Over Budget", detail: `Selections are ${formatMoney(selectedCents - budgetCents)} over`, href: `${base}/budget`, action: "Review", days: 0 });
    }
  }

  if (input.margin) {
    const { marginBps, floorBps, level } = input.margin;
    rows.push({ key: "margin", kind: "margin", icon: "margin", title: level === "block" ? "Margin Below Minimum" : "Margin Below Guardrail", detail: `${marginPercent(marginBps)}, under ${marginPercent(floorBps)}`, href: `${base}/budget`, action: "Review", days: 0 });
  }

  for (const a of input.alerts) {
    if (a.count <= 0) continue;
    const words = alertWords[a.kind];
    rows.push({ key: `alert:${a.kind}`, kind: "alert", icon: "tag", title: a.count === 1 ? words.one : `${a.count} ${words.many}`, detail: `${plural(a.count, "product", "products")} ${words.detail}`, href: `${base}/alerts`, action: "Review", days: a.count });
  }

  for (const s of input.failedSuppliers) {
    rows.push({ key: `supplier:${s.id}`, kind: "supplier_update", icon: "refresh", title: `${s.name} Update Failed`, detail: "Prices and stock may be out of date", href: `/suppliers/${s.id}`, action: "Check", days: 0 });
  }

  if (input.unsizedRooms > 0) {
    rows.push({ key: "room-sizes", kind: "room_sizes", icon: "ruler", title: "Rooms Without Sizes", detail: `${plural(input.unsizedRooms, "room has", "rooms have")} no size yet`, href: `${base}/rooms`, action: "Add Sizes", days: input.unsizedRooms });
  }

  return attentionSort(rows);
}

/** The rows to show first and how many are tucked behind Show All. */
export function attentionShown(rows: ProjectAttentionRow[], limit = ATTENTION_SHOWN): { shown: ProjectAttentionRow[]; hidden: number } {
  return { shown: rows.slice(0, limit), hidden: Math.max(0, rows.length - limit) };
}
