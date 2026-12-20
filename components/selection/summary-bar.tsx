import type { ReactNode } from "react";
import { budgetUse } from "@/components/projects/budget-bar";
import { formatMoney, formatPercent } from "@/lib/pricing/money";
import { poaNote } from "@/lib/pricing/poa";
import { itemLines, itemStatus, spentAgainstBudget, sumsMarginBps, type ScheduleView, type Sums } from "@/lib/selection/view-model";
import { cn } from "@/lib/utils";

type Tone = "good" | "warn" | "attention";
const toneText: Record<Tone, string> = { good: "text-[var(--success)]", warn: "text-destructive", attention: "text-clay" };

/** One figure tile: a small label, one figure, and one muted line. A second, smaller figure can sit to the right. */
function Tile({ label, value, tone, aside, meter, sub, subTone }: { label: string; value: string; tone?: Tone; aside?: ReactNode; meter?: ReactNode; sub?: ReactNode; subTone?: Tone }) {
  return (
    <div className="flex min-w-0 flex-col bg-card px-4 py-3 sm:px-5 sm:py-3.5">
      <dl className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <dt className="truncate text-xs font-medium text-muted-foreground">{label}</dt>
          <dd className={cn("mt-1.5 truncate font-heading text-[1.35rem] leading-none sm:text-[1.5rem]", tone && toneText[tone])}>{value}</dd>
        </div>
        {aside}
      </dl>
      {meter}
      {sub ? <p className={cn("mt-auto truncate pt-2 text-xs leading-snug", subTone ? toneText[subTone] : "text-muted-foreground")}>{sub}</p> : null}
    </div>
  );
}

/** A smaller figure beside a tile's main one, right aligned. */
function Aside({ label, value, tone }: { label: string; value: string; tone?: Tone }) {
  return (
    <div className="min-w-0 shrink-0 text-right">
      <dt className="truncate text-xs text-muted-foreground">{label}</dt>
      <dd className={cn("mt-1.5 text-sm leading-none font-semibold", tone ? toneText[tone] : "text-foreground/85")}>{value}</dd>
    </div>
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

  return (
    <section aria-label="Project budget">
      <div className={cn("grid grid-cols-2 gap-px overflow-hidden rounded-xl bg-border shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] max-lg:[&>*:last-child:nth-child(odd)]:col-span-2", canSeeCosts ? "lg:grid-cols-4" : "lg:grid-cols-3")}>
        <Tile
          label="Items Chosen"
          value={`${sums.chosen} of ${sums.items}`}
          sub={sums.items === 0 ? "Nothing listed yet" : toChoose === 0 ? "Every item chosen" : `${toChoose} still to choose`}
          subTone={sums.items > 0 && toChoose === 0 ? "good" : undefined}
        />
        <Tile
          label="Selected So Far"
          value={formatMoney(spent)}
          aside={<Aside label={over ? "Over Budget By" : "Budget Left"} value={left == null ? "No budget set" : formatMoney(Math.abs(left))} tone={left == null ? undefined : over ? "warn" : "good"} />}
          meter={
            use.share != null ? (
              <span aria-hidden className="mt-2.5 block h-1 w-full overflow-hidden rounded-full bg-foreground/[0.08]">
                <span className={cn("block h-full rounded-full transition-[width] duration-300", use.over ? "bg-destructive" : "bg-foreground/80")} style={{ width: `${use.share}%` }} />
              </span>
            ) : null
          }
          sub={poaNote(sums.unpriced) ?? (view.budgetCents == null ? `Client prices ${basis}` : `${use.share ?? 0}% of ${formatMoney(view.budgetCents)} ${basis}${view.gstInclusive ? "" : `, ${formatMoney(sums.sellCents)} with GST`}`)}
          subTone={over ? "warn" : sums.unpriced ? "attention" : undefined}
        />
        {canSeeCosts ? (
          <Tile
            label="Margin So Far"
            value={formatMoney(sums.marginCents)}
            tone={under ? "attention" : undefined}
            aside={<Aside label="Trade Cost" value={formatMoney(sums.costCents)} />}
            sub={rate == null ? "Before GST" : `${formatPercent(rate)} of sales, before GST. Target ${formatPercent(view.targetMarginBps)}`}
            subTone={rate == null ? undefined : under ? "attention" : "good"}
          />
        ) : null}
        <Tile
          label="Waiting on Client"
          value={String(waiting)}
          tone={waiting ? "attention" : undefined}
          sub={waiting ? `${waiting === 1 ? "Choice" : "Choices"} not yet approved` : sums.chosen ? "Every choice approved" : "Nothing to approve yet"}
          subTone={!waiting && sums.chosen ? "good" : undefined}
        />
      </div>
      <p className="sr-only">{use.text}</p>
    </section>
  );
}
