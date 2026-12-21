import { formatMoney } from "@/lib/pricing/money";
import { daysBetween, daysSinceDate } from "./week";

// The weekly project summary, in two halves. The facts (what moved, what is stuck and for how long, what to
// chase) are worked out here from rows read from the database. The wording may then be written by AI, but only
// from these facts, and any sentence with a figure that is not in the facts is thrown away for the standard
// wording. Pure, so it can be tested without a database or a model.

export type WeeklyMoved = {
  // Plain sentences from the activity log, newest first, and how many there were in all.
  activity: string[];
  activityCount: number;
  clientMessages: number;
  studioMessages: number;
  approvals: number;
  declines: number;
  ordersSent: number;
  supplierReplies: number;
  invoicesRaised: number;
  paymentsReceived: number;
  paymentsCents: number;
  tasksDone: number;
  meetings: number;
};

export type StuckKind = "invoice" | "message" | "decision" | "order" | "supply" | "task";

export type StuckItem = {
  /** Stable, such as "invoice:<id>", so a chase action can point back at it. */
  id: string;
  kind: StuckKind;
  /** What is stuck and for how long, as a plain sentence without a full stop. */
  text: string;
  days: number;
  href: string;
  /** What to do about it. */
  chase: string;
  linkLabel: string;
};

export type ChaseAction = { id: string; text: string; href: string; linkLabel: string };

export type WeeklyFacts = {
  projectName: string;
  weekStart: string;
  weekLabel: string;
  asOf: string;
  moved: WeeklyMoved;
  stuck: StuckItem[];
  chase: ChaseAction[];
  open: { itemsToChoose: number; openTasks: number };
};

export type WeeklyContent = { headline: string; moved: string; stuck: string; chase: { id: string; text: string }[]; source: "ai" | "standard" };

// How long something waits before it counts as stuck.
export const DECISION_WAIT_DAYS = 2;
export const MESSAGE_WAIT_DAYS = 1;

export type StuckInput = {
  projectId: string;
  now: Date;
  // Published presentations and how many of their items the client has not answered.
  presentations: { id: string; title: string; publishedAt: Date; waiting: number }[];
  // Client messages sent since the studio last replied.
  unanswered: { count: number; oldestAt: Date } | null;
  // Invoices sent to the client and not fully paid.
  invoices: { id: string; title: string; dueDate: string; outstandingCents: number }[];
  // Orders sent to suppliers that are still open.
  orders: { requestId: string; supplierName: string; poNumber: string | null; sentAt: Date; leadTimeDays: number | null; undelivered: number }[];
  // Lines a supplier has said are on back order or not available, on open requests.
  supplyProblems: { requestId: string; supplierName: string; productName: string; status: "backordered" | "unavailable" }[];
  // Tasks not done yet.
  tasks: { id: string; title: string; dueDate: string | null }[];
};

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const days = (n: number) => plural(n, "day", "days");

// Which kinds matter most when choosing what to chase: money owed first, then people waiting on the studio,
// then people the studio is waiting on.
const priority: Record<StuckKind, number> = { invoice: 0, message: 1, decision: 2, order: 3, supply: 4, task: 5 };

/**
 * Everything on a project that is waiting on someone, with how long it has waited. Sorted with the most
 * pressing kind first and the longest wait first within a kind.
 */
export function detectStuck(input: StuckInput): StuckItem[] {
  const base = `/projects/${input.projectId}`;
  const items: StuckItem[] = [];

  for (const invoice of input.invoices) {
    if (invoice.outstandingCents <= 0) continue;
    const overdue = daysSinceDate(invoice.dueDate, input.now);
    if (overdue < 1) continue;
    items.push({
      id: `invoice:${invoice.id}`,
      kind: "invoice",
      text: `${invoice.title} is ${days(overdue)} overdue, with ${formatMoney(invoice.outstandingCents)} outstanding`,
      days: overdue,
      href: `${base}/money`,
      chase: `Chase payment of ${invoice.title}, ${days(overdue)} overdue`,
      linkLabel: "Open Money",
    });
  }

  if (input.unanswered && input.unanswered.count > 0) {
    const waited = daysBetween(input.unanswered.oldestAt, input.now);
    if (waited >= MESSAGE_WAIT_DAYS) {
      const n = input.unanswered.count;
      items.push({
        id: "message:thread",
        kind: "message",
        text: `${plural(n, "client message has", "client messages have")} had no reply for ${days(waited)}`,
        days: waited,
        href: `${base}/messages`,
        chase: `Reply to the client's ${n === 1 ? "message" : "messages"}, waiting ${days(waited)}`,
        linkLabel: "Open Messages",
      });
    }
  }

  for (const p of input.presentations) {
    if (p.waiting <= 0) continue;
    const waited = daysBetween(p.publishedAt, input.now);
    if (waited < DECISION_WAIT_DAYS) continue;
    items.push({
      id: `decision:${p.id}`,
      kind: "decision",
      text: `${plural(p.waiting, "item in", "items in")} ${p.title} ${p.waiting === 1 ? "has" : "have"} waited ${days(waited)} for the client's decision`,
      days: waited,
      href: `${base}/presentations/${p.id}`,
      chase: `Remind the client about the ${plural(p.waiting, "item", "items")} waiting in ${p.title}`,
      linkLabel: "Open Presentation",
    });
  }

  for (const order of input.orders) {
    if (order.leadTimeDays == null || order.leadTimeDays < 0 || order.undelivered <= 0) continue;
    const late = daysBetween(order.sentAt, input.now) - order.leadTimeDays;
    if (late < 1) continue;
    const name = order.poNumber ? `Order ${order.poNumber} with ${order.supplierName}` : `The order with ${order.supplierName}`;
    items.push({
      id: `order:${order.requestId}`,
      kind: "order",
      text: `${name} is ${days(late)} past its expected delivery, with ${plural(order.undelivered, "item", "items")} not marked delivered`,
      days: late,
      href: `${base}/orders/${order.requestId}`,
      chase: `Ask ${order.supplierName} where ${order.poNumber ? `order ${order.poNumber}` : "the order"} is up to`,
      linkLabel: "Open Order",
    });
  }

  const seenProblems = new Set<string>();
  for (const line of input.supplyProblems) {
    const id = `supply:${line.requestId}:${line.productName.toLowerCase()}`;
    if (seenProblems.has(id)) continue;
    seenProblems.add(id);
    const back = line.status === "backordered";
    items.push({
      id,
      kind: "supply",
      text: back ? `${line.productName} is on back order with ${line.supplierName}` : `${line.supplierName} cannot supply ${line.productName}`,
      days: 0,
      href: `${base}/orders/${line.requestId}`,
      chase: back ? `Decide whether to wait for ${line.productName}, on back order with ${line.supplierName}` : `Find a replacement for ${line.productName}, which ${line.supplierName} cannot supply`,
      linkLabel: "Open Order",
    });
  }

  for (const task of input.tasks) {
    if (!task.dueDate) continue;
    const overdue = daysSinceDate(task.dueDate, input.now);
    if (overdue < 1) continue;
    items.push({ id: `task:${task.id}`, kind: "task", text: `The task "${task.title}" was due ${days(overdue)} ago`, days: overdue, href: `${base}/tasks`, chase: `Finish "${task.title}", due ${days(overdue)} ago`, linkLabel: "Open Tasks" });
  }

  return items.sort((a, b) => priority[a.kind] - priority[b.kind] || b.days - a.days || a.id.localeCompare(b.id));
}

/**
 * Three things to chase next, each with a link. The longest waiting item of each kind comes first, in order of
 * how much each kind matters, then the next longest. When fewer than three things are stuck, the list is
 * filled with the plain next steps for the project, so there are always three.
 */
export function chaseActions(projectId: string, stuck: StuckItem[], open: { itemsToChoose: number; openTasks: number }): ChaseAction[] {
  const base = `/projects/${projectId}`;
  const picked: StuckItem[] = [];
  const byKind = new Map<StuckKind, StuckItem[]>();
  for (const item of stuck) byKind.set(item.kind, [...(byKind.get(item.kind) ?? []), item]);
  // Round by round: the worst of each kind, then the second worst of each, until there are three.
  for (let round = 0; picked.length < 3 && round < stuck.length; round++) {
    for (const kind of Object.keys(priority) as StuckKind[]) {
      const item = byKind.get(kind)?.[round];
      if (item && picked.length < 3) picked.push(item);
    }
  }
  const actions: ChaseAction[] = picked.map((item) => ({ id: item.id, text: item.chase, href: item.href, linkLabel: item.linkLabel }));
  const fill: ChaseAction[] = [
    ...(open.itemsToChoose > 0 ? [{ id: "next:selections", text: `Choose products for the ${plural(open.itemsToChoose, "item", "items")} still without a selection`, href: `${base}/schedule`, linkLabel: "Open Selections" }] : []),
    ...(open.openTasks > 0 ? [{ id: "next:tasks", text: `Work through the ${plural(open.openTasks, "open task", "open tasks")}`, href: `${base}/tasks`, linkLabel: "Open Tasks" }] : []),
    { id: "next:update", text: "Send the client a short update on where things are up to", href: `${base}/messages`, linkLabel: "Open Messages" },
    { id: "next:overview", text: "Check the next step suggested on the project Overview", href: base, linkLabel: "Open Overview" },
    { id: "next:meeting", text: "Book the next client conversation and record it in Meeting Notes", href: `${base}/meetings`, linkLabel: "Open Meeting Notes" },
  ];
  for (const action of fill) if (actions.length < 3) actions.push(action);
  return actions;
}

const joinList = (parts: string[]) => (parts.length <= 1 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`);

/** What moved, as short phrases built from the counts. Empty when nothing was recorded. */
export function movedPhrases(m: WeeklyMoved): string[] {
  const parts: string[] = [];
  if (m.meetings) parts.push(plural(m.meetings, "meeting was recorded", "meetings were recorded"));
  if (m.clientMessages) parts.push(plural(m.clientMessages, "message came in from the client", "messages came in from the client"));
  if (m.studioMessages) parts.push(plural(m.studioMessages, "message went to the client", "messages went to the client"));
  if (m.approvals) parts.push(`the client approved ${plural(m.approvals, "item", "items")}`);
  if (m.declines) parts.push(`the client asked for changes on ${plural(m.declines, "item", "items")}`);
  if (m.ordersSent) parts.push(plural(m.ordersSent, "request went to a supplier", "requests went to suppliers"));
  if (m.supplierReplies) parts.push(plural(m.supplierReplies, "supplier reply came back", "supplier replies came back"));
  if (m.invoicesRaised) parts.push(plural(m.invoicesRaised, "invoice was raised", "invoices were raised"));
  if (m.paymentsReceived) parts.push(`${plural(m.paymentsReceived, "payment", "payments")} of ${formatMoney(m.paymentsCents)} came in`);
  if (m.tasksDone) parts.push(plural(m.tasksDone, "task was finished", "tasks were finished"));
  return parts;
}

const capital = (text: string) => (text ? text[0].toUpperCase() + text.slice(1) : text);

/** The summary written without AI, straight from the facts. Also what every AI sentence falls back to. */
export function standardContent(facts: WeeklyFacts): WeeklyContent {
  const phrases = movedPhrases(facts.moved);
  const other = facts.moved.activityCount ? plural(facts.moved.activityCount, "change was made on the project", "changes were made on the project") : "";
  const moved = phrases.length ? `${capital(joinList(phrases))}.${other ? ` ${capital(other)}.` : ""}` : other ? `${capital(other)}.` : "Nothing was recorded on this project this week.";
  const stuck = facts.stuck.length ? `${facts.stuck.slice(0, 4).map((s) => s.text).join(". ")}.` : "Nothing is stuck.";
  const headline = facts.stuck.length
    ? `${plural(facts.stuck.length, "thing needs", "things need")} attention on ${facts.projectName}`
    : phrases.length || other
      ? `${facts.projectName} kept moving this week`
      : `A quiet week on ${facts.projectName}`;
  return { headline, moved, stuck, chase: facts.chase.map((c) => ({ id: c.id, text: c.text })), source: "standard" };
}

const sentenceKey = (text: string) => text.trim().replace(/[.\s]+$/, "").replace(/\s+/g, " ").toLowerCase();

/**
 * The activity sentences tidied for a summary: a sentence repeated word for word is kept once, and a sentence
 * that is only the start of a fuller one (such as "Sam saved the style profile" beside "Sam saved the style
 * profile for the Lounge") is dropped, so the wording never names the same change twice or leaves a target empty.
 * Order is kept.
 */
export function tidyActivity(sentences: string[]): string[] {
  const seen = new Set<string>();
  const unique: { text: string; key: string }[] = [];
  for (const text of sentences) {
    const key = sentenceKey(text);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    unique.push({ text: text.trim(), key });
  }
  return unique.filter(({ key }) => !unique.some((other) => other.key !== key && other.key.startsWith(key) && /^[\s:,]/.test(other.key.slice(key.length)))).map((u) => u.text);
}

/** The facts as they are given to the model: counts, sentences and money already written out. Nothing to calculate. */
export function factsForModel(facts: WeeklyFacts) {
  return {
    project: facts.projectName,
    week: facts.weekLabel,
    whatMoved: movedPhrases(facts.moved),
    activity: tidyActivity(facts.moved.activity),
    otherChanges: facts.moved.activityCount,
    stuck: facts.stuck.map((s) => s.text),
    chaseNext: facts.chase.map((c) => ({ id: c.id, action: c.text })),
  };
}

const numberTokens = (text: string) => (text.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((n) => n.replace(/,/g, "").replace(/\.0+$/, ""));

/** True when every figure in the text also appears in the facts the model was given. Words are not checked. */
export function numbersGrounded(text: string, facts: WeeklyFacts): boolean {
  const allowed = new Set(numberTokens(JSON.stringify(factsForModel(facts))));
  return numberTokens(text).every((n) => allowed.has(n));
}

const gendered = /\b(he|she|him|her|hers|his|himself|herself)\b/i;

/** True when the text calls a person he, she, him, her or his. Summaries use the person's name, or they. */
export function usesGenderedPronoun(text: string): boolean {
  return gendered.test(text);
}

const clean = (text: string, max: number) =>
  text
    .replace(/\s*[–—]\s*/g, ", ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

/**
 * Checks what the model wrote against the facts. Any part that is empty, that contains a figure the facts do
 * not, or that calls a person he or she, is replaced by the standard wording for that part. Chase actions keep their links and order from the
 * facts: the model can only reword them.
 */
export function groundContent(written: { headline: string; moved: string; stuck: string; chase: { id: string; text: string }[] }, facts: WeeklyFacts): WeeklyContent {
  const standard = standardContent(facts);
  const pick = (value: string, fallback: string, max: number) => {
    const text = clean(value ?? "", max);
    return text && numbersGrounded(text, facts) && !usesGenderedPronoun(text) ? text : fallback;
  };
  const chase = standard.chase.map((s) => {
    const reworded = written.chase.find((c) => c.id === s.id);
    return { id: s.id, text: reworded ? pick(reworded.text, s.text, 240) : s.text };
  });
  const content = { headline: pick(written.headline, standard.headline, 140), moved: pick(written.moved, standard.moved, 700), stuck: pick(written.stuck, standard.stuck, 700), chase };
  const changed = content.headline !== standard.headline || content.moved !== standard.moved || content.stuck !== standard.stuck || chase.some((c, i) => c.text !== standard.chase[i].text);
  return { ...content, source: changed ? "ai" : "standard" };
}
