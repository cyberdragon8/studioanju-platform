// The shape and order of the Needs Attention list. Pure, so the order can be tested and the list can be drawn anywhere.

// at_risk: goods that will arrive after the project's installation day. order_by: chosen items to order within a
// week, or already past their order by date (see lib/planning).
export const attentionKinds = ["overdue", "at_risk", "today", "order_by", "approval", "supplier"] as const;
export type AttentionKind = (typeof attentionKinds)[number];
export const attentionLabels: Record<AttentionKind, string> = { overdue: "Overdue", at_risk: "At Risk", today: "Due Today", order_by: "To Order", approval: "Client Approval", supplier: "Waiting on a Supplier" };

export type AttentionItem = {
  /** Stable across loads, such as "task:<id>". */
  id: string;
  kind: AttentionKind;
  title: string;
  detail: string;
  projectName: string;
  href: string;
  /** How many days it has been overdue or waiting. */
  days: number;
};

/** Overdue first, then at risk, due today, to order, approvals, then suppliers. Within a kind, whatever has waited longest comes first. */
export function attentionOrder(items: AttentionItem[]): AttentionItem[] {
  return [...items].sort((a, b) => attentionKinds.indexOf(a.kind) - attentionKinds.indexOf(b.kind) || b.days - a.days || a.title.localeCompare(b.title));
}

/** How many of each kind, for the line under the heading. */
export function attentionCounts(items: AttentionItem[]): Record<AttentionKind, number> {
  const counts: Record<AttentionKind, number> = { overdue: 0, at_risk: 0, today: 0, order_by: 0, approval: 0, supplier: 0 };
  for (const item of items) counts[item.kind]++;
  return counts;
}
