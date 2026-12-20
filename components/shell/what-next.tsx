import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

// A short numbered flow beside a form, saying what happens after it is filled in.
export function WhatNext({ title = "What Happens Next", steps, footer, className }: { title?: string; steps: { title: string; text: string }[]; footer?: ReactNode; className?: string }) {
  return (
    <aside aria-label={title} className={cn("rounded-2xl bg-card p-6 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] sm:p-7", className)}>
      <p className="eyebrow mb-4">{title}</p>
      <ol className="grid gap-0">
        {steps.map((step, i) => (
          <li key={step.title} className="relative grid grid-cols-[2rem_minmax(0,1fr)] gap-x-3 pb-5 last:pb-0">
            {i < steps.length - 1 ? <span aria-hidden className="absolute bottom-0 left-4 top-8 w-px bg-border" /> : null}
            <span aria-hidden className="relative flex size-8 items-center justify-center rounded-full bg-brand/10 font-heading text-[1.05rem] text-brand">
              {i + 1}
            </span>
            <div className="pt-1">
              <p className="font-medium leading-snug">{step.title}</p>
              <p className="mt-0.5 text-sm leading-relaxed text-muted-foreground">{step.text}</p>
            </div>
          </li>
        ))}
      </ol>
      {footer ? <div className="mt-5 border-t border-border/70 pt-4 text-sm text-muted-foreground">{footer}</div> : null}
    </aside>
  );
}
