import { formatDate } from "@/lib/format";
import { stageLabel } from "@/lib/validation/projects";

// Turns audit log entries into plain sentences for a project's activity timeline. Pure, so it can be tested.
// Money from the log (for example margin) is never put into a sentence, so the timeline is safe for anyone on the project.

export type ActivityEntry = {
  id: string;
  action: string;
  targetType: string | null;
  targetId: string | null;
  meta: Record<string, unknown> | null;
  createdAt: Date;
  // The person's name, or null for the client using a one time link, or a background job.
  actor: string | null;
};

export type ActivityContext = {
  projectId: string;
  rooms: { id: string; name: string }[];
  // Names of the things entries point at, by id: presentation titles, document file names, order labels.
  labels: Record<string, string>;
  // Ordering and invoices show trade cost, so links there are only given to people who may see costs.
  canSeeCosts: boolean;
};

/** `kind` is the first part of the logged action, such as "room" or "presentation", for the row's icon. */
export type ActivityItem = { id: string; text: string; href: string | null; linkLabel: string | null; at: Date; kind?: string };

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;

// A room name reads naturally after "the", as in "for the Lounge".
const theRoom = (name: string) => `the ${name}`;

function roomName(meta: Record<string, unknown>, ctx: ActivityContext) {
  const id = str(meta.roomId);
  return (id ? ctx.rooms.find((r) => r.id === id)?.name : null) ?? str(meta.room);
}

/**
 * " for the Lounge" for a room's style profile, " for the whole project" when the entry has no room, and " for a room"
 * when it names a room that has since been removed, so a sentence never ends on a bare, unnamed target.
 */
function profileTarget(meta: Record<string, unknown>, ctx: ActivityContext) {
  const room = roomName(meta, ctx);
  if (room) return ` for ${theRoom(room)}`;
  return str(meta.roomId) ? " for a room" : " for the whole project";
}

function roomByName(name: string | null, ctx: ActivityContext) {
  return name ? ctx.rooms.find((r) => r.name === name) ?? null : null;
}

// "widget.frobbed_twice" becomes "widget frobbed twice".
const humanise = (action: string) => action.replace(/[._]+/g, " ").trim();

const reasonText: Record<string, string> = {
  scheme_chosen: "a room scheme was chosen",
  presentation_published: "a presentation was published",
  all_approved: "the client approved every item in a presentation",
  order_sent: "the first order went to a supplier",
  proposal_signed: "the client signed the proposal",
  selections_signed: "the client signed off the final selections",
};

export function describeActivity(entry: ActivityEntry, ctx: ActivityContext): ActivityItem {
  const meta = entry.meta ?? {};
  const base = `/projects/${ctx.projectId}`;
  const who = entry.actor ? firstName(entry.actor) : entry.action === "project.stage_auto" ? "The client" : "Someone";
  const label = entry.targetId ? ctx.labels[entry.targetId] ?? null : null;
  const costLink = (href: string, linkLabel: string) => (ctx.canSeeCosts ? { href, linkLabel } : { href: null, linkLabel: null });

  let text: string;
  let link: { href: string | null; linkLabel: string | null } = { href: null, linkLabel: null };
  const to = (href: string, linkLabel: string) => (link = { href, linkLabel });

  switch (entry.action) {
    case "project.created":
      text =
        meta.via === "import"
          ? `${who} started the project from a document`
          : meta.via === "signed_agreement"
            ? "The project was set up when the client signed their agreement"
            : meta.via === "lead"
              ? `${who} started the project from a signed lead`
              : `${who} created the project`;
      break;
    case "project.updated":
      text = `${who} updated the project details`;
      to(`${base}/edit`, "View Details");
      break;
    case "project.stage_changed":
      text = `${who} set the stage to ${stageLabel(str(meta.stage) ?? "")}`;
      break;
    case "project.stage_auto": {
      const stage = stageLabel(str(meta.to) ?? "");
      const why = reasonText[str(meta.reason) ?? ""];
      text = why ? `The project moved on to ${stage} because ${why}` : `The project moved on to ${stage}`;
      break;
    }
    case "project.client_invited":
      text = `${who} invited a client to the project`;
      break;
    case "project.client_removed":
      text = `${who} removed a client from the project`;
      break;
    case "room.created":
      text = `${who} added a room`;
      to(`${base}/rooms`, "View Rooms");
      break;
    case "room.updated":
      text = `${who} updated a room`;
      to(`${base}/rooms`, "View Rooms");
      break;
    case "room.deleted":
      text = `${who} removed a room`;
      break;
    case "document.imported":
      text = meta.source === "pasted" ? `${who} pasted in text to read` : `${who} uploaded ${label ? label : "a document"} to read`;
      if (entry.targetId) to(`${base}/documents/${entry.targetId}`, "View Document");
      break;
    case "document.draft_accepted": {
      const added = num(meta.roomsAdded);
      text = `${who} accepted the draft from a document${added ? `, adding ${plural(added, "room", "rooms")}` : ""}`;
      break;
    }
    case "site_visit.started":
      text = `${who} started a site visit`;
      if (str(meta.visitId)) to(`${base}/visit/${str(meta.visitId)}`, "View Visit");
      break;
    case "site_visit.finished":
      text = `${who} finished a site visit`;
      if (str(meta.visitId)) to(`${base}/visit/${str(meta.visitId)}`, "View Visit");
      break;
    case "site_visit.applied": {
      const added = num(meta.roomsAdded);
      text = `${who} applied a site visit to the project${added ? `, adding ${plural(added, "room", "rooms")}` : ""}`;
      if (str(meta.visitId)) to(`${base}/visit/${str(meta.visitId)}`, "View Visit");
      break;
    }
    case "proposal.generated":
      text = `${who} wrote a proposal`;
      to(`${base}/proposal`, "View Proposal");
      break;
    case "proposal.updated":
      text = `${who} edited the proposal`;
      to(`${base}/proposal`, "View Proposal");
      break;
    case "inspiration.link_saved":
      text = `${who} saved inspiration from a link`;
      to(`${base}/inspiration`, "View Inspiration");
      break;
    case "inspiration.photo_uploaded":
      text = `${who} uploaded a photo of the space`;
      to(`${base}/inspiration`, "View Inspiration");
      break;
    case "inspiration.image_uploaded":
      text = `${who} uploaded an inspiration image`;
      to(`${base}/inspiration`, "View Inspiration");
      break;
    case "inspiration.board_linked":
      text = `${who} linked a Pinterest board`;
      to(`${base}/inspiration`, "View Inspiration");
      break;
    case "inspiration.board_removed":
      text = `${who} removed a Pinterest board`;
      break;
    case "inspiration.concepts_generated": {
      const count = num(meta.count);
      text = `${who} made ${count ? plural(count, "concept image", "concept images") : "concept images"}`;
      to(`${base}/inspiration`, "View Inspiration");
      break;
    }
    case "inspiration.item_removed":
      text = `${who} removed an inspiration image`;
      break;
    case "inspiration.key_image_added":
    case "inspiration.key_image_removed": {
      const added = entry.action === "inspiration.key_image_added";
      text = `${who} ${added ? "added an image to" : "took an image off"} the style profile${profileTarget(meta, ctx)}`;
      to(`${base}/inspiration`, "View Inspiration");
      break;
    }
    case "inspiration.profile_saved": {
      text = `${who} saved the style profile${profileTarget(meta, ctx)}`;
      to(`${base}/moodboard`, "View Moodboard");
      break;
    }
    case "plan.uploaded":
      text = `${who} uploaded a floor plan`;
      if (entry.targetId) to(`${base}/plans/${entry.targetId}`, "View Floor Plan");
      break;
    case "plan.created":
      text = `${who} started a floor plan`;
      if (entry.targetId) to(`${base}/plans/${entry.targetId}`, "View Floor Plan");
      break;
    case "plan.saved":
      text = `${who} saved changes to a floor plan`;
      if (entry.targetId) to(`${base}/plans/${entry.targetId}`, "View Floor Plan");
      break;
    case "plan.version_restored":
      text = `${who} restored an earlier version of a floor plan`;
      if (entry.targetId) to(`${base}/plans/${entry.targetId}`, "View Floor Plan");
      break;
    case "plan.deleted":
      text = `${who} deleted a floor plan`;
      break;
    case "render.requested":
      text = `${who} asked for a render`;
      if (entry.targetId) to(`${base}/renders/${entry.targetId}`, "View Render");
      break;
    case "render.new_version":
      text = `${who} made a new version of a render`;
      if (entry.targetId) to(`${base}/renders/${entry.targetId}`, "View Render");
      break;
    case "render.item_changed":
      text = `${who} changed a product in a render`;
      if (entry.targetId) to(`${base}/renders/${entry.targetId}`, "View Render");
      break;
    case "render.deleted":
      text = `${who} deleted a render`;
      break;
    case "schemes.proposed": {
      const name = str(meta.room);
      const room = roomByName(name, ctx);
      text = `${who} asked for schemes${name ? ` for ${theRoom(name)}` : ""}`;
      if (room) to(`${base}/rooms/${room.id}/schemes`, "View Schemes");
      break;
    }
    case "schemes.piece_swapped": {
      const scheme = str(meta.scheme);
      text = `${who} swapped a piece in ${scheme ? `the ${scheme} scheme` : "a scheme"}`;
      break;
    }
    case "schemes.repicked": {
      const scheme = str(meta.scheme);
      text = `${who} re-picked pieces in ${scheme ? `the ${scheme} scheme` : "a scheme"}`;
      break;
    }
    case "schemes.chosen": {
      const scheme = str(meta.scheme);
      const room = roomName(meta, ctx);
      text = `${who} chose ${scheme ? `the ${scheme} scheme` : "a scheme"}${room ? ` for ${theRoom(room)}` : ""}`;
      to(`${base}/schedule`, "View Selections");
      break;
    }
    case "schedule.item_added": {
      const name = str(meta.name);
      text = `${who} added ${name ? `${name} to` : "an item to"} the selections`;
      to(`${base}/schedule`, "View Selections");
      break;
    }
    case "schedule.items_added": {
      const count = num(meta.count);
      text = `${who} added ${count ? plural(count, "item", "items") : "items"} to the selections`;
      to(`${base}/schedule`, "View Selections");
      break;
    }
    case "schedule.item_removed": {
      const name = str(meta.name);
      text = `${who} removed ${name ?? "an item"} from the selections`;
      break;
    }
    case "schedule.quantity_changed": {
      const slot = str(meta.slot);
      const qty = num(meta.to);
      text = `${who} changed the quantity of ${slot ?? "an item"}${qty != null ? ` to ${qty}` : ""}`;
      to(`${base}/schedule`, "View Selections");
      break;
    }
    case "schedule.items_numbered": {
      const count = num(meta.count);
      text = `${who} gave ${count ? plural(count, "item", "items") : "items"} a document code`;
      to(`${base}/schedule`, "View Selections");
      break;
    }
    case "schedule.component_added": {
      const slot = str(meta.slot);
      const name = str(meta.name);
      text = `${who} added ${name ?? "a component"} to ${slot ?? "an item"}`;
      to(`${base}/schedule`, "View Selections");
      break;
    }
    case "schedule.imported": {
      const count = num(meta.count);
      text = `${who} imported ${count ? plural(count, "item", "items") : "items"} into the selections from a spreadsheet`;
      to(`${base}/schedule`, "View Selections");
      break;
    }
    case "schedule.options_found": {
      const count = num(meta.count);
      const slot = str(meta.slot);
      text = `${who} found ${count != null ? plural(count, "option", "options") : "options"}${slot ? ` for ${slot}` : ""}`;
      to(`${base}/schedule`, "View Selections");
      break;
    }
    case "schedule.option_chosen": {
      const slot = str(meta.slot);
      text = `${who} selected a product for ${slot ?? "an item"}${meta.locked === true ? " and locked it" : ""}`;
      to(`${base}/schedule`, "View Selections");
      break;
    }
    case "schedule.option_cleared": {
      const slot = str(meta.slot);
      text = `${who} cleared the selection for ${slot ?? "an item"}`;
      to(`${base}/schedule`, "View Selections");
      break;
    }
    case "schedule.optimised": {
      const changes = num(meta.changes);
      text = `${who} applied the best margin within budget${changes ? `, changing ${plural(changes, "selection", "selections")}` : ""}`;
      to(`${base}/schedule`, "View Selections");
      break;
    }
    case "presentation.created":
      text = `${who} created ${label ? `the presentation ${label}` : "a presentation"}`;
      if (entry.targetId) to(`${base}/presentations/${entry.targetId}`, "View Presentation");
      break;
    case "presentation.published":
      text = `${who} published ${label ? `the presentation ${label}` : "a presentation"} for the client`;
      if (entry.targetId) to(`${base}/presentations/${entry.targetId}`, "View Presentation");
      break;
    case "presentation.unpublished":
      text = `${who} took ${label ? `the presentation ${label}` : "a presentation"} back to draft`;
      if (entry.targetId) to(`${base}/presentations/${entry.targetId}`, "View Presentation");
      break;
    case "presentation.deleted":
      text = `${who} deleted a presentation`;
      break;
    case "presentation.link_created":
      text = `${who} made a one time link to ${label ? `the presentation ${label}` : "a presentation"}`;
      if (entry.targetId) to(`${base}/presentations/${entry.targetId}`, "View Presentation");
      break;
    case "presentation.link_cancelled":
      text = `${who} cancelled a one time link`;
      if (entry.targetId) to(`${base}/presentations/${entry.targetId}`, "View Presentation");
      break;
    case "order.request_drafted":
      text = `${who} drafted ${meta.kind === "order" ? "an order" : "a stock check"}${label ? ` for ${label}` : ""}`;
      if (entry.targetId) link = costLink(`${base}/orders/${entry.targetId}`, "View Order");
      break;
    case "order.request_sent":
      text = `${who} sent ${meta.kind === "order" ? "an order" : "a stock check"}${label ? ` to ${label}` : " to a supplier"}`;
      if (entry.targetId) link = costLink(`${base}/orders/${entry.targetId}`, "View Order");
      break;
    case "invoice.created":
      text = `${who} created an invoice`;
      link = costLink(`${base}/money`, "View Invoices");
      break;
    case "invoice.sent_to_xero":
      text = `${who} sent an invoice to Xero`;
      link = costLink(`${base}/money`, "View Invoices");
      break;
    case "invoice.deleted":
      text = `${who} deleted an invoice`;
      break;
    case "invoice.reminder_sent": {
      const n = num(meta.sequence);
      text = meta.manual ? `${who} sent payment reminder${n ? ` ${n}` : ""} for an invoice` : `Payment reminder${n ? ` ${n}` : ""} was sent for an invoice${meta.step === "final" ? ", the final notice" : ""}`;
      link = costLink(`${base}/money#reminders`, "View Reminders");
      break;
    }
    case "invoice.reminder_skipped":
      text = `${who} skipped a payment reminder`;
      link = costLink(`${base}/money#reminders`, "View Reminders");
      break;
    case "invoice.reminders_paused":
      text = `${who} paused payment reminders${meta.scope === "client" ? " for the client" : " for an invoice"}`;
      link = costLink(`${base}/money#reminders`, "View Reminders");
      break;
    case "invoice.marked_disputed":
      text = `${who} marked an invoice as disputed, which stops its reminders`;
      link = costLink(`${base}/money#reminders`, "View Reminders");
      break;
    case "invoice.reminders_resumed":
      text = `${who} resumed payment reminders`;
      link = costLink(`${base}/money#reminders`, "View Reminders");
      break;
    case "invoice.expectation_saved":
      text = `${who} updated when an overdue invoice is expected to be paid`;
      break;
    case "project.cash_flow_dates_saved":
      text = `${who} updated the dates this project expects to be paid`;
      break;
    // The figures stay in the audit log. The timeline says only that it happened.
    case "project.margin_override":
      text = `${who} continued past a margin warning`;
      break;
    case "bill.created":
      text = `${who} recorded a supplier bill`;
      link = costLink(`${base}/money`, "View Bills");
      break;
    case "bill.approved":
      text = `${who} approved a supplier bill`;
      link = costLink(`${base}/money`, "View Bills");
      break;
    case "bill.sent_to_xero":
      text = `${who} sent a supplier bill to Xero`;
      link = costLink(`${base}/money`, "View Bills");
      break;
    case "bill.deleted":
      text = `${who} deleted a supplier bill`;
      break;
    case "bills.batch_payment": {
      const paid = Array.isArray(meta.bills) ? meta.bills.length : num(meta.bills);
      text = `${who} recorded payment of ${paid ? plural(paid, "supplier bill", "supplier bills") : "supplier bills"}`;
      link = costLink(`${base}/money`, "View Bills");
      break;
    }
    case "schedule.rebalanced": {
      const swaps = num(meta.swaps);
      text = `${who} rebalanced the budget${swaps ? `, swapping ${plural(swaps, "product", "products")}` : ""}`;
      to(`${base}/schedule`, "View Selections");
      break;
    }
    case "meeting.created":
      text = meta.source === "notes" ? `${who} wrote up a meeting` : meta.source === "upload" ? `${who} uploaded a meeting recording` : `${who} recorded a meeting`;
      to(`${base}/meetings${str(meta.meetingId) ? `/${str(meta.meetingId)}` : ""}`, "View Meeting");
      break;
    case "meeting.brief_change_accepted": {
      const room = str(meta.room);
      const part = meta.target === "scope" ? "the scope of work" : meta.target === "constraints" ? "the constraints" : meta.target === "room" && room ? `the notes for ${theRoom(room)}` : "the design brief";
      text = `${who} updated ${part} from a meeting`;
      to(`${base}/meetings${str(meta.meetingId) ? `/${str(meta.meetingId)}` : ""}`, "View Meeting");
      break;
    }
    case "meeting.task_accepted":
      text = `${who} added a task from a meeting${str(meta.title) ? `: ${str(meta.title)}` : ""}`;
      to(`${base}/tasks`, "View Tasks");
      break;
    case "meeting.audio_deleted":
      text = `${who} deleted a meeting recording`;
      break;
    case "meeting.transcript_deleted":
      text = `${who} deleted a meeting transcript`;
      break;
    case "meeting.deleted":
      text = `${who} deleted a meeting${str(meta.title) ? `: ${str(meta.title)}` : ""}`;
      break;
    case "task.added":
      text = `${who} added a task${str(meta.title) ? `: ${str(meta.title)}` : ""}`;
      to(`${base}/tasks`, "View Tasks");
      break;
    case "task.done":
      text = `${who} finished a task${str(meta.title) ? `: ${str(meta.title)}` : ""}`;
      to(`${base}/tasks`, "View Tasks");
      break;
    case "planning.schedule_created": {
      const parts = [num(meta.phases) ? plural(num(meta.phases)!, "phase", "phases") + " dated" : null, Array.isArray(meta.milestones) && meta.milestones.length ? "the Installation and Target Completion milestones added" : null].filter(Boolean).join(" and ");
      text = `The schedule was planned from the project's dates${parts ? `: ${parts}` : ""}${str(meta.installation) ? `. Installation ${formatDate(str(meta.installation))}` : ""}`;
      to(`${base}/timeline`, "View Timeline");
      break;
    }
    case "planning.deliveries_estimated": {
      const supplier = str(meta.requestId) ? (ctx.labels[str(meta.requestId)!] ?? null) : null;
      text = `${entry.actor ? who : "Studio Anju"} set the expected delivery of ${plural(num(meta.lines) ?? 0, "item", "items")}${supplier ? ` from ${supplier}` : ""} to ${formatDate(str(meta.date))}, from the lead time`;
      link = costLink(`${base}/orders/${str(meta.requestId) ?? ""}`, "View Order");
      break;
    }
    case "planning.delivery_date_updated": {
      const supplier = str(meta.requestId) ? (ctx.labels[str(meta.requestId)!] ?? null) : null;
      text = `${who} moved the expected delivery of ${plural(num(meta.lines) ?? 0, "item", "items")}${supplier ? ` from ${supplier}` : ""} to ${formatDate(str(meta.date))}${meta.atRisk ? ". It now arrives after installation" : ""}`;
      link = costLink(`${base}/orders/${str(meta.requestId) ?? ""}`, "View Order");
      break;
    }
    case "planning.approval_late": {
      const days = num(meta.days) ?? 0;
      text = `The client approved ${str(meta.item) ?? "an item"} ${plural(days, "day", "days")} late, so its order by date moved to ${formatDate(str(meta.orderBy))}${num(meta.lines) ? " and its expected delivery moved too" : ""}${meta.atRisk ? ". Installation is now at risk" : ""}`;
      to(`${base}/orders#order-by`, "View Order By Dates");
      break;
    }
    default:
      text = `${who} made a change: ${humanise(entry.action)}`;
  }

  return { id: entry.id, text, href: link.href, linkLabel: link.linkLabel, at: entry.createdAt, kind: entry.action.split(".")[0] };
}

const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Brisbane", year: "numeric", month: "2-digit", day: "2-digit" });
const dayTitle = new Intl.DateTimeFormat("en-AU", { timeZone: "Australia/Brisbane", weekday: "long", day: "numeric", month: "long", year: "numeric" });
export const activityTime = new Intl.DateTimeFormat("en-AU", { timeZone: "Australia/Brisbane", hour: "numeric", minute: "2-digit" });

export type ActivityDay = { key: string; title: string; items: ActivityItem[] };

// Groups items (already newest first) by Brisbane calendar day, with Today and Yesterday named.
export function groupByDay(items: ActivityItem[], now = new Date()): ActivityDay[] {
  const today = dayKey.format(now);
  const yesterday = dayKey.format(new Date(now.getTime() - 24 * 60 * 60 * 1000));
  const days: ActivityDay[] = [];
  for (const item of items) {
    const key = dayKey.format(item.at);
    let day = days.at(-1);
    if (!day || day.key !== key) {
      day = { key, title: key === today ? "Today" : key === yesterday ? "Yesterday" : dayTitle.format(item.at).replace(",", ""), items: [] };
      days.push(day);
    }
    day.items.push(item);
  }
  return days;
}
