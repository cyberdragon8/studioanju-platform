import { ArrowDownRight, ArrowRight, ArrowUpRight, Check, type LucideIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { deltaWords, type Delta } from "@/lib/reports/figures";
import type { DeltaKind } from "@/lib/reports/types";
import { cn } from "@/lib/utils";

// The dashboard's building blocks, so every section looks the same: one card with one header style (a serif
// title, a quiet note and one quiet link on the right), plain rows, and figures in the serif with their change in
// words. Sage marks good news and clay what needs action.

/** A link in a card header, or at the end of a list: quiet, with an arrow. */
export function QuietLink({ href, children, className }: { href: string; children: ReactNode; className?: string }) {
  return (
    <Link href={href} className={cn("inline-flex min-h-11 shrink-0 items-center gap-1 text-sm text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline pointer-fine:min-h-0", className)}>
      {children}
      <ArrowUpRight aria-hidden className="size-4" />
    </Link>
  );
}

/** One block of a section. The label names the region for screen readers and tests. */
export function DashCard({ title, label, note, action, children, guide, className, bodyClassName }: { title: string; label?: string; note?: ReactNode; action?: ReactNode; children: ReactNode; guide?: string; className?: string; bodyClassName?: string }) {
  return (
    <section aria-label={label ?? title} data-guide={guide} className={cn("flex min-w-0 flex-col overflow-hidden rounded-2xl bg-card shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]", className)}>
      <header className="flex min-h-[3.75rem] flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-border/60 px-5 py-3 sm:px-6">
        <h2 className="flex flex-wrap items-baseline gap-x-3 gap-y-1 font-heading text-[1.4rem] leading-tight">
          {title}
          {note ? <span className="font-sans text-sm font-normal text-clay">{note}</span> : null}
        </h2>
        {action}
      </header>
      <div className={cn("flex flex-1 flex-col", bodyClassName)}>{children}</div>
    </section>
  );
}

/** The calm empty state a card shows when there is nothing to do: a tick, a short line and what will show here. */
export function UpToDate({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-1 items-center gap-3.5 px-5 py-4 sm:px-6">
      <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-full bg-sage/12 text-sage">
        <Check className="size-4" strokeWidth={2} />
      </span>
      <p className="min-w-0">
        <span className="block text-[14.5px] leading-snug font-medium text-foreground">You are up to date.</span>
        <span className="block text-[13.5px] leading-snug text-muted-foreground">{children}</span>
      </p>
    </div>
  );
}

/** A row in a card's list: a quiet icon, the title as a link, a line of detail, and the project and time on the right. */
export function DashRow({ href, icon: Icon, title, detail, meta, flag }: { href: string; icon?: LucideIcon; title: string; detail?: ReactNode; meta?: ReactNode; flag?: string | null }) {
  return (
    <li>
      <Link href={href} className="group grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3.5 px-5 py-3 transition-colors hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:px-6 pointer-coarse:min-h-14">
        <span aria-hidden className="mt-0.5 flex size-8 items-center justify-center rounded-full bg-muted text-muted-foreground">
          {Icon ? <Icon className="size-4" strokeWidth={1.7} /> : null}
        </span>
        <span className="min-w-0">
          <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
            <span className="text-[14.5px] font-medium leading-snug break-words text-foreground group-hover:underline group-hover:underline-offset-4">{title}</span>
            {flag ? <span className="text-xs font-medium text-clay">{flag}</span> : null}
          </span>
          {detail ? <span className="mt-0.5 block text-[13px] leading-snug text-muted-foreground">{detail}</span> : null}
          {meta ? <span className="mt-0.5 block text-xs text-muted-foreground sm:hidden">{meta}</span> : null}
        </span>
        {meta ? <span className="hidden max-w-[18rem] truncate pt-0.5 text-right text-xs text-muted-foreground sm:block">{meta}</span> : null}
      </Link>
    </li>
  );
}

/** How a figure moved against last month: an arrow and words, sage when it is plainly good news and clay when it is not. */
export function QuietDelta({ delta, kind = "percent", against, upIsGood }: { delta: Delta; kind?: DeltaKind; against?: string; upIsGood?: boolean }) {
  const Icon = delta.direction === "up" ? ArrowUpRight : delta.direction === "down" ? ArrowDownRight : ArrowRight;
  const tail = delta.direction === "same" && against ? against.replace(/^(on|from) /, "as ") : against;
  const good = upIsGood == null || delta.direction === "same" ? null : (delta.direction === "up") === upIsGood;
  return (
    <p className={cn("mt-2 flex flex-wrap items-center gap-x-1 text-xs text-muted-foreground", good === true && "[&>svg]:text-sage", good === false && "[&>svg]:text-clay")}>
      <Icon aria-hidden className="size-3.5 shrink-0" strokeWidth={2} />
      <span className={cn("font-medium", good === true ? "text-sage" : good === false ? "text-clay" : "text-foreground/80")}>{deltaWords(delta, kind)}</span>
      {tail ? <span>{tail}</span> : null}
    </p>
  );
}

/** One figure: label, the value in the serif, how it moved, and a line of context. A link makes the whole figure one target. */
export function DashFigure({
  label,
  value,
  sub,
  subTone,
  delta,
  deltaKind,
  upIsGood,
  against,
  href,
  trend,
  valueTone,
  detail,
  subAtFoot,
}: {
  label: string;
  value: string;
  sub?: string;
  subTone?: "clay" | "sage";
  delta?: Delta | null;
  deltaKind?: DeltaKind;
  upIsGood?: boolean;
  against?: string;
  href?: string;
  trend?: ReactNode;
  /** Colours the value, such as clay when something is waiting. */
  valueTone?: "clay" | "sage";
  /** A small line or bar directly under the value, such as a progress bar or a second labelled figure. */
  detail?: ReactNode;
  /** Sits the sub line at the foot of the figure, so a row of figures share one baseline. */
  subAtFoot?: boolean;
}) {
  return (
    <div className={cn("flex min-w-0 flex-col bg-card px-5 py-4 sm:px-6 sm:py-5", href && "relative transition-colors hover:bg-muted/40")}>
      <dt className="text-sm leading-snug text-muted-foreground">
        {href ? (
          <Link href={href} className="after:absolute after:inset-0 hover:text-foreground focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-offset-[-2px] focus-visible:after:outline-ring">
            {label}
          </Link>
        ) : (
          label
        )}
      </dt>
      <dd className="mt-1.5 flex flex-wrap items-end justify-between gap-x-3 gap-y-2">
        <span className={cn("font-heading text-[1.9rem] leading-none", valueTone === "clay" ? "text-clay" : valueTone === "sage" ? "text-sage" : null)}>{value}</span>
        {trend}
      </dd>
      {delta ? (
        <dd>
          <QuietDelta delta={delta} kind={deltaKind} against={against} upIsGood={upIsGood} />
        </dd>
      ) : null}
      {detail ? <dd className="mt-2">{detail}</dd> : null}
      {sub ? <dd className={cn(subAtFoot ? "mt-auto pt-2" : "mt-1.5", "text-xs", subTone === "clay" ? "font-medium text-clay" : subTone === "sage" ? "font-medium text-sage" : "text-muted-foreground")}>{sub}</dd> : null}
    </div>
  );
}

/** Figures joined by hairlines inside a card body: two across on a phone, then the given number. */
export function FigureRow({ children, label, className }: { children: ReactNode; label: string; className?: string }) {
  return (
    <dl aria-label={label} className={cn("grid grid-cols-2 gap-px bg-border/60", className)}>
      {children}
    </dl>
  );
}

/** What a card says when there is nothing in it. */
export function Quiet({ children }: { children: ReactNode }) {
  return <p className="px-5 py-5 text-sm text-muted-foreground sm:px-6">{children}</p>;
}
