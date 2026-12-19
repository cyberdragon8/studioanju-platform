import { formatDate } from "@/lib/format";
import type { CalendarAccent } from "@/lib/ui/accents";

// What goes on the delivery and install calendar, and how it is laid out. Pure functions, shared by the
// studio calendar, the project calendar, the client portal and the calendar feed.

export const eventKinds = ["delivery", "install", "trade", "access", "other"] as const;
export type EventKind = (typeof eventKinds)[number];
export const eventKindLabels: Record<EventKind, string> = { delivery: "Delivery", install: "Install Day", trade: "Trade Booking", access: "Site Access", other: "Other" };

export const eventStatuses = ["planned", "confirmed", "done", "cancelled"] as const;
export type EventStatus = (typeof eventStatuses)[number];
export const eventStatusLabels: Record<EventStatus, string> = { planned: "Planned", confirmed: "Confirmed", done: "Done", cancelled: "Cancelled" };

export const destinations = ["site", "studio", "warehouse", "receiver"] as const;
export type Destination = (typeof destinations)[number];
export const destinationLabels: Record<Destination, string> = { site: "Site", studio: "Studio", warehouse: "Warehouse", receiver: "Receiver" };
export const destinationLabel = (value: string) => destinationLabels[value as Destination] ?? "Site";

// Events, the dates suppliers have given for goods on order, and tasks with a due date.
export const entryTypes = [...eventKinds, "eta", "task"] as const;
export type EntryType = (typeof entryTypes)[number];
export const entryTypeLabels: Record<EntryType, string> = { ...eventKindLabels, eta: "Expected Arrival", task: "Task" };
/** Each type keeps one colour everywhere on the calendar. */
export const entryAccent: Record<EntryType, CalendarAccent> = { delivery: "clay", install: "sage", trade: "plum", access: "slate", other: "olive", eta: "ochre", task: "teal" };

export const isTime = (value: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
export const isIsoDay = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().startsWith(value);

/** "09:30" as "9:30 am". */
export function timeText(time: string) {
  const [h, m] = time.split(":").map(Number);
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
}

/** A time window in words: "9:00 am to 11:30 am", "From 9:00 am" or "All Day". */
export function windowText(start: string | null | undefined, end: string | null | undefined) {
  if (start && end) return `${timeText(start)} to ${timeText(end)}`;
  if (start) return `From ${timeText(start)}`;
  if (end) return `By ${timeText(end)}`;
  return "All Day";
}

/** Goods are late when the supplier's date has passed and they have not been received. today is YYYY-MM-DD in Brisbane. */
export const isLate = (expectedDeliveryDate: string | null | undefined, delivered: boolean, today: string) => Boolean(expectedDeliveryDate) && !delivered && expectedDeliveryDate! < today;

export const daysLate = (expectedDeliveryDate: string, today: string) => Math.max(0, Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${expectedDeliveryDate}T00:00:00Z`)) / 86_400_000));

export type EventRow = {
  id: string;
  projectId: string;
  kind: string;
  title: string;
  eventDate: string;
  startTime: string | null;
  endTime: string | null;
  location: string | null;
  status: string;
  responsibleName: string | null;
  tradeName: string | null;
  tradeCompany: string | null;
};

export type LineRow = {
  lineId: string;
  requestId: string;
  projectId: string;
  productName: string;
  supplierName: string;
  poNumber: string | null;
  delivered: boolean;
  expectedDeliveryDate: string | null;
  destination: string;
  destinationAddress: string | null;
  bookedDate: string | null;
  bookedFrom: string | null;
  bookedTo: string | null;
};

export type CalendarEntry = {
  key: string;
  type: EntryType;
  date: string;
  startTime: string | null;
  endTime: string | null;
  title: string;
  detail: string | null;
  location: string | null;
  projectId: string;
  projectName: string;
  status: EventStatus | null;
  late: boolean;
  /** Set for events, which can be opened and edited. Supplier dates are edited on the order. */
  eventId: string | null;
  requestId: string | null;
  /** Set for tasks. A task is read only on the calendar and opens on its project's Tasks tab. */
  taskId?: string | null;
  /** Goods expected after the project's installation day (see lib/planning). */
  atRisk?: boolean;
};

/** An open task with a due date, as the calendar needs it. */
export type TaskDueRow = { id: string; projectId: string; title: string; dueDate: string; owner: string | null };

const itemsText = (names: string[]) => (names.length === 1 ? names[0] : `${names.length} items`);

/**
 * One list of everything dated: the events, a delivery for each booked slot, and an expected arrival for goods that
 * only have the supplier's date. Lines on the same order and day are shown as one entry. Sorted by day, then time.
 */
export function buildEntries(input: { events: EventRow[]; lines: LineRow[]; tasks?: TaskDueRow[]; projectNames: Map<string, string>; today: string; installDates?: Map<string, string> }): CalendarEntry[] {
  const name = (projectId: string) => input.projectNames.get(projectId) ?? "Project";
  const entries: CalendarEntry[] = input.events.map((e) => {
    const kind = (eventKinds as readonly string[]).includes(e.kind) ? (e.kind as EventKind) : "other";
    const trade = kind === "trade" ? [e.tradeName, e.tradeCompany].filter(Boolean).join(", ") : "";
    return {
      key: `event:${e.id}`,
      type: kind,
      date: e.eventDate,
      startTime: e.startTime,
      endTime: e.endTime,
      title: e.title,
      detail: [trade, e.responsibleName ? `${e.responsibleName} is responsible` : ""].filter(Boolean).join(". ") || null,
      location: e.location,
      projectId: e.projectId,
      projectName: name(e.projectId),
      status: (eventStatuses as readonly string[]).includes(e.status) ? (e.status as EventStatus) : "planned",
      late: false,
      eventId: e.id,
      requestId: null,
    };
  });

  const groups = new Map<string, { booked: boolean; lines: LineRow[] }>();
  for (const line of input.lines) {
    // A booked slot replaces the supplier's estimate. Goods already received need no estimate.
    const booked = Boolean(line.bookedDate);
    if (!booked && (line.delivered || !line.expectedDeliveryDate)) continue;
    const key = booked ? `booked:${line.requestId}:${line.bookedDate}:${line.bookedFrom ?? ""}:${line.bookedTo ?? ""}:${line.destination}` : `eta:${line.requestId}:${line.expectedDeliveryDate}`;
    const group = groups.get(key) ?? { booked, lines: [] };
    group.lines.push(line);
    groups.set(key, group);
  }
  for (const [key, group] of groups) {
    const first = group.lines[0];
    const names = group.lines.map((l) => l.productName);
    const order = first.poNumber ? `Order ${first.poNumber}` : "Order";
    const allIn = group.lines.every((l) => l.delivered);
    // Goods still to come that will arrive after the project's installation day are flagged, with the day they are needed.
    const install = input.installDates?.get(first.projectId) ?? null;
    const arrives = group.booked ? first.bookedDate! : first.expectedDeliveryDate!;
    const atRisk = Boolean(install && !allIn && arrives > install);
    const needed = install && !allIn ? (atRisk ? `. Arrives after installation on ${formatDate(install)}` : `. Needed for installation on ${formatDate(install)}`) : "";
    entries.push(
      group.booked
        ? {
            key,
            type: "delivery",
            date: first.bookedDate!,
            startTime: first.bookedFrom,
            endTime: first.bookedTo,
            title: `Delivery to ${destinationLabel(first.destination)}: ${itemsText(names)}`,
            detail: `${first.supplierName}, ${order}${needed}`,
            location: first.destinationAddress,
            projectId: first.projectId,
            projectName: name(first.projectId),
            status: allIn ? "done" : "confirmed",
            late: !allIn && first.bookedDate! < input.today,
            eventId: null,
            requestId: first.requestId,
            atRisk,
          }
        : {
            key,
            type: "eta",
            date: first.expectedDeliveryDate!,
            startTime: null,
            endTime: null,
            title: `Expected: ${itemsText(names)}`,
            detail: `${first.supplierName}, ${order}${needed}`,
            location: null,
            projectId: first.projectId,
            projectName: name(first.projectId),
            status: null,
            late: isLate(first.expectedDeliveryDate, false, input.today),
            eventId: null,
            requestId: first.requestId,
            atRisk,
          },
    );
  }
  // Tasks last all day on the day they are due. One that is past due and still open shows as late.
  for (const task of input.tasks ?? []) {
    entries.push({
      key: `task:${task.id}`,
      type: "task",
      date: task.dueDate,
      startTime: null,
      endTime: null,
      title: task.title,
      detail: task.owner ? `Due, with ${task.owner}` : "Due, with nobody assigned",
      location: null,
      projectId: task.projectId,
      projectName: name(task.projectId),
      status: null,
      late: task.dueDate < input.today,
      eventId: null,
      requestId: null,
      taskId: task.id,
    });
  }
  return entries.sort((a, b) => a.date.localeCompare(b.date) || (a.startTime ?? "").localeCompare(b.startTime ?? "") || a.title.localeCompare(b.title));
}

export function filterEntries(entries: CalendarEntry[], filter: { projectId?: string | null; type?: string | null; from?: string; to?: string }) {
  return entries.filter((e) => (!filter.projectId || e.projectId === filter.projectId) && (!filter.type || e.type === filter.type) && (!filter.from || e.date >= filter.from) && (!filter.to || e.date <= filter.to));
}

// ----- Months -----

const pad = (n: number) => String(n).padStart(2, "0");
export const isMonthKey = (value: unknown): value is string => typeof value === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);

export function shiftMonthKey(month: string, by: number) {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
}

const monthName = new Intl.DateTimeFormat("en-AU", { month: "long", year: "numeric", timeZone: "UTC" });
export const monthLabel = (month: string) => monthName.format(new Date(`${month}-01T00:00:00Z`));

export const monthRange = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  return { from: `${month}-01`, to: `${month}-${pad(new Date(Date.UTC(y, m, 0)).getUTCDate())}` };
};

export type GridDay = { date: string; day: number; inMonth: boolean };

/** The weeks of a month, Monday first, padded with the days of the months either side so every week has seven days. */
export function monthGrid(month: string): GridDay[][] {
  const { from, to } = monthRange(month);
  const first = new Date(`${from}T00:00:00Z`);
  const start = new Date(first.getTime() - ((first.getUTCDay() + 6) % 7) * 86_400_000);
  const weeks: GridDay[][] = [];
  for (let cursor = start; ; ) {
    const week: GridDay[] = [];
    for (let i = 0; i < 7; i++) {
      const date = cursor.toISOString().slice(0, 10);
      week.push({ date, day: cursor.getUTCDate(), inMonth: date >= from && date <= to });
      cursor = new Date(cursor.getTime() + 86_400_000);
    }
    weeks.push(week);
    if (cursor.toISOString().slice(0, 10) > to) break;
  }
  return weeks;
}

const dayName = new Intl.DateTimeFormat("en-AU", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
/** "Monday 21 December", for agenda headings and emails. */
export const dayLabel = (date: string) => dayName.format(new Date(`${date}T00:00:00Z`)).replace(",", "");

/** Entries grouped by day, in order, for the agenda list. */
export function byDay(entries: CalendarEntry[]): { date: string; entries: CalendarEntry[] }[] {
  const days: { date: string; entries: CalendarEntry[] }[] = [];
  for (const entry of entries) {
    const last = days.at(-1);
    if (last?.date === entry.date) last.entries.push(entry);
    else days.push({ date: entry.date, entries: [entry] });
  }
  return days;
}
