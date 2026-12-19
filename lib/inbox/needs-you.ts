import type { AttentionItem } from "@/lib/tasks/attention-items";
import { sortNewestFirst, type InboxItem, type InboxKind } from "./group";

// The Needs You tab of the Inbox: only what is waiting on a person, most urgent first, then newest. Built from the
// Activity feed, drafts waiting for approval and the Needs Attention list. Pure, so the order is tested.

/** Activity kinds that wait on someone in the studio: replies, comments, decisions, enquiries and supplier answers. */
export const needsYouKinds: readonly InboxKind[] = ["mail", "message", "comment", "decision", "enquiry", "supplier"];

export type DraftRow = { id: string; subject: string; projectName: string | null; lastMessageAt: Date | string; draftCount: number };

const DAY = 24 * 60 * 60 * 1000;

export function buildNeedsYou(input: { feed: InboxItem[]; drafts: DraftRow[]; attention: AttentionItem[]; now: Date }): { urgent: InboxItem[]; rest: InboxItem[] } {
  const items: InboxItem[] = input.feed.filter((i) => needsYouKinds.includes(i.kind));
  const have = new Set(items.map((i) => i.id));
  for (const d of input.drafts) {
    const id = `draft:${d.id}`;
    if (have.has(id)) continue;
    items.push({
      id,
      kind: "mail",
      title: d.draftCount > 1 ? `${d.draftCount} Drafts to Approve` : "Draft to Approve",
      detail: d.subject,
      projectName: d.projectName ?? "No Project",
      at: new Date(d.lastMessageAt).toISOString(),
      href: `/inbox/email?view=drafts&thread=${d.id}`,
    });
  }
  for (const a of input.attention) {
    if (a.kind !== "overdue" && a.kind !== "at_risk") continue;
    items.push({
      id: `attention:${a.id}`,
      kind: a.kind === "at_risk" ? "supplier" : "task",
      title: a.kind === "at_risk" ? `At Risk: ${a.title}` : `Task Overdue: ${a.title}`,
      detail: a.detail,
      projectName: a.projectName,
      // Overdue tasks are dated from when they fell due, so the longest overdue sorts as the oldest. A risk is news now.
      at: new Date(input.now.getTime() - (a.kind === "overdue" ? Math.max(0, a.days) * DAY : 0)).toISOString(),
      href: a.href,
      problem: true,
    });
  }
  const sorted = sortNewestFirst(items);
  return { urgent: sorted.filter((i) => i.problem), rest: sorted.filter((i) => !i.problem) };
}
