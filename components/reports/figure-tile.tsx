import { ArrowDownRight, ArrowRight, ArrowUpRight } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { deltaWords, type Delta } from "@/lib/reports/figures";
import type { DeltaKind, Figure } from "@/lib/reports/types";
import { cn } from "@/lib/utils";

/**
 * How a figure moved against the comparison, in words with an arrow, so it never relies on colour. Green or red
 * only when the move is plainly good or bad news for the studio.
 */
export function DeltaLine({ delta, kind = "percent", upIsGood, against, as: Tag = "p", className }: { delta: Delta; kind?: DeltaKind; upIsGood?: boolean; against?: string; as?: "p" | "span"; className?: string }) {
  const Icon = delta.direction === "up" ? ArrowUpRight : delta.direction === "down" ? ArrowDownRight : ArrowRight;
  const good = upIsGood == null || delta.direction === "same" ? null : (delta.direction === "up") === upIsGood;
  // "Same as $1,200" reads better than "Same on $1,200".
  const tail = delta.direction === "same" && against ? against.replace(/^(on|from) /, "as ") : against;
  return (
    <Tag className={cn("flex flex-wrap items-center gap-x-1 text-xs", good === true ? "text-[var(--success)]" : good === false ? "text-destructive" : "text-muted-foreground", className)}>
      <Icon aria-hidden className="size-3.5 shrink-0" strokeWidth={2} />
      <span className="font-medium">{deltaWords(delta, kind)}</span>
      {tail ? <span className="text-muted-foreground">{tail}</span> : null}
    </Tag>
  );
}

/** One figure in a row of figures: label, value, how it moved, a line of context and an optional small trend. */
export function FigureTile({ figure, against, trend, href, warn, className }: { figure: Figure; against?: string; trend?: ReactNode; href?: string; warn?: boolean; className?: string }) {
  // A linked tile stretches its label's link over the whole tile, so the tile is one large target.
  return (
    <div className={cn("flex min-w-0 flex-col bg-card p-4 sm:p-5", href && "relative transition-colors hover:bg-background/60", className)}>
      <dt className="text-sm leading-snug text-muted-foreground">
        {href ? (
          <Link href={href} className="after:absolute after:inset-0 after:rounded-[inherit] hover:text-foreground focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-offset-[-2px] focus-visible:after:outline-ring">
            {figure.label}
          </Link>
        ) : (
          figure.label
        )}
      </dt>
      <dd className="mt-1.5 flex flex-wrap items-end justify-between gap-x-3 gap-y-2">
        <span className="font-heading text-[1.7rem] leading-none sm:text-[1.95rem]">{figure.value}</span>
        {trend}
      </dd>
      {figure.delta ? <DeltaLine delta={figure.delta} kind={figure.deltaKind} upIsGood={figure.upIsGood} against={against ?? (figure.previous ? `${figure.deltaKind === "count" ? "from" : "on"} ${figure.previous}` : undefined)} className="mt-2" /> : null}
      {figure.sub ? <p className={cn("mt-1.5 text-xs", warn ? "font-medium text-destructive" : "text-muted-foreground")}>{figure.sub}</p> : null}
    </div>
  );
}

/**
 * Figure tiles joined into one rounded panel, two across on a phone. An odd last tile fills its row while the grid
 * is two across: on phones, or below desktop width for grids that stay two across until then (fill "lg").
 */
export function FigureGrid({ children, label, fill = "sm", className }: { children: ReactNode; label?: string; fill?: "sm" | "lg"; className?: string }) {
  return (
    <dl
      aria-label={label}
      className={cn(
        "grid grid-cols-2 gap-px overflow-hidden rounded-2xl bg-border shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]",
        fill === "lg" ? "max-lg:[&>*:last-child:nth-child(odd)]:col-span-2" : "max-sm:[&>*:last-child:nth-child(odd)]:col-span-2",
        className,
      )}
    >
      {children}
    </dl>
  );
}
