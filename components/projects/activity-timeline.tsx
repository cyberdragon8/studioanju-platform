import { Activity, Camera, CalendarClock, ClipboardList, FileText, FolderKanban, Images, LayoutTemplate, ListChecks, MapPin, Presentation, Receipt, ShoppingCart, Sofa, Users, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { quietAction } from "@/components/projects/workspace/ui";
import { activityTime, groupByDay, type ActivityItem } from "@/lib/projects/activity-text";
import { cn } from "@/lib/utils";

// A picture for each kind of entry, from the first part of its logged action.
const kindIcons: Record<string, LucideIcon> = {
  project: FolderKanban,
  room: LayoutTemplate,
  document: FileText,
  site_visit: MapPin,
  inspiration: Images,
  schemes: Sofa,
  schedule: ListChecks,
  render: Camera,
  plan: LayoutTemplate,
  presentation: Presentation,
  proposal: FileText,
  meeting: Users,
  task: ClipboardList,
  planning: CalendarClock,
  order: ShoppingCart,
  invoice: Receipt,
  bill: Receipt,
  bills: Receipt,
};

/** The short name of where a row goes: "View Selections" reads as "Selections" on its button. */
const shortLink = (label: string) => label.replace(/^View\s+/, "");

/**
 * A project's activity, newest first, under a small heading for each day. Each row has its time, an icon for the
 * kind of change, the sentence, and a small quiet button to where it happened.
 */
export function ActivityTimeline({ items, className }: { items: ActivityItem[]; className?: string }) {
  if (!items.length) return <p className="text-sm text-muted-foreground">Nothing has happened on this project yet.</p>;
  return (
    <div className={cn("grid gap-5", className)}>
      {groupByDay(items).map((day) => (
        <section key={day.key} aria-label={day.title}>
          <h3 className="mb-1 font-sans text-[13px] font-medium text-muted-foreground">{day.title}</h3>
          <ol className="divide-y divide-border/60">
            {day.items.map((item) => {
              const Icon = (item.kind && kindIcons[item.kind]) || Activity;
              return (
                <li key={item.id} className="grid min-h-11 grid-cols-[4.25rem_1.25rem_minmax(0,1fr)_auto] items-center gap-x-2.5 py-1.5 text-sm">
                  <time dateTime={item.at.toISOString()} className="text-[12.5px] text-muted-foreground">
                    {activityTime.format(item.at)}
                  </time>
                  <Icon aria-hidden className="size-4 text-muted-foreground" strokeWidth={1.7} />
                  <span className="min-w-0 leading-snug">{item.text}</span>
                  {item.href && item.linkLabel ? (
                    <Link href={item.href} className={cn(quietAction, "-mr-2")} aria-label={item.linkLabel}>
                      {shortLink(item.linkLabel)}
                    </Link>
                  ) : (
                    <span aria-hidden />
                  )}
                </li>
              );
            })}
          </ol>
        </section>
      ))}
    </div>
  );
}

/** How many of these entries happened today, for the Activity button's count. */
export function countToday(items: ActivityItem[], now = new Date()) {
  const first = groupByDay(items, now)[0];
  return first?.title === "Today" ? first.items.length : 0;
}
