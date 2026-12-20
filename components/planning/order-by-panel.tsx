import Link from "next/link";
import { Panel, PanelList, PanelRow } from "@/components/ui/panel";
import { formatDate } from "@/lib/format";
import { orderByText } from "@/lib/planning/rules";
import { scheduleOrderBys } from "@/lib/planning/server";
import { accentText } from "@/lib/ui/accents";
import { cn } from "@/lib/utils";

const weeks = (days: number) => (days % 7 === 0 ? `${days / 7} ${days === 7 ? "week" : "weeks"}` : `${days} days`);

/**
 * Every chosen item not yet ordered, with the day it must be ordered by to arrive for installation: the installation
 * day less the supplier's lead time (or the studio's default). Soonest first. On the project's Orders page, under Delivery.
 */
export async function OrderByPanel({ studioId, projectId, today, className }: { studioId: string; projectId: string; today: string; className?: string }) {
  const data = await scheduleOrderBys(studioId, projectId, today).catch(() => null);
  if (!data) return null;
  const risky = new Set(data.risks.flatMap((r) => (r.slotId && r.kind === "order" ? [r.slotId] : [])));
  const base = `/projects/${projectId}`;
  return (
    <Panel
      id="order-by"
      data-guide="orders.order-by"
      className={cn("scroll-mt-32", className)}
      title="Order By Dates"
      description={
        data.install
          ? `Counted back from ${data.install.source === "milestone" ? "the Installation milestone" : data.install.source === "event" ? "the install day on the calendar" : "the target completion date"} on ${formatDate(data.install.date)}, less each supplier's lead time.`
          : "Add a target completion date or an Installation milestone to work out when each item must be ordered."
      }
      action={
        <Link href={`${base}/schedule`} className="inline-flex min-h-11 items-center font-medium underline underline-offset-4 pointer-fine:min-h-0">
          Open Selections
        </Link>
      }
      flush={data.orderBys.length > 0}
    >
      {data.orderBys.length ? (
        <PanelList label="Order by dates">
          {data.orderBys.map((o) => (
            <PanelRow key={o.item.id} className="items-start">
              <span className="min-w-0">
                <span className="block font-medium">{o.item.name}</span>
                <span className="block text-sm text-muted-foreground">
                  {o.item.productName}, {o.item.roomName}. Lead time {weeks(o.leadTimeDays)}
                  {o.item.leadTimeDays == null ? " (studio default)" : ""}.{o.item.shiftDays ? ` Moved ${o.item.shiftDays === 1 ? "1 day" : `${o.item.shiftDays} days`} later by a late approval.` : ""}
                </span>
              </span>
              <span className="text-right text-sm">
                <span className={cn("block", o.state === "later" ? "text-foreground/80" : "font-medium")}>{orderByText(o.date, today)}</span>
                {risky.has(o.item.id) ? <span className={cn("block font-medium", accentText.clay)}>At Risk</span> : null}
              </span>
            </PanelRow>
          ))}
        </PanelList>
      ) : data.install ? (
        <p className="text-muted-foreground">Every chosen item has been ordered, or nothing is chosen yet.</p>
      ) : null}
    </Panel>
  );
}
