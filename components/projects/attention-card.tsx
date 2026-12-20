"use client";

import { AlertTriangle, CalendarX, CheckCircle2, Flag, ListTodo, Percent, ReceiptText, RefreshCw, Ruler, ShoppingCart, Tag, ThumbsUp, Truck, Wallet, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { card } from "@/components/projects/overview";
import { smallAction } from "@/components/projects/workspace/ui";
import { attentionShown, type AttentionIcon, type ProjectAttentionRow } from "@/lib/projects/attention";
import { cn } from "@/lib/utils";

const icons: Record<AttentionIcon, LucideIcon> = {
  calendar: CalendarX,
  task: ListTodo,
  milestone: Flag,
  cart: ShoppingCart,
  truck: Truck,
  invoice: ReceiptText,
  approval: ThumbsUp,
  budget: Wallet,
  margin: Percent,
  tag: Tag,
  refresh: RefreshCw,
  ruler: Ruler,
};

/**
 * The top of a project's overview rail: every outstanding problem, worst first, each with a short red title, one
 * muted line and a small button to fix it. Five show, the rest behind Show All. When nothing is outstanding it is a
 * single quiet line.
 */
export function AttentionCard({ rows }: { rows: ProjectAttentionRow[] }) {
  const [all, setAll] = useState(false);
  if (!rows.length) {
    return (
      <section aria-label="Needs Attention" data-guide="project.attention" className={cn(card, "rise flex items-center gap-2 px-4 py-3 text-sm text-muted-foreground")}>
        <CheckCircle2 aria-hidden className="size-4 shrink-0 text-sage" strokeWidth={1.8} />
        Nothing Needs Attention
      </section>
    );
  }
  const { shown, hidden } = attentionShown(rows);
  const list = all ? rows : shown;
  return (
    <section aria-label="Needs Attention" data-guide="project.attention" className={cn(card, "rise p-4")}>
      <div className="mb-2 flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 font-sans text-[15px] font-semibold leading-tight">
          <AlertTriangle aria-hidden className="size-4 text-clay" strokeWidth={1.8} />
          Needs Attention
        </h2>
        <span className="text-sm font-semibold text-clay" aria-label={`${rows.length} ${rows.length === 1 ? "item" : "items"}`}>
          {rows.length}
        </span>
      </div>
      <ul className="grid divide-y divide-border/70">
        {list.map((row) => {
          const Icon = icons[row.icon];
          return (
            <li key={row.key} className="flex items-start gap-2.5 py-2 first:pt-1 last:pb-0">
              <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-clay" strokeWidth={1.8} />
              <div className="min-w-0 flex-1">
                <p className="text-[13.5px] font-medium leading-snug text-clay">{row.title}</p>
                <p className="truncate text-[12.5px] leading-snug text-muted-foreground" title={row.detail}>
                  {row.detail}
                </p>
              </div>
              <Link href={row.href} className={cn(smallAction, "h-7 px-2.5 text-[12.5px]")}>
                {row.action}
              </Link>
            </li>
          );
        })}
      </ul>
      {hidden ? (
        <button type="button" onClick={() => setAll((v) => !v)} aria-expanded={all} className={cn(smallAction, "mt-3 w-full")}>
          {all ? "Show Fewer" : `Show All (${rows.length})`}
        </button>
      ) : null}
    </section>
  );
}
