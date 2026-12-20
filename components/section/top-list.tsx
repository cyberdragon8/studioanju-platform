import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { EmptyNote } from "./explain";

// A short list on an overview, usually the top three of something, with See All to the tab that has the rest and
// a one line empty state. A row that needs attention says so in clay text, never with a coloured dot.

export type TopListRow = { id: string; href?: string; name: string; sub?: ReactNode; amount?: ReactNode; warn?: boolean; good?: boolean };

/** The See All link for the corner of a card or panel. It keeps the page in place when it changes tab. */
export function SeeAllLink({ href, total, top = 3, label }: { href: string; total?: number; top?: number; label?: string }) {
  return (
    <Link href={href} scroll={false} className="inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4 pointer-fine:min-h-0">
      {label ?? (total !== undefined && total > top ? `See All ${total}` : "See All")}
    </Link>
  );
}

export function TopList({ title, label, more, empty, rows }: { title: string; label: string; more?: ReactNode; empty: ReactNode; rows: TopListRow[] }) {
  return (
    <section aria-label={title} className="rise rounded-2xl bg-card shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
      <header className="flex items-center justify-between gap-4 px-5 pt-4 pb-2 sm:px-6">
        <h2 className="text-base leading-tight">{title}</h2>
        {rows.length ? more : null}
      </header>
      {rows.length ? (
        <ul aria-label={label} className="divide-y divide-border/70 border-t border-border/70">
          {rows.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-4 px-5 py-3 text-sm sm:px-6">
              <span className="min-w-0">
                {r.href ? (
                  <Link href={r.href} className="block truncate font-medium underline-offset-4 hover:underline">
                    {r.name}
                  </Link>
                ) : (
                  <span className="block truncate font-medium">{r.name}</span>
                )}
                {r.sub ? <span className={cn("block truncate text-xs", r.warn ? "text-destructive" : r.good ? "text-[var(--success)]" : "text-muted-foreground")}>{r.sub}</span> : null}
              </span>
              {r.amount !== undefined ? <span className="shrink-0 font-medium tabular-nums lining-nums">{r.amount}</span> : null}
            </li>
          ))}
        </ul>
      ) : (
        <EmptyNote className="px-5 pt-1 pb-4 sm:px-6">{empty}</EmptyNote>
      )}
    </section>
  );
}
