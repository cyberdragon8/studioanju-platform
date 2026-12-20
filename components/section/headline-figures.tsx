import { ArrowDown, ArrowRight, ArrowUp } from "lucide-react";
import type { ReactNode } from "react";
import type { Change } from "@/lib/finance/format";
import { cn } from "@/lib/utils";

// The figures at the top of a section's overview: four large serif figures joined into one panel, each with a
// short label, a quiet line, and how it moved as quiet text with an arrow. A smaller row of figures can sit under
// them. Figures use lining numerals of equal width in the body face for small text, and never a monospace face.

const figures = "tabular-nums lining-nums";

/** How a figure moved against the period before, as quiet text with an arrow. */
export function ChangeLine({ change, className }: { change: Change | null | undefined; className?: string }) {
  if (!change || change.direction === "none") return null;
  const Icon = change.direction === "up" ? ArrowUp : change.direction === "down" ? ArrowDown : ArrowRight;
  return (
    <p className={cn("flex items-center gap-1 text-[13px] leading-snug text-muted-foreground", figures, className)}>
      <Icon aria-hidden className="size-3.5 shrink-0 text-foreground/70" strokeWidth={2} />
      {change.text}
    </p>
  );
}

/** One of the four big figures: a short label, a large serif figure, and a quiet line or two. */
export function BigFigure({ label, value, sub, change, tone, help }: { label: ReactNode; value: ReactNode; sub?: ReactNode; change?: Change | null; tone?: "warn" | "clay"; help?: ReactNode }) {
  return (
    <div className="flex flex-col bg-card px-5 py-5 sm:px-6 sm:py-6">
      <dt className="flex min-h-6 items-center gap-1 text-sm font-medium text-muted-foreground">
        {label} {help}
      </dt>
      <dd className={cn("mt-1.5 font-heading text-[2rem] leading-none sm:text-[2.5rem]", figures, tone === "warn" && "text-destructive", tone === "clay" && "text-clay")}>{value}</dd>
      {sub ? <p className="mt-2 text-[13px] leading-snug text-muted-foreground">{sub}</p> : null}
      <ChangeLine change={change} className="mt-auto pt-2" />
    </div>
  );
}

export type Headline = { label: ReactNode; value: ReactNode; sub?: ReactNode; change?: Change | null; tone?: "warn" | "clay"; help?: ReactNode; key?: string };

/** The row of four big figures, two across on a phone. */
export function HeadlineFigures({ items, label, className }: { items: Headline[]; label?: string; className?: string }) {
  return (
    <dl aria-label={label} className={cn("grid grid-cols-2 gap-px overflow-hidden rounded-2xl bg-border shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] lg:grid-cols-4 print:shadow-none", className)}>
      {items.map((f, i) => (
        <BigFigure key={f.key ?? (typeof f.label === "string" ? f.label : i)} label={f.label} value={f.value} sub={f.sub} change={f.change} tone={f.tone} help={f.help} />
      ))}
    </dl>
  );
}

export type SmallFigure = { label: ReactNode; value: ReactNode; sub?: ReactNode; change?: Change | null; tone?: "warn"; help?: ReactNode; key?: string };

/** The small row of figures under the four, with no panel around them. The change line wins over the sub line. */
export function SecondaryFigures({ items, className }: { items: SmallFigure[]; className?: string }) {
  return (
    <dl className={cn("mt-3 grid grid-cols-2 gap-x-6 gap-y-4 px-1 lg:grid-cols-4", className)}>
      {items.map((f, i) => (
        <div key={f.key ?? (typeof f.label === "string" ? f.label : i)} className="min-w-0 px-4 sm:px-5">
          <dt className="flex min-h-6 items-center gap-1 text-xs font-medium text-muted-foreground">
            {f.label} {f.help}
          </dt>
          <dd className={cn("text-lg font-semibold leading-tight", figures, f.tone === "warn" && "text-destructive")}>{f.value}</dd>
          <p className="mt-0.5 text-xs leading-snug text-muted-foreground">{f.change && f.change.direction !== "none" ? f.change.text : f.sub}</p>
        </div>
      ))}
    </dl>
  );
}
