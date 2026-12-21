import type { ReactNode } from "react";

/**
 * The Trend Brief card: the same look as SettingsCard, with the brief's title, its state and its main button on one
 * line, so they line up, and one line under them.
 */
export function BriefCard({ title, status, line, action, children }: { title: string; status: ReactNode; line: ReactNode; action: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={title} data-guide="trends.brief" className="rise flex min-w-0 scroll-mt-24 flex-col rounded-2xl bg-card px-5 py-5 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] sm:px-6">
      <header className="mb-5 grid gap-1">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
            <h2 className="font-sans text-base leading-8 font-semibold">{title}</h2>
            {status}
          </div>
          {action}
        </div>
        <p className="max-w-3xl text-sm leading-5 text-muted-foreground">{line}</p>
      </header>
      {children}
    </section>
  );
}
