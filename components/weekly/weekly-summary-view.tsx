import { ArrowRight, CalendarDays, CircleAlert, CircleCheck, Info, LayoutDashboard, ListChecks, ListTodo, MessageSquare, NotebookPen, Package, Presentation, Receipt, TrendingUp, type LucideIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { smallAction } from "@/components/projects/workspace/ui";
import { Panel } from "@/components/ui/panel";
import { formatTimestamp } from "@/lib/format";
import type { WeeklyContent, WeeklyFacts } from "@/lib/weekly/facts";
import { weekLabel } from "@/lib/weekly/week";
import { SummariseButton } from "./summarise-button";

// The look of the weekly summary card, kept apart from the database reads so it can be drawn from any summary.

export type SummaryForView = { id: string; weekStart: string; updatedAt: Date; facts: WeeklyFacts; content: WeeklyContent };

// Each Chase Next button gets the icon of the place it opens.
const chaseIcons: Record<string, LucideIcon> = {
  "Open Selections": ListChecks,
  "Open Messages": MessageSquare,
  "Open Overview": LayoutDashboard,
  "Open Money": Receipt,
  "Open Tasks": ListTodo,
  "Open Order": Package,
  "Open Presentation": Presentation,
  "Open Meeting Notes": NotebookPen,
};

function Section({ icon: Icon, title, children }: { icon: LucideIcon; title: string; children: ReactNode }) {
  return (
    <section className="min-w-0">
      <h3 className="eyebrow mb-1.5 flex items-center gap-1.5 font-sans">
        <Icon aria-hidden className="size-3.5 shrink-0" strokeWidth={1.8} />
        {title}
      </h3>
      {children}
    </section>
  );
}

/** A week's summary: the headline, What Moved and What Is Stuck side by side when there is room, then Chase Next. */
export function SummaryBody({ summary, compact }: { summary: SummaryForView; compact?: boolean }) {
  const { content, facts } = summary;
  const nothingStuck = facts.stuck.length === 0;
  return (
    <div className="@container grid gap-4">
      <p className={compact ? "font-medium leading-snug text-pretty" : "text-[15px] font-medium leading-snug text-pretty"}>{content.headline}</p>
      <div className="grid gap-4 border-t border-border/70 pt-4 @lg:grid-cols-2 @lg:gap-6">
        <Section icon={TrendingUp} title="What Moved">
          <p className="leading-relaxed text-pretty">{content.moved}</p>
        </Section>
        <Section icon={nothingStuck ? CircleCheck : CircleAlert} title="What Is Stuck">
          {nothingStuck ? (
            <p className="flex items-start gap-2 leading-relaxed">
              <CircleCheck aria-hidden className="mt-[0.2em] size-4 shrink-0 text-[var(--success)]" strokeWidth={1.8} />
              Nothing is stuck this week.
            </p>
          ) : (
            <p className="leading-relaxed text-pretty">{content.stuck}</p>
          )}
        </Section>
      </div>
      <div className="border-t border-border/70 pt-4">
        <Section icon={ListTodo} title="Chase Next">
          <ol aria-label="Chase next" className="-mb-1 divide-y divide-border/60">
            {content.chase.map((c, i) => {
              const action = facts.chase.find((f) => f.id === c.id);
              const Icon = (action && chaseIcons[action.linkLabel]) ?? ArrowRight;
              return (
                <li key={c.id} className="flex flex-col items-start gap-2 py-2.5 @md:flex-row @md:items-center @md:justify-between @md:gap-4">
                  <span className="flex min-w-0 items-start gap-2.5">
                    <span aria-hidden className="mt-px flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-[11px] font-semibold text-muted-foreground">
                      {i + 1}
                    </span>
                    <span className="min-w-0 leading-snug text-pretty">{c.text}</span>
                  </span>
                  {action ? (
                    <Link href={action.href} className={`${smallAction} ml-7.5 @md:ml-0`}>
                      <Icon aria-hidden />
                      {action.linkLabel}
                    </Link>
                  ) : null}
                </li>
              );
            })}
          </ol>
        </Section>
      </div>
    </div>
  );
}

function Footnote({ summary }: { summary: SummaryForView }) {
  return (
    <p className="mt-4 flex items-start gap-1.5 text-[12px] leading-snug text-muted-foreground">
      <Info aria-hidden className="mt-px size-3.5 shrink-0" strokeWidth={1.8} />
      <span>
        {summary.content.source === "ai" ? "Figures come from this project's records. Only the wording is written for you." : "Written from this project's records."} Updated {formatTimestamp(summary.updatedAt)}.
      </span>
    </p>
  );
}

/** "This Week", "Last Week" or "Earlier Week", for the card's header. */
export function periodLabel(weekStart: string, thisWeek: string): string {
  if (weekStart === thisWeek) return "This Week";
  const last = new Date(Date.parse(`${thisWeek}T00:00:00Z`) - 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  return weekStart === last ? "Last Week" : "Earlier Week";
}

/**
 * The weekly summary card on a project's Overview: a header with the week and Summarise This Week (Refresh once
 * this week has one), the latest week in full, and earlier weeks folded away underneath.
 */
export function WeeklySummaryView({ projectId, summaries, thisWeek, compact }: { projectId: string; summaries: SummaryForView[]; thisWeek: string; compact?: boolean }) {
  const [latest, ...earlier] = summaries;
  return (
    <Panel
      id="weekly-summary"
      eyebrow="Weekly Summary"
      title={
        <span className="flex items-center gap-2">
          <CalendarDays aria-hidden className="size-[0.9em] shrink-0 text-muted-foreground" strokeWidth={1.6} />
          {latest ? periodLabel(latest.weekStart, thisWeek) : "This Week"}
        </span>
      }
      description={latest ? weekLabel(latest.weekStart) : compact ? undefined : "What moved, what is stuck and what to chase next."}
      action={<SummariseButton projectId={projectId} refresh={latest?.weekStart === thisWeek} />}
    >
      {latest ? (
        <>
          <SummaryBody summary={latest} />
          <Footnote summary={latest} />
          {earlier.length ? (
            <details className="group mt-4 border-t border-border/70 pt-3">
              <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm font-medium underline decoration-foreground/25 underline-offset-4 hover:decoration-foreground pointer-fine:min-h-0">Earlier Weeks ({earlier.length})</summary>
              <ul aria-label="Earlier weekly summaries" className="mt-2 grid">
                {earlier.map((s) => (
                  <li key={s.id}>
                    <details className="border-t border-border/70 py-1">
                      <summary className="flex min-h-11 cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 pointer-fine:min-h-9">
                        <span className="font-medium">{weekLabel(s.weekStart)}</span>
                        <span className="text-sm text-muted-foreground">{s.content.headline}</span>
                      </summary>
                      <div className="pb-3 pt-2">
                        <SummaryBody summary={s} compact />
                      </div>
                    </details>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </>
      ) : (
        <p className="text-muted-foreground">{compact ? "No summary yet. One is written every Monday." : "No summary yet. One is written every Monday morning for each active project, or choose Summarise This Week to write one now."}</p>
      )}
    </Panel>
  );
}
