import { formatDate } from "@/lib/format";
import { mentionedDate, mentionedLeadTime } from "@/lib/mail/ai-mock";
import { addDays, diffDays } from "@/lib/tasks/model";
import { shiftDependents, type Dated } from "@/lib/tasks/schedule";
import { phaseKey, resolveTemplate } from "@/lib/tasks/templates";
import type { TemplateContent } from "@/lib/validation/tasks";

// The rules that join a project's dates up: the installation day, when each chosen item must be ordered by, when
// goods on order are expected, and whether anything will arrive too late. Pure, so the server, the Selections
// page in the browser and the tests all use the same rules. Dates are YYYY-MM-DD calendar dates.

/** Used when neither the supplier nor the studio has set a lead time: eight weeks. */
export const DEFAULT_LEAD_TIME_DAYS = 56;
/** An order by date this close, or closer, is listed in Needs Attention. */
export const ORDER_SOON_DAYS = 7;

export const milestoneKeys = ["installation", "target_completion"] as const;
export type MilestoneKey = (typeof milestoneKeys)[number];
export const milestoneTitles: Record<MilestoneKey, string> = { installation: "Installation", target_completion: "Target Completion" };

/** Where the installation day was found, so a screen can say what the order by dates count back from. */
export type InstallSource = "milestone" | "event" | "target";

/** The supplier's lead time when it has one, otherwise the studio's default. */
export function leadTimeFor(supplierDays: number | null | undefined, defaultDays: number): number {
  return supplierDays != null && supplierDays >= 0 ? supplierDays : defaultDays;
}

/** The last day an item can be ordered and still arrive by installation, moved later by any recorded shift. */
export function orderByDate(input: { installDate: string | null; leadTimeDays: number; shiftDays?: number }): string | null {
  if (!input.installDate) return null;
  return addDays(input.installDate, -input.leadTimeDays + (input.shiftDays ?? 0));
}

export type OrderByState = "passed" | "soon" | "later";

export function orderByState(orderBy: string, today: string): OrderByState {
  const days = diffDays(today, orderBy);
  if (days < 0) return "passed";
  return days <= ORDER_SOON_DAYS ? "soon" : "later";
}

/** "Order by 3 Mar", "Order by today" or "Order by date passed 3 Mar", for the schedule and the task list. */
export function orderByText(orderBy: string, today: string): string {
  const state = orderByState(orderBy, today);
  if (orderBy === today) return "Order by today";
  return state === "passed" ? `Was due ${formatDate(orderBy)}` : `Order by ${formatDate(orderBy)}`;
}

/** What the Order By column on the Selections schedule shows for one item. Empty when nothing is chosen or there is no installation day. */
export function scheduleOrderBy(input: { chosen: boolean; ordered: boolean; leadTimeDays: number | null; shiftDays?: number; planning?: { installDate: string | null; defaultLeadDays: number; today: string } | null }): { text: string; state: OrderByState | "ordered" | "none"; date: string | null } {
  if (!input.chosen) return { text: "", state: "none", date: null };
  if (input.ordered) return { text: "Ordered", state: "ordered", date: null };
  const planning = input.planning;
  if (!planning?.installDate) return { text: "", state: "none", date: null };
  const date = orderByDate({ installDate: planning.installDate, leadTimeDays: leadTimeFor(input.leadTimeDays, planning.defaultLeadDays), shiftDays: input.shiftDays })!;
  const state = orderByState(date, planning.today);
  return { text: state === "passed" ? `Was ${formatDate(date)}` : date === planning.today ? "Today" : formatDate(date), state, date };
}

/** When goods ordered on a day should arrive. */
export const expectedDelivery = (orderedOn: string, leadTimeDays: number) => addDays(orderedOn, leadTimeDays);

/** Days a date falls after installation. 0 when it is on or before. */
export const daysAfter = (date: string, installDate: string) => Math.max(0, diffDays(installDate, date));

// ----- One project's plan -----

export type PlanItem = {
  /** The schedule item (slot) id. */
  id: string;
  name: string;
  roomName: string;
  productName: string;
  /** The supplier's lead time in days, or null when the supplier has none. */
  leadTimeDays: number | null;
  shiftDays: number;
  /** A purchase order holding it has gone to the supplier. */
  ordered: boolean;
};

export type PlanLine = { id: string; requestId: string; slotId: string | null; productName: string; expectedDeliveryDate: string | null; delivered: boolean };

export type PlanInput = { installDate: string | null; defaultLeadDays: number; today: string; items: PlanItem[]; lines: PlanLine[] };

export type ItemOrderBy = { item: PlanItem; date: string; leadTimeDays: number; state: OrderByState };

export type Risk = {
  key: string;
  kind: "delivery" | "order";
  /** A short reason, such as "Sofa arrives after installation". */
  text: string;
  detail: string;
  /** How many days after installation it would arrive. */
  days: number;
  slotId: string | null;
  lineId: string | null;
  requestId: string | null;
};

/** The order by date of every chosen item not yet ordered. Empty when there is no installation day. */
export function itemOrderBys(input: PlanInput): ItemOrderBy[] {
  if (!input.installDate) return [];
  return input.items
    .filter((item) => !item.ordered)
    .map((item) => {
      const leadTimeDays = leadTimeFor(item.leadTimeDays, input.defaultLeadDays);
      const date = orderByDate({ installDate: input.installDate, leadTimeDays, shiftDays: item.shiftDays })!;
      return { item, date, leadTimeDays, state: orderByState(date, input.today) };
    })
    .sort((a, b) => a.date.localeCompare(b.date) || a.item.name.localeCompare(b.item.name));
}

/**
 * What will arrive after installation: goods on order whose expected date is later than the installation day, and
 * chosen items not yet ordered that, ordered today or on their order by date, would arrive after it. Worst first.
 */
export function planningRisks(input: PlanInput): Risk[] {
  const install = input.installDate;
  if (!install) return [];
  const risks: Risk[] = [];
  for (const line of input.lines) {
    if (line.delivered || !line.expectedDeliveryDate || line.expectedDeliveryDate <= install) continue;
    const days = daysAfter(line.expectedDeliveryDate, install);
    risks.push({
      key: `line:${line.id}`,
      kind: "delivery",
      text: `${line.productName} arrives after installation`,
      detail: `Expected ${formatDate(line.expectedDeliveryDate)}, ${days === 1 ? "1 day" : `${days} days`} after installation on ${formatDate(install)}.`,
      days,
      slotId: line.slotId,
      lineId: line.id,
      requestId: line.requestId,
    });
  }
  for (const o of itemOrderBys(input)) {
    const from = o.date < input.today ? input.today : o.date;
    const arrives = expectedDelivery(from, o.leadTimeDays);
    if (arrives <= install) continue;
    const days = daysAfter(arrives, install);
    const why = o.item.shiftDays > 0 ? `The client's approval came ${o.item.shiftDays === 1 ? "1 day" : `${o.item.shiftDays} days`} late.` : `It was due to be ordered by ${formatDate(o.date)}.`;
    risks.push({
      key: `item:${o.item.id}`,
      kind: "order",
      text: `${o.item.name} would arrive after installation`,
      detail: `${why} Ordered ${from === input.today ? "today" : `on ${formatDate(from)}`}, it arrives about ${formatDate(arrives)}, after installation on ${formatDate(install)}.`,
      days,
      slotId: o.item.id,
      lineId: null,
      requestId: null,
    });
  }
  return risks.sort((a, b) => b.days - a.days || a.text.localeCompare(b.text));
}

/** Items to order within the next week or already past their date, that are not already listed as a risk. */
export function orderSoon(input: PlanInput, risks = planningRisks(input)): ItemOrderBy[] {
  const risky = new Set(risks.map((r) => r.slotId));
  return itemOrderBys(input).filter((o) => o.state !== "later" && !risky.has(o.item.id));
}

// ----- The status line on a project's overview -----

export type Deadline = { key: string; date: string; label: string; kind: "milestone" | "order_by" | "task" };
export type ProjectStatus = { state: "on_track" | "at_risk" | "no_date"; label: string; reason: string | null; next: Deadline[] };

/** "On Track" or "At Risk" with the main reason, and the next three deadlines from today. */
export function projectStatus(input: { installDate: string | null; risks: Risk[]; deadlines: Deadline[]; today: string }): ProjectStatus {
  const next = input.deadlines
    .filter((d) => d.date >= input.today)
    .sort((a, b) => a.date.localeCompare(b.date) || a.label.localeCompare(b.label))
    .slice(0, 3);
  if (input.risks.length) {
    const [first, ...rest] = input.risks;
    return { state: "at_risk", label: "At Risk", reason: rest.length ? `${first.text}, and ${rest.length === 1 ? "1 more item" : `${rest.length} more items`}` : first.text, next };
  }
  if (!input.installDate) return { state: "no_date", label: "No Installation Date Yet", reason: "Add a target completion date or an Installation milestone to plan order by dates.", next };
  return { state: "on_track", label: "On Track", reason: null, next };
}

// ----- Approvals that came late -----

/**
 * How dates move when the client approves an item after its order by date: the order by date and the expected
 * delivery of any of its goods already on order move later by the delay, through the same rule that moves a task
 * that follows another. Goods already delivered keep their date.
 */
export function approvalShift(input: { orderBy: string | null; approvedOn: string; lines: { id: string; expectedDeliveryDate: string | null; delivered: boolean }[] }): { delayDays: number; orderBy: string | null; lines: Map<string, string> } {
  const delayDays = input.orderBy ? Math.max(0, diffDays(input.orderBy, input.approvedOn)) : 0;
  const lines = new Map<string, string>();
  if (!delayDays || !input.orderBy) return { delayDays: 0, orderBy: input.orderBy, lines };
  const chain: Dated[] = [
    { id: "approval", startDate: null, dueDate: input.orderBy, dependsOnId: null },
    { id: "order_by", startDate: null, dueDate: input.orderBy, dependsOnId: "approval" },
    ...input.lines.map((l) => ({ id: `line:${l.id}`, startDate: null, dueDate: l.expectedDeliveryDate, dependsOnId: "order_by", done: l.delivered })),
  ];
  const moved = shiftDependents(chain, "approval", delayDays);
  for (const [id, change] of moved) if (id.startsWith("line:") && change.dueDate) lines.set(id.slice(5), change.dueDate);
  return { delayDays, orderBy: moved.get("order_by")?.dueDate ?? input.orderBy, lines };
}

// ----- Phases and milestones from a template -----

export type PlannedPhase = { key: string; name: string; stage: string | null; plannedStart: string | null; plannedEnd: string | null };
export type PlannedSchedule = { phases: PlannedPhase[]; installation: string; targetCompletion: string };

const span = (content: TemplateContent) => Math.max(1, ...content.phases.map((p) => (p.startOffsetDays ?? 0) + (p.lengthDays ?? 0)));

/**
 * The phases and milestones a project gets from a template and its dates. The template's phases are stretched or
 * squeezed to fit between the start and the target completion. With no target, the template's own length sets it.
 * Installation is the day of the template's install task (such as Install and Styling Day), or the start of its last
 * phase when it has none, never after the target.
 */
export function planFromTemplate(content: TemplateContent, input: { start: string; target: string | null }): PlannedSchedule {
  const total = span(content);
  const length = input.target ? Math.max(1, diffDays(input.start, input.target)) : total;
  const factor = length / total;
  const scale = (n: number | null) => (n == null ? null : Math.round(n * factor));
  const scaled: TemplateContent = {
    phases: content.phases.map((p) => ({ ...p, startOffsetDays: scale(p.startOffsetDays), lengthDays: scale(p.lengthDays), tasks: p.tasks.map((t) => ({ ...t, offsetDays: scale(t.offsetDays) })) })),
  };
  const resolved = resolveTemplate(scaled, { start: input.start, designerId: null, teamIds: [] });
  const targetCompletion = input.target ?? addDays(input.start, total);
  const installTask = resolved.flatMap((p) => p.tasks).find((t) => /\binstall/i.test(t.title) && t.dueDate);
  const lastPhase = [...resolved].reverse().find((p) => p.plannedStart);
  const install = installTask?.dueDate ?? lastPhase?.plannedStart ?? targetCompletion;
  return {
    phases: resolved.map((p) => ({ key: phaseKey(p), name: p.name, stage: p.stage, plannedStart: p.plannedStart, plannedEnd: p.plannedEnd && p.plannedEnd > targetCompletion ? targetCompletion : p.plannedEnd })),
    installation: install > targetCompletion ? targetCompletion : install,
    targetCompletion,
  };
}

// ----- A supplier's reply -----

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const aboutDelivery = /deliver|dispatch|ship|arriv|\beta\b|back ?order|out of stock|not in stock|lead time|in stock|ready|available|landing|container/i;

export type DeliveryUpdate = { date: string; basis: "date" | "lead_time"; backorder: boolean; words: string };

/**
 * A new delivery date read from a supplier's reply, using the same reading as the mail suggestions: a date such as
 * "20 March" or "20/3", or failing that a lead time such as "6 weeks" or "4 to 6 weeks" counted from the day the
 * reply came (the longer end of a range). A date with no year is the next one on or after a month before the reply.
 * Null when the reply does not talk about delivery or stock, or gives no date.
 */
export function deliveryUpdateFrom(text: string, receivedOn: string): DeliveryUpdate | null {
  if (!aboutDelivery.test(text)) return null;
  const backorder = /back ?order|out of stock|not in stock/i.test(text);
  const named = mentionedDate(text);
  if (named) {
    const [day, mon] = named.split(" ");
    const month = MONTHS.indexOf(mon);
    if (month >= 0) {
      const year = Number(receivedOn.slice(0, 4));
      const pad = (n: number) => String(n).padStart(2, "0");
      let date = `${year}-${pad(month + 1)}-${pad(Number(day))}`;
      if (diffDays(receivedOn, date) < -31) date = `${year + 1}-${pad(month + 1)}-${pad(Number(day))}`;
      if (!Number.isNaN(Date.parse(`${date}T00:00:00Z`)) && new Date(`${date}T00:00:00Z`).toISOString().startsWith(date)) return { date, basis: "date", backorder, words: named };
    }
  }
  const lead = mentionedLeadTime(text);
  if (lead) {
    const numbers = lead.match(/\d+/g)!.map(Number);
    const days = Math.max(...numbers) * (/day/.test(lead) ? 1 : 7);
    if (days > 0 && days <= 365) return { date: addDays(receivedOn, days), basis: "lead_time", backorder, words: lead };
  }
  return null;
}
