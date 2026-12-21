import { CalendarDays, Check, History } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { InboxItemRow } from "@/components/inbox/inbox-item";
import { BarList } from "@/components/reports/bar-list";
import { Sparkline } from "@/components/reports/sparkline";
import type { StudioActivity } from "@/lib/dashboard/activity";
import type { MoneyLine, Tile } from "@/lib/dashboard/insights";
import { upcomingLabels, type firstEvents } from "@/lib/dashboard/upcoming";
import type { NextFourWeeks } from "@/lib/finance/cashflow";
import { wholeDollars } from "@/lib/finance/format";
import { foldRepeats, isUnread, whenLabel, type InboxItem } from "@/lib/inbox/group";
import { formatMoney } from "@/lib/pricing/money";
import { percentText } from "@/lib/reports/figures";
import { wholeMoney } from "@/lib/reports/table";
import { attentionCounts, attentionKinds, attentionLabels, type AttentionItem } from "@/lib/tasks/attention-items";
import { phaseFor } from "@/lib/projects/steps";
import { accentSoft, accentSolid, phaseAccent, type Accent } from "@/lib/ui/accents";
import { cn } from "@/lib/utils";
import { stageLabel } from "@/lib/validation/projects";
import { DashCard, DashFigure, FigureRow, Quiet, QuietLink } from "./parts";

// The dashboard's data cards. Each is drawn in the one card style and can sit in any section, so every tab
// shows the full picture it needs without a second way of drawing the same thing.

type Days = ReturnType<typeof firstEvents>;

/** A sparkline for a headline figure, in the format of its numbers. */
export function tileTrend(t: Tile) {
  if (!t.trend) return null;
  const kind = t.trend.kind;
  return <Sparkline values={t.trend.values} labels={t.trend.labels} label={t.label} format={(v) => (kind === "money" ? wholeMoney(v) : kind === "percent" ? percentText(v) : v.toLocaleString("en-AU"))} className="h-7 w-[5.5rem]" />;
}

/** Headline figures as one card: each with its change against last month and a twelve month line. */
export function KeyFigures({ tiles, label = "Key figures", title = "Key Figures", guide, action, note = true }: { tiles: Tile[]; label?: string; title?: string; guide?: string; action?: ReactNode; note?: boolean }) {
  const cols = tiles.length >= 5 ? "lg:grid-cols-5" : tiles.length === 4 ? "lg:grid-cols-4" : tiles.length === 3 ? "lg:grid-cols-3" : "";
  return (
    <DashCard title={title} label={label} guide={guide} action={action}>
      <FigureRow label={label} className={cn("max-lg:[&>*:last-child:nth-child(odd)]:col-span-2", cols)}>
        {tiles.map((t) => (
          <DashFigure key={t.key} label={t.label} value={t.value} sub={t.sub} subTone={t.tone === "warn" ? "clay" : t.key === "owed" ? "sage" : undefined} delta={t.delta} deltaKind={t.deltaKind} upIsGood={t.upIsGood} against={t.against} href={t.href} trend={tileTrend(t)} />
        ))}
      </FigureRow>
      {note ? <p className="border-t border-border/60 px-5 py-2.5 text-xs text-muted-foreground sm:px-6">Changes compare this month so far with the same days last month. Small lines show the last twelve months.</p> : null}
    </DashCard>
  );
}

/** What other people have sent: client comments, supplier replies, enquiries and finished work. */
export function NeedsYouCard({ items, unread, seenAt, now, max = 5 }: { items: InboxItem[]; unread: number; seenAt: string | null; now: Date; max?: number }) {
  return (
    <DashCard title="Needs You" note={unread > 0 ? `${unread} new` : null} action={<QuietLink href="/inbox">Open Inbox</QuietLink>} guide="dashboard.attention">
      {items.length ? (
        <ul aria-label="Needs you" className="divide-y divide-border/60">
          {foldRepeats(items)
            .slice(0, max)
            .map(({ item, count }) => (
              <li key={item.id}>
                <InboxItemRow item={item} count={count} when={whenLabel(item.at, now)} unread={isUnread(item, seenAt)} compact />
              </li>
            ))}
        </ul>
      ) : (
        <p className="flex items-center gap-2.5 px-5 py-3 text-sm sm:px-6">
          <Check aria-hidden className="size-4 shrink-0 text-sage" strokeWidth={2} />
          <span className="font-medium">You are up to date.</span>
          <span className="truncate text-muted-foreground">New client comments, supplier replies and finished work show here.</span>
        </p>
      )}
    </DashCard>
  );
}

const attentionTone: Record<string, string> = { overdue: "text-clay", at_risk: "text-clay", today: "text-ochre" };

/** What is late, due today, at risk or waiting too long, grouped by kind, most pressing first. */
export function NeedsAttentionCard({ items, max = 6 }: { items: AttentionItem[]; max?: number }) {
  const counts = attentionCounts(items);
  const shown = items.slice(0, max);
  const summary = attentionKinds.filter((k) => counts[k]).map((k) => `${counts[k]} ${attentionLabels[k].toLowerCase()}`);
  return (
    <DashCard title="Needs Attention" note={summary.length ? summary.join(", ") : null} action={<QuietLink href="/tasks">Open Tasks</QuietLink>}>
      {items.length ? (
        <>
          {attentionKinds
            .filter((kind) => shown.some((i) => i.kind === kind))
            .map((kind) => (
              <section key={kind} aria-label={attentionLabels[kind]} className="border-b border-border/60 last:border-b-0">
                <h3 className={cn("px-5 pt-3 pb-1 font-sans text-[0.68rem] font-semibold tracking-[0.14em] uppercase sm:px-6", attentionTone[kind] ?? "text-muted-foreground")}>
                  {attentionLabels[kind]}, {counts[kind]}
                </h3>
                <ul aria-label={`Needs attention: ${attentionLabels[kind]}`} className="divide-y divide-border/40">
                  {shown
                    .filter((i) => i.kind === kind)
                    .map((item) => (
                      <li key={item.id} className="px-5 py-2.5 sm:px-6">
                        <Link href={item.href} className="inline-flex min-h-11 items-center text-[14px] font-medium break-words underline-offset-4 hover:underline pointer-fine:min-h-0">
                          {item.title}
                        </Link>
                        <span className="block text-[13px] text-muted-foreground">
                          {item.projectName}. {item.detail}
                        </span>
                      </li>
                    ))}
                </ul>
              </section>
            ))}
          {items.length > max ? <p className="border-t border-border/60 px-5 py-2.5 text-sm text-muted-foreground sm:px-6">And {items.length - max} more in Tasks.</p> : null}
        </>
      ) : (
        <p className="flex items-center gap-2.5 px-5 py-3 text-sm sm:px-6">
          <Check aria-hidden className="size-4 shrink-0 text-sage" strokeWidth={2} />
          <span className="font-medium">You are up to date.</span>
          <span className="truncate text-muted-foreground">Nothing overdue, due today or waiting too long.</span>
        </p>
      )}
    </DashCard>
  );
}

export type GlanceFigures = { inProgress: number; chosenSchemes: number; published: number; rendersThisWeek: number };

/** Four counts across the studio on soft tints. */
export function AtAGlanceCard({ figures, className }: { figures: GlanceFigures; className?: string }) {
  const tiles: { label: string; value: number; tone: Accent }[] = [
    { label: "Projects in Progress", value: figures.inProgress, tone: "slate" },
    { label: "Rooms With a Scheme", value: figures.chosenSchemes, tone: "sage" },
    { label: "Presentations Shared", value: figures.published, tone: "plum" },
    { label: "Renders This Week", value: figures.rendersThisWeek, tone: "ochre" },
  ];
  return (
    <DashCard title="At a Glance" label="At a glance" className={className} bodyClassName="p-4 sm:p-5">
      <dl className="grid grid-cols-2 gap-3">
        {tiles.map((f) => (
          <div key={f.label} className={cn("rounded-xl px-3.5 py-3", accentSoft[f.tone])}>
            <dt className="text-[12px] leading-tight opacity-90">{f.label}</dt>
            <dd className="mt-1 font-heading text-[1.8rem] leading-none text-foreground">{f.value}</dd>
          </div>
        ))}
      </dl>
    </DashCard>
  );
}

/** The next fortnight: target dates, deliveries, invoices and bills due, expiring signing links and samples due back. */
export function ComingUpCard({ days, seesCosts }: { days: Days; seesCosts: boolean }) {
  return (
    <DashCard title="Coming Up" label="Coming up" action={<span className="text-sm text-muted-foreground">Next 14 Days</span>}>
      {days.groups.length ? (
        <ol aria-label="Coming up in the next 14 days" className="divide-y divide-border/60">
          {days.groups.map((d) => (
            <li key={d.on} className="px-5 py-3 sm:px-6">
              <p className="text-xs font-semibold tracking-[0.12em] text-muted-foreground uppercase">{d.label}</p>
              <ul className="mt-1.5 flex flex-col gap-2">
                {d.events.map((e) => (
                  <li key={e.id} className="text-sm">
                    <Link href={e.href} className="font-medium underline-offset-4 hover:underline">
                      {e.title}
                    </Link>
                    <span className="block text-muted-foreground">
                      {upcomingLabels[e.kind]}. {e.detail}
                    </span>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      ) : (
        <div className="flex items-center gap-3 px-5 py-4 sm:px-6">
          <span aria-hidden className={cn("flex size-9 shrink-0 items-center justify-center rounded-full", accentSoft.slate)}>
            <CalendarDays className="size-4" strokeWidth={1.7} />
          </span>
          <p className="text-sm text-muted-foreground">Nothing due in the next fortnight: no target dates or deliveries{seesCosts ? ", and no invoices or bills" : ""}.</p>
        </div>
      )}
      {days.hidden > 0 ? <p className="border-t border-border/60 px-5 py-2.5 text-xs text-muted-foreground sm:px-6">And {days.hidden} more in the next fortnight.</p> : null}
    </DashCard>
  );
}

/** The latest work across every project, newest first. */
export function RecentActivityCard({ activity, now }: { activity: StudioActivity[]; now: Date }) {
  return (
    <DashCard title="Recent Activity" label="Recent activity">
      {activity.length ? (
        <ol aria-label="Latest activity across projects" className="divide-y divide-border/60">
          {activity.map((a) => (
            <li key={a.id} className="flex items-start justify-between gap-4 px-5 py-3 text-sm sm:px-6">
              <span className="min-w-0">
                <Link href={a.href ?? `/projects/${a.projectId}`} className="font-medium underline-offset-4 hover:underline">
                  {a.projectName}
                </Link>
                <span className="block text-muted-foreground">{a.text}</span>
              </span>
              <span className="shrink-0 text-xs whitespace-nowrap text-muted-foreground">{whenLabel(a.at.toISOString(), now)}</span>
            </li>
          ))}
        </ol>
      ) : (
        <div className="flex items-center gap-3 px-5 py-4 sm:px-6">
          <span aria-hidden className={cn("flex size-9 shrink-0 items-center justify-center rounded-full", accentSoft.ochre)}>
            <History className="size-4" strokeWidth={1.7} />
          </span>
          <p className="text-sm text-muted-foreground">Work on projects shows here as it happens.</p>
        </div>
      )}
    </DashCard>
  );
}

/** Cash expected in and out over the next four weeks: four figures and a bar for each week. */
/** The Next Four Weeks card's place while the forecast loads. */
export function CashSkeleton({ className }: { className?: string }) {
  return <div role="status" aria-label="Loading" className={cn("h-72 animate-pulse rounded-2xl bg-muted motion-reduce:animate-none", className)} />;
}

/** The Next Four Weeks card once the forecast arrives. Nothing if it could not be read. */
export async function CashCardAsync({ cash, className }: { cash: Promise<NextFourWeeks | null>; className?: string }) {
  const weeks = await cash;
  return weeks ? <CashCard cash={weeks} className={className} /> : null;
}

export function CashCard({ cash, className }: { cash: NextFourWeeks; className?: string }) {
  const low = cash.lowest;
  const flat = cash.weeks.every((w) => w.closingCents === cash.weeks[0]?.closingCents);
  const balance = cash.hasOpening ? "Balance" : "Running Net";
  const top = Math.max(1, ...cash.weeks.flatMap((w) => [w.inCents, w.outCents]));
  const width = (cents: number) => `${cents > 0 ? Math.max(2, (cents / top) * 100) : 0}%`;
  return (
    <DashCard title="Next Four Weeks" note={low && low.cents < 0 ? "Cash runs short" : cash.lateInCents > 0 ? `${wholeDollars(cash.lateInCents)} late` : null} action={<QuietLink href="/finance/cash-flow">Open Cash Flow</QuietLink>} className={className}>
      <FigureRow label="Cash expected in the next four weeks" className="lg:grid-cols-4">
        <DashFigure label="Money In" value={wholeDollars(cash.inCents)} sub={cash.lateInCents > 0 ? `${wholeDollars(cash.lateInCents)} of it is late` : "Expected from clients"} subTone={cash.lateInCents > 0 ? "clay" : undefined} />
        <DashFigure label="Money Out" value={wholeDollars(cash.outCents)} sub="Expected to suppliers" />
        <DashFigure label={`${balance} in Four Weeks`} value={wholeDollars(cash.endCents)} sub={`Net ${wholeDollars(cash.netCents)}`} subTone={cash.endCents < 0 ? "clay" : cash.netCents > 0 ? "sage" : undefined} />
        <DashFigure label="Lowest Point" value={low ? wholeDollars(low.cents) : "Not Yet"} sub={low ? low.label : "Nothing expected"} subTone={low && low.cents < 0 ? "clay" : undefined} />
      </FigureRow>
      <ul aria-label="Each of the next four weeks" className="divide-y divide-border/60 border-t border-border/60">
        {cash.weeks.map((week) => (
          <li key={week.key} className="grid gap-x-6 gap-y-1.5 px-5 py-3 text-sm sm:grid-cols-[8rem_minmax(0,1fr)_auto] sm:items-center sm:px-6">
            <span className="flex items-baseline gap-2 font-medium">
              {week.label}
              {low && !flat && week.label === low.label ? <span className="text-xs font-normal text-clay">Lowest</span> : null}
            </span>
            <span aria-hidden className="flex flex-col gap-1">
              <span className="h-2 overflow-hidden rounded-full bg-muted/70">
                <span className="block h-full rounded-full bg-sage" style={{ width: width(week.inCents) }} />
              </span>
              <span className="h-2 overflow-hidden rounded-full bg-muted/70">
                <span className="block h-full rounded-full bg-clay/80" style={{ width: width(week.outCents) }} />
              </span>
            </span>
            <span className="text-muted-foreground tabular-nums sm:text-right">
              <span className="text-sage">{wholeDollars(week.inCents)} in</span>, <span className="text-clay">{wholeDollars(week.outCents)} out</span>, <span className={cn("font-medium text-foreground", week.closingCents < 0 && "text-clay")}>{wholeDollars(week.closingCents)}</span>
            </span>
          </li>
        ))}
      </ul>
      <p className="border-t border-border/60 px-5 py-2.5 text-xs text-muted-foreground sm:px-6">Green bars show money expected in, red bars money expected out. The figure at the end is the {balance.toLowerCase()} after that week.</p>
    </DashCard>
  );
}

const dayFormat = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "short", timeZone: "UTC" });

/** Money owed, oldest due first, with anything overdue in clay. */
export function MoneyListCard({ title, label, lines, empty, href, linkLabel }: { title: string; label: string; lines: MoneyLine[]; empty: string; href: string; linkLabel: string }) {
  const overdue = lines.filter((l) => l.daysOverdue > 0);
  const total = lines.reduce((s, l) => s + l.cents, 0);
  return (
    <DashCard title={title} label={label} note={overdue.length ? `${overdue.length} overdue` : null} action={<QuietLink href={href}>{linkLabel}</QuietLink>}>
      {lines.length ? (
        <>
          <ul aria-label={label} className="divide-y divide-border/60">
            {lines.slice(0, 6).map((l) => (
              <li key={l.id}>
                <Link href={l.href} className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 px-5 py-2.5 text-sm transition-colors hover:bg-muted/50 sm:px-6">
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{l.title === l.who ? l.who : `${l.who}, ${l.title}`}</span>
                    <span className="block truncate text-xs text-muted-foreground">{l.projectName}</span>
                  </span>
                  <span className="text-right">
                    <span className="block font-medium tabular-nums">{wholeMoney(l.cents)}</span>
                    <span className={cn("block text-xs", l.daysOverdue > 0 ? "font-medium text-clay" : "text-muted-foreground")}>
                      {l.daysOverdue > 0 ? `${l.daysOverdue} ${l.daysOverdue === 1 ? "day" : "days"} overdue` : `Due ${dayFormat.format(new Date(`${l.dueDate}T00:00:00Z`))}`}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <p className="border-t border-border/60 px-5 py-2.5 text-xs text-muted-foreground sm:px-6">
            {lines.length} in all, {wholeMoney(total)}
            {lines.length > 6 ? `. ${linkLabel} for the rest.` : "."}
          </p>
        </>
      ) : (
        <p className="flex items-center gap-2.5 px-5 py-3 text-sm sm:px-6">
          <Check aria-hidden className="size-4 shrink-0 text-sage" strokeWidth={2} />
          <span className="text-muted-foreground">{empty}</span>
        </p>
      )}
    </DashCard>
  );
}

export type StageBar = { value: string; label: string; count: number };

/** How many running projects sit at each stage, in each stage's colour. */
export function StagesCard({ byStage, completeThisYear, seesCosts }: { byStage: StageBar[]; completeThisYear: number; seesCosts: boolean }) {
  return (
    <DashCard title="Projects by Stage" label="Projects by stage" action={seesCosts ? <QuietLink href="/reports/projects">Report</QuietLink> : null} bodyClassName="px-5 pt-2 pb-4 sm:px-6">
      {byStage.some((s) => s.count) ? (
        <BarList
          label="Running projects at each stage"
          bars={byStage.map((s) => ({ key: s.value, label: s.label, value: s.count, display: String(s.count), accent: phaseAccent[s.value] ?? "slate", href: seesCosts ? `/reports/projects?stage=${s.value}` : `/projects?stage=${s.value}` }))}
        />
      ) : (
        <p className="py-3 text-sm text-muted-foreground">No projects are running. Start one with New Project.</p>
      )}
      <p className="mt-2 text-xs text-muted-foreground">
        {completeThisYear} {completeThisYear === 1 ? "project" : "projects"} completed this financial year.
      </p>
    </DashCard>
  );
}

export type ProjectCardData = { id: string; name: string; clientName: string | null; stage: string; budgetCents: number | null; rooms: number; cover: string | null; arrived?: boolean };

/** The most recently worked on projects, each with its latest render or inspiration picture. */
export function ProjectCards({ projects }: { projects: ProjectCardData[] }) {
  return (
    <section aria-label="Recent projects" className="min-w-0">
      <div className="mb-3 flex items-end justify-between gap-6">
        <h2 className="font-heading text-[1.4rem] leading-tight">Recent Projects</h2>
        <QuietLink href="/projects">All Projects</QuietLink>
      </div>
      {projects.length ? (
        <ul className="grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-2">
          {projects.map((p) => (
            <li key={p.id} className="min-w-0">
              <Link href={`/projects/${p.id}`} className="card-link group flex h-full items-stretch gap-4 overflow-hidden rounded-2xl bg-card p-3 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
                <span className="relative size-[5.5rem] shrink-0 overflow-hidden rounded-xl bg-muted">
                  {p.cover ? (
                    // eslint-disable-next-line @next/next/no-img-element -- private file served by our own route
                    <img src={p.cover} alt="" className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-[1.04]" />
                  ) : (
                    <span className="flex h-full items-end bg-[linear-gradient(135deg,#ebe7df,#d9d2c5)] p-2.5 dark:bg-[linear-gradient(135deg,#2a2724,#1f1d1b)]">
                      <span className="font-heading text-3xl italic text-foreground/25">{p.name.slice(0, 1)}</span>
                    </span>
                  )}
                </span>
                <span className="flex min-w-0 flex-col justify-center py-1 pr-1">
                  <span className={cn("self-start rounded-md px-2.5 py-0.5 text-[11px] font-medium", accentSolid[phaseAccent[phaseFor(p.stage, p.arrived)] ?? "slate"])}>{stageLabel(p.stage, p.arrived)}</span>
                  <span className="mt-1.5 truncate font-heading text-[1.3rem] leading-tight">{p.name}</span>
                  <span className="mt-0.5 truncate text-sm text-muted-foreground">
                    {[p.clientName, `${p.rooms} ${p.rooms === 1 ? "room" : "rooms"}`, p.budgetCents != null ? `${formatMoney(p.budgetCents)} budget` : null].filter(Boolean).join(", ")}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <Quiet>No projects in progress. Create one, or import a client proposal to start it.</Quiet>
      )}
    </section>
  );
}

