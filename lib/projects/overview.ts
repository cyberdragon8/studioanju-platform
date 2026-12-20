// What a project's front page shows: where the project is up to, the one thing to do next, and what is waiting on
// the studio. Pure, so each stage's next step and every count can be tested without a database.

import type { ApprovalTally } from "./next-step";
import { phaseFor } from "./steps";

// The six steps and how a stored stage maps onto them live in steps.ts, the one stage list the studio uses.
export { phaseFor, phases, type Phase } from "./steps";

export type OverviewRoom = { id: string; name: string; hasSize: boolean; hasChosenScheme: boolean; selectedCount: number };

export type OverviewFacts = {
  projectId: string;
  stage: string;
  /** Ordering and invoicing show trade cost, so only people allowed to see costs are sent there. */
  canSeeCosts: boolean;
  hasBudget: boolean;
  rooms: OverviewRoom[];
  inspirationCount: number;
  /** Items in the selections with no product chosen yet. */
  itemsWithoutSelection: number;
  readyRenders: number;
  publishedPresentations: number;
  approvals: ApprovalTally;
  ordersSent: number;
  deliveries: {
    /** Lines on order that still have something to arrive. */
    outstanding: number;
    /** Of those, how many have no expected delivery date yet. */
    undated: number;
    /** Everything on order has arrived. */
    complete: boolean;
  };
  /** An installation is booked on the calendar and not cancelled. */
  installBooked: boolean;
  /** A final invoice has been sent to the client (not a draft). */
  finalInvoiceSent: boolean;
};

export type OverviewStep = {
  key: string;
  title: string;
  text: string;
  action: string;
  href: string;
  /** The Learn module that shows how, by its slug. */
  learn: string;
  /** Other ways to do the same thing, shown as quiet buttons beside the main one. */
  more?: { label: string; hint: string; href: string; icon: "plan" | "listing" }[];
  /** A few words under the main button when there are other ways shown beside it. */
  actionHint?: string;
};

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * The one thing to do next, worked out from the project's stage and what it already has. Earlier gaps come first
 * within a stage (rooms before inspiration, and so on), so the suggestion is always something that can be done now.
 * Null when there is nothing obvious left to do.
 */
export function overviewNextStep(f: OverviewFacts): OverviewStep | null {
  const base = `/projects/${f.projectId}`;
  const phase = phaseFor(f.stage, f.deliveries.complete);
  const unsized = f.rooms.filter((r) => !r.hasSize).length;

  const fromPlans: OverviewStep["more"] = [
    { label: "Upload a Floor Plan", hint: "Sizes read from the plan", href: `${base}/plans`, icon: "plan" },
    { label: "Import the Listing", hint: "Plan and photos from realestate.com.au", href: `${base}/photos`, icon: "listing" },
  ];
  const rooms = (): OverviewStep | null => {
    if (!f.rooms.length) return { key: "rooms", title: "Add the Rooms and Their Sizes", text: "List each room with its size, or let a floor plan or the home's listing fill them in.", action: "Add Rooms", href: `${base}/rooms`, learn: "project-setup", more: fromPlans, actionHint: "Type each room in" };
    if (unsized) return { key: "sizes", title: "Add Room Sizes", text: `${plural(unsized, "room has", "rooms have")} no size yet. Type them in, or read them from a floor plan or the home's listing.`, action: "Add Sizes", href: `${base}/rooms`, learn: "project-setup", more: fromPlans, actionHint: "Type each room in" };
    return null;
  };
  const budget = (): OverviewStep | null =>
    f.hasBudget ? null : { key: "budget", title: "Add the Client Budget", text: "Set what the client has to spend, so every choice can be checked against it.", action: "Add the Budget", href: `${base}/edit`, learn: "project-setup" };
  const inspiration = (): OverviewStep | null =>
    f.inspirationCount ? null : { key: "inspiration", title: "Add Inspiration", text: "Collect pictures, links or a Pinterest board, so the design follows the look the client loves.", action: "Add Inspiration", href: `${base}/inspiration`, learn: "inspiration" };
  const schemes = (): OverviewStep | null => {
    const room = f.rooms.find((r) => !r.hasChosenScheme && r.selectedCount === 0);
    return room ? { key: "schemes", title: `Propose Schemes for the ${room.name}`, text: "Get three ways of furnishing the room from your suppliers' products, then choose one.", action: "Propose Schemes", href: `${base}/rooms/${room.id}/schemes`, learn: "selections" } : null;
  };
  const choose = (): OverviewStep | null =>
    f.itemsWithoutSelection
      ? { key: "selections", title: `Choose Products for ${plural(f.itemsWithoutSelection, "Item", "Items")}`, text: `${plural(f.itemsWithoutSelection, "item has", "items have")} no product chosen yet.`, action: "Choose Products", href: `${base}/schedule`, learn: "selections" }
      : null;
  const present = (): OverviewStep | null =>
    f.publishedPresentations
      ? null
      : { key: "presentation", title: "Send the Presentation", text: "Put the moodboard, renders and selections in front of the client, and collect their approvals.", action: "Open Presentations", href: `${base}/presentations`, learn: "presentations" };
  const followUp = (): OverviewStep | null =>
    f.approvals.waiting
      ? { key: "approvals", title: `Follow Up ${plural(f.approvals.waiting, "Approval", "Approvals")}`, text: `The client has not answered ${f.approvals.waiting === 1 ? "1 item" : `${f.approvals.waiting} items`} yet. A short reminder often helps.`, action: "See What Is Waiting", href: `${base}/approvals`, learn: "presentations" }
      : null;
  const order = (): OverviewStep | null =>
    f.canSeeCosts && f.approvals.approved > 0 && f.ordersSent === 0
      ? { key: "order", title: "Order the Approved Pieces", text: `The client approved ${plural(f.approvals.approved, "item", "items")}. Check stock with suppliers, then send the orders.`, action: "Start Ordering", href: `${base}/orders`, learn: "orders" }
      : null;
  const dates = (): OverviewStep | null =>
    f.deliveries.undated
      ? { key: "dates", title: "Confirm Delivery Dates", text: `${plural(f.deliveries.undated, "item on order has", "items on order have")} no delivery date yet. Ask the supplier and add it.`, action: "Open Deliveries", href: `${base}/receiving`, learn: "orders" }
      : null;
  const install = (): OverviewStep | null =>
    f.installBooked ? null : { key: "install", title: "Book the Installation", text: "Everything has arrived. Book a day to place the pieces, and let the client and trades know.", action: "Book Installation", href: `${base}/calendar`, learn: "orders" };
  const invoice = (): OverviewStep | null =>
    f.canSeeCosts && !f.finalInvoiceSent ? { key: "invoice", title: "Send the Final Invoice", text: "The project is handed over. Send the final invoice for the balance.", action: "Open Invoices", href: `${base}/money`, learn: "finance" } : null;
  const handover = (): OverviewStep => ({ key: "handover", title: "Hand Over the Project", text: "When the pieces are in place and the client is happy, move the project to Handover on the stage bar, and check the final details.", action: "Open Details", href: `${base}/edit`, learn: "project-setup" });

  const first = (...checks: (() => OverviewStep | null)[]) => {
    for (const check of checks) {
      const step = check();
      if (step) return step;
    }
    return null;
  };

  switch (phase) {
    case "brief":
      return first(rooms, budget, inspiration, schemes);
    case "design":
      return first(rooms, inspiration, schemes, choose, present);
    case "presentation":
      return first(choose, present, followUp, order);
    case "ordering":
      return first(order, dates, followUp);
    case "installation":
      return first(install, handover);
    case "handover":
      return first(invoice);
  }
}

export type WaitingCounts = {
  approvalsWaiting: number;
  /** Unread email conversations with suppliers and trades about the project. */
  supplierReplies: number;
  overdueTasks: number;
  /** Deliveries and expected arrivals in the next seven days, today included. */
  deliveriesThisWeek: number;
  unreadMessages: number;
};

export type WaitingRow = { key: string; label: string; detail: string; href: string; action: string; count: number };

/** What is waiting on the studio, one row each, only for what has something in it. */
export function waitingOnYou(projectId: string, c: WaitingCounts): WaitingRow[] {
  const base = `/projects/${projectId}`;
  const rows: WaitingRow[] = [
    { key: "approvals", label: "Client Approvals", detail: `${plural(c.approvalsWaiting, "item is", "items are")} waiting on the client`, href: `${base}/approvals`, action: "Follow Up", count: c.approvalsWaiting },
    { key: "messages", label: "Client Messages", detail: `${plural(c.unreadMessages, "message", "messages")} to read`, href: `${base}/messages`, action: "Read", count: c.unreadMessages },
    { key: "supplier", label: "Supplier Replies", detail: `${plural(c.supplierReplies, "reply", "replies")} to read`, href: `${base}/mail`, action: "Read", count: c.supplierReplies },
    { key: "tasks", label: "Overdue Tasks", detail: `${plural(c.overdueTasks, "task is", "tasks are")} past the due date`, href: `${base}/tasks`, action: "Open Tasks", count: c.overdueTasks },
    { key: "deliveries", label: "Deliveries This Week", detail: `${plural(c.deliveriesThisWeek, "delivery is", "deliveries are")} due in the next seven days`, href: `${base}/calendar`, action: "Check Dates", count: c.deliveriesThisWeek },
  ];
  return rows.filter((r) => r.count > 0);
}

/** Days from one ISO day to another, for "due this week" and how long until the target date. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}
