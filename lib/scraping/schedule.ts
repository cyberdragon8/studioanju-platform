// When each supplier's import runs, and how many run at once. Pure, so the cron, the Update All job, the
// supplier page and the schedule script share one set of rules, and the tests can check them.
//
// A schedule has a time slot: a time of day, and for weekly and monthly ones a day of the week, both in
// Brisbane time. The slot is not stored on its own. It is the time of day and weekday of the config's
// next_run_at, which moves on by whole days after each run, so the slot never drifts. Brisbane has no
// daylight saving, so a day is always 24 hours there.

export type Schedule = "off" | "daily" | "weekly" | "monthly";
/** Minutes after midnight, and the day of the week (0 is Sunday), in Brisbane time. */
export type Slot = { minute: number; weekday: number };

/** At most this many supplier imports run at once, whatever started them. */
export const MAX_CONCURRENT_RUNS = 6;
/** Slots are set in steps of this many minutes. The cron checks every five minutes. */
export const SLOT_STEP_MINUTES = 15;
/** A run older than this is taken to have died, so it no longer holds a place or blocks its supplier. */
export const STALE_RUN_HOURS = 6;
/** A run still waiting for a place after this long is closed, so it never blocks its supplier for good. */
export const WAITING_EXPIRES_HOURS = 24;
/**
 * The note on a run that is queued but has not been given a place to start yet. Waiting runs do not count
 * towards the running limit. A run that has been given a place has its note cleared.
 */
export const WAITING_NOTE = "Waiting for a free place to start.";

const BRISBANE_OFFSET_MS = 10 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;

const periodDays: Record<Exclude<Schedule, "off">, number> = { daily: 1, weekly: 7, monthly: 28 };

/** Updates run on Sunday night: from 10 pm Sunday to 5 am Monday, Brisbane time. */
export const UPDATE_WINDOW = { startWeekday: 0, startMinute: 22 * 60, hours: 7 } as const;
/** Where a schedule starts when it has no slot yet: 10 pm on Sunday. */
export const DEFAULT_SLOT: Slot = { minute: UPDATE_WINDOW.startMinute, weekday: UPDATE_WINDOW.startWeekday };

/** The slot a time falls in, in Brisbane time. */
export function slotOf(at: Date): Slot {
  const local = new Date(at.getTime() + BRISBANE_OFFSET_MS);
  return { minute: local.getUTCHours() * 60 + local.getUTCMinutes(), weekday: local.getUTCDay() };
}

/** The slot a config is on, read from its next run time, or the default when it has none. */
export const slotFor = (nextRunAt: Date | null | undefined): Slot => (nextRunAt ? slotOf(nextRunAt) : DEFAULT_SLOT);

/** A slot rounded to the slot step and kept in range. */
export function cleanSlot(slot: Slot): Slot {
  const minute = Math.min(24 * 60 - SLOT_STEP_MINUTES, Math.max(0, Math.round(slot.minute / SLOT_STEP_MINUTES) * SLOT_STEP_MINUTES));
  const weekday = ((Math.round(slot.weekday) % 7) + 7) % 7;
  return { minute, weekday };
}

/** The first time after `after` that falls on the slot. Daily slots ignore the weekday. Null when off. */
export function nextSlotTime(schedule: Schedule, slot: Slot, after: Date): Date | null {
  if (schedule === "off") return null;
  const { minute, weekday } = cleanSlot(slot);
  const local = after.getTime() + BRISBANE_OFFSET_MS;
  const midnight = Math.floor(local / DAY_MS) * DAY_MS;
  let candidate = midnight + minute * MINUTE_MS;
  if (schedule !== "daily") {
    const today = new Date(midnight).getUTCDay();
    candidate += ((weekday - today + 7) % 7) * DAY_MS;
  }
  const step = schedule === "daily" ? DAY_MS : 7 * DAY_MS;
  while (candidate <= local) candidate += step;
  return new Date(candidate - BRISBANE_OFFSET_MS);
}

/**
 * The next run after one has just been taken. Moves on from the slot time by whole periods until it is in the
 * future, so a run that started late does not push the slot later. Null when off.
 */
export function advanceSlot(schedule: Schedule, slotTime: Date | null, now: Date): Date | null {
  if (schedule === "off") return null;
  if (!slotTime) return nextSlotTime(schedule, DEFAULT_SLOT, now);
  const step = periodDays[schedule] * DAY_MS;
  let next = slotTime.getTime() + step;
  if (next <= now.getTime()) next += Math.ceil((now.getTime() - next + 1) / step) * step;
  return new Date(next);
}

export const weekdayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

/** "2:15 am", "10 pm". */
export function slotTimeText(minute: number): string {
  const h = Math.floor(minute / 60);
  const m = minute % 60;
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${hour}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "am" : "pm"}`;
}

/** The early hours of a morning belong to the night before, so 2 am Monday reads as Sunday night. */
const isEarlyHours = (minute: number) => minute < 6 * 60;

/**
 * How a schedule reads: "Only When You Ask", "Nightly at 2:15 am", "Weekly, Sunday at 10 pm",
 * "Weekly, Sunday night at 2:15 am" for the early hours of Monday, "Every 4 Weeks, Sunday at 10 pm".
 */
export function describeSchedule(schedule: Schedule, slot: Slot): string {
  if (schedule === "off") return "Only When You Ask";
  const { minute, weekday } = cleanSlot(slot);
  const time = slotTimeText(minute);
  if (schedule === "daily") return `Nightly at ${time}`;
  const day = isEarlyHours(minute) ? `${weekdayNames[(weekday + 6) % 7]} night` : weekdayNames[weekday];
  return `${schedule === "weekly" ? "Weekly" : "Every 4 Weeks"}, ${day} at ${time}`;
}

/** Every slot time in a day, for the time picker. */
export const slotTimes = Array.from({ length: (24 * 60) / SLOT_STEP_MINUTES }, (_, i) => i * SLOT_STEP_MINUTES);

export type StaggerInput = { id: string; name: string; pageByPage: boolean };
export type StaggerResult = { id: string; name: string; slot: Slot };

/**
 * Spreads suppliers across the Sunday night window, one slot every 15 minutes from 10 pm Sunday to 4:45 am Monday,
 * as evenly as the count allows. 84 or fewer suppliers never share a slot with more than two others. Page by page
 * suppliers, which take longest, are spaced out through the night rather than bunched together.
 */
export function staggerSlots(suppliers: StaggerInput[], window: { startWeekday: number; startMinute: number; hours: number } = UPDATE_WINDOW): StaggerResult[] {
  const slots = Math.floor((window.hours * 60) / SLOT_STEP_MINUTES);
  const byName = (a: StaggerInput, b: StaggerInput) => a.name.localeCompare(b.name, "en-AU");
  const heavy = suppliers.filter((s) => s.pageByPage).sort(byName);
  const light = suppliers.filter((s) => !s.pageByPage).sort(byName);
  // Place the heavy ones at even gaps, then fill round them in name order.
  const ordered: StaggerInput[] = [];
  const total = suppliers.length;
  let h = 0;
  let l = 0;
  for (let i = 0; i < total; i++) {
    const heavyDue = h < heavy.length && Math.floor((h * total) / heavy.length) <= i;
    if ((heavyDue || l >= light.length) && h < heavy.length) ordered.push(heavy[h++]);
    else ordered.push(light[l++]);
  }
  // Even spacing keeps each slot at or under the limit while the suppliers fit. With more than that, slots go over
  // it evenly, and the running limit holds the extra ones back until a place is free.
  return ordered.map((s, i) => {
    const index = Math.min(slots - 1, Math.floor((i * slots) / Math.max(1, total)));
    const offset = window.startMinute + index * SLOT_STEP_MINUTES;
    return { id: s.id, name: s.name, slot: { minute: offset % (24 * 60), weekday: (window.startWeekday + Math.floor(offset / (24 * 60))) % 7 } };
  });
}

/**
 * Which waiting runs may start now. Oldest first, at most enough to bring the running count up to the limit,
 * never two for one supplier, and never one for a supplier that already has a run going.
 */
export function chooseRunsToStart<T extends { id: string; supplierId: string }>(waiting: T[], busySuppliers: Iterable<string>, runningCount: number, max = MAX_CONCURRENT_RUNS): T[] {
  const busy = new Set(busySuppliers);
  const room = Math.max(0, max - runningCount);
  const chosen: T[] = [];
  for (const run of waiting) {
    if (chosen.length >= room) break;
    if (busy.has(run.supplierId)) continue;
    busy.add(run.supplierId);
    chosen.push(run);
  }
  return chosen;
}

/** A page by page supplier that has not had a full read for this many days gets one at its next scheduled run. */
export const FULL_CHECK_MAX_DAYS = 35;

/**
 * Whether a time falls on the first Sunday night of its month, Brisbane time. A night runs noon to noon, so the early
 * hours of Monday belong to Sunday night.
 */
export function isFirstSundayNight(at: Date): boolean {
  const night = new Date(at.getTime() + BRISBANE_OFFSET_MS - 12 * 60 * 60 * 1000);
  return night.getUTCDay() === 0 && night.getUTCDate() <= 7;
}

/**
 * Whether a scheduled run reads every product page again rather than only new and changed ones. On the first Sunday
 * night of each month every supplier gets a full read, so a price change on a page that gives no change date is still
 * caught. A supplier scheduled on another day gets one when its last full read is over five weeks old, or it has
 * never had one.
 */
export function wantsFullRead(at: Date, lastFullAt: Date | null): boolean {
  if (isFirstSundayNight(at)) return true;
  return !lastFullAt || at.getTime() - lastFullAt.getTime() > FULL_CHECK_MAX_DAYS * DAY_MS;
}
