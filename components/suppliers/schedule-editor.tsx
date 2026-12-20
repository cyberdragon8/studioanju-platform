"use client";

import { CalendarClock } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { toast } from "sonner";
import { saveSupplierSchedule } from "@/app/(app)/suppliers/update-actions";
import { Button } from "@/components/ui/button";
import { describeSchedule, slotTimes, slotTimeText, weekdayNames, type Schedule, type Slot } from "@/lib/scraping/schedule";

// When a supplier updates, on its page: "Weekly, Sunday night at 2:15 am" and the next update. Studio admins can
// change how often, the day and the time, in Brisbane time.

const howOften: Record<Schedule, string> = { off: "Only When You Ask", daily: "Every Night", weekly: "Every Week", monthly: "Every 4 Weeks" };
const nextFormat = new Intl.DateTimeFormat("en-AU", { weekday: "long", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Australia/Brisbane" });
const field = "h-10 w-full rounded-md bg-card px-3 text-sm ring-1 ring-inset ring-foreground/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 pointer-coarse:h-11";

export const nextUpdateText = (at: Date | null) => (at ? `Next update ${nextFormat.format(at).replace(/\b(AM|PM)\b/, (m) => m.toLowerCase())}.` : "No update is scheduled.");

export function ScheduleEditor({ supplierId, schedule, slot, nextRunAt, canEdit, canRun }: { supplierId: string; schedule: Schedule; slot: Slot; nextRunAt: Date | null; canEdit: boolean; canRun: boolean }) {
  const router = useRouter();
  const id = useId();
  const [editing, setEditing] = useState(false);
  const [pending, startTransition] = useTransition();
  const [value, setValue] = useState({ schedule, weekday: slot.weekday, minute: slot.minute });

  const save = () =>
    startTransition(async () => {
      const result = await saveSupplierSchedule(supplierId, value).catch(() => null);
      if (!result) return void toast.error("The schedule could not be saved. Try again.");
      if (!result.ok) return void toast.error(result.formError);
      toast.success(`Saved: ${result.text}`);
      setEditing(false);
      router.refresh();
    });

  return (
    <section aria-label="Update schedule" data-guide="supplier.schedule" className="mt-4 rounded-xl bg-background/70 px-4 py-3.5 ring-1 ring-foreground/[0.06]">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <p className="flex min-w-0 items-start gap-2.5">
          <CalendarClock aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" strokeWidth={1.8} />
          <span className="min-w-0">
            <span className="block text-[15px] font-medium">{canRun ? describeSchedule(schedule, slot) : "Not scheduled"}</span>
            <span className="block text-[13px] text-muted-foreground">{canRun ? (schedule === "off" ? "Updates only when you press Import Products Now." : `${nextUpdateText(nextRunAt)} Brisbane time.`) : "Set up the website import first, under Import Settings."}</span>
          </span>
        </p>
        {canEdit && canRun && !editing ? (
          <Button type="button" variant="outline" size="sm" onClick={() => setEditing(true)}>
            Change
          </Button>
        ) : null}
      </div>
      {editing ? (
        <div className="mt-3.5 grid gap-3 sm:grid-cols-3">
          <label className="grid gap-1 text-[13px]" htmlFor={`${id}-often`}>
            How Often
            <select id={`${id}-often`} className={field} value={value.schedule} onChange={(e) => setValue({ ...value, schedule: e.target.value as Schedule })}>
              {(Object.keys(howOften) as Schedule[]).map((k) => (
                <option key={k} value={k}>
                  {howOften[k]}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-[13px]" htmlFor={`${id}-day`}>
            Day
            <select id={`${id}-day`} className={field} value={value.weekday} disabled={value.schedule === "off" || value.schedule === "daily"} onChange={(e) => setValue({ ...value, weekday: Number(e.target.value) })}>
              {weekdayNames.map((name, i) => (
                <option key={name} value={i}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-[13px]" htmlFor={`${id}-time`}>
            Time
            <select id={`${id}-time`} className={field} value={value.minute} disabled={value.schedule === "off"} onChange={(e) => setValue({ ...value, minute: Number(e.target.value) })}>
              {slotTimes.map((m) => (
                <option key={m} value={m}>
                  {slotTimeText(m)}
                </option>
              ))}
            </select>
          </label>
          <p className="text-[13px] text-muted-foreground sm:col-span-3">
            {describeSchedule(value.schedule, value)}. Updates for the whole studio run on Sunday night, between 10 pm and 5 am, three at a time.
          </p>
          <div className="flex gap-2 sm:col-span-3">
            <Button type="button" size="sm" disabled={pending} onClick={save}>
              {pending ? "Saving" : "Save Schedule"}
            </Button>
            <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
