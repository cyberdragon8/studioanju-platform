import { DashFigure, FigureRow } from "@/components/dashboard/parts";
import { budgetUse } from "@/components/projects/budget-bar";
import { formatMoney, formatPercent } from "@/lib/pricing/money";
import { poaNote } from "@/lib/pricing/poa";
import { itemLines, itemStatus, spentAgainstBudget, sumsMarginBps, type ScheduleView, type Sums } from "@/lib/selection/view-model";
import { cn } from "@/lib/utils";

/** A second figure under a column's value: a small muted label and amount, never a competing bold number. */
function Detail({ label, value, tone }: { label: string; value: string; tone?: "clay" | "sage" }) {
  return (
    <span className="block truncate text-xs text-muted-foreground">
      {label} <span className={cn("tabular-nums", tone === "clay" ? "font-medium text-clay" : tone === "sage" ? "font-medium text-sage" : "text-foreground/80")}>{value}</span>
    </span>
  );
}

/**
 * The project's figures as a row of tiles that stays at the top while the schedule scrolls: how many items are
 * chosen, what is selected against the budget, the margin for people who may see costs, and what is waiting on the client.
 */
export function SummaryBar({ view, sums, canSeeCosts }: { view: ScheduleView; sums: Sums; canSeeCosts: boolean }) {
  const basis = view.gstInclusive ? "including GST" : "before GST";
  const spent = spentAgainstBudget(sums, view.gstInclusive);
  const left = view.budgetCents == null ? null : view.budgetCents - spent;
  const over = left != null && left < 0;
  const use = budgetUse(spent, view.budgetCents, "project");
  const rate = sumsMarginBps(sums);
  const under = rate != null && rate < view.targetMarginBps;
  const toChoose = sums.items - sums.chosen;
  // Chosen but not yet approved by the client, and not already on order.
  const waiting = itemLines(view).filter((l) => ["chosen", "locked"].includes(itemStatus(l.item))).length;

  // The same figures as the dashboard's Key Figures card: four equal columns joined by hairlines, the label on top,
  // one value in the serif, a small labelled second figure under it, and the sub lines sharing one baseline.
  return (
    <section aria-label="Project budget">
      <div className="overflow-hidden rounded-2xl bg-card shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
        <FigureRow label="Project figures" className={cn("max-lg:[&>*:last-child:nth-child(odd)]:col-span-2", canSeeCosts ? "lg:grid-cols-4" : "lg:grid-cols-3")}>
          <DashFigure
            label="Items Chosen"
            value={`${sums.chosen} of ${sums.items}`}
            sub={sums.items === 0 ? "Nothing listed yet" : toChoose === 0 ? "Every item chosen" : `${toChoose} still to choose`}
            subTone={sums.items > 0 && toChoose === 0 ? "sage" : undefined}
            subAtFoot
          />
          <DashFigure
            label="Selected So Far"
            value={formatMoney(spent)}
            detail={
              <>
                {use.share != null ? (
                  <span aria-hidden className="mb-1.5 block h-1 w-full overflow-hidden rounded-full bg-foreground/[0.08]">
                    <span className={cn("block h-full rounded-full transition-[width] duration-300", use.over ? "bg-clay" : "bg-foreground/80")} style={{ width: `${use.share}%` }} />
                  </span>
                ) : null}
                <Detail label={over ? "Over Budget By" : "Budget Left"} value={left == null ? "No budget set" : formatMoney(Math.abs(left))} tone={over ? "clay" : undefined} />
              </>
            }
            sub={poaNote(sums.unpriced) ?? (view.budgetCents == null ? `Client prices ${basis}` : `${use.share ?? 0}% of ${formatMoney(view.budgetCents)} ${basis}${view.gstInclusive ? "" : `, ${formatMoney(sums.sellCents)} with GST`}`)}
            subTone={over || sums.unpriced ? "clay" : undefined}
            subAtFoot
          />
          {canSeeCosts ? (
            <DashFigure
              label="Margin So Far"
              value={formatMoney(sums.marginCents)}
              valueTone={under ? "clay" : undefined}
              detail={<Detail label="Trade Cost" value={formatMoney(sums.costCents)} />}
              sub={rate == null ? "Before GST" : `${formatPercent(rate)} of sales before GST, target ${formatPercent(view.targetMarginBps)}`}
              subTone={rate == null ? undefined : under ? "clay" : "sage"}
              subAtFoot
            />
          ) : null}
          <DashFigure
            label="Waiting on Client"
            value={String(waiting)}
            valueTone={waiting > 0 ? "clay" : undefined}
            sub={waiting ? `${waiting === 1 ? "Choice" : "Choices"} not yet approved` : sums.chosen ? "Every choice approved" : "Nothing to approve yet"}
            subTone={!waiting && sums.chosen ? "sage" : undefined}
            subAtFoot
          />
        </FigureRow>
      </div>
      <p className="sr-only">{use.text}</p>
    </section>
  );
}
