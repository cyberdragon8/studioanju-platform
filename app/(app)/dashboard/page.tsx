import { Check, ChevronDown, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { DashboardTabs, type DashboardTab } from "@/components/dashboard/dashboard-tabs";
import { AtAGlanceCard, CashCardAsync, CashSkeleton, ComingUpCard, KeyFigures, NeedsAttentionCard, NeedsYouCard, RecentActivityCard } from "@/components/dashboard/cards";
import { QuietLink } from "@/components/dashboard/parts";
import { MoneySection } from "@/components/dashboard/money-section";
import { ProjectsSection } from "@/components/dashboard/projects-section";
import { StudioSection } from "@/components/dashboard/studio-section";
import { HelpTip } from "@/components/help-tip";
import { ClientHome } from "@/components/portal/client-home";
import { HelpLink } from "@/components/shell/page-header";
import { can, roleLabels } from "@/lib/auth/permissions";
import { requireContext } from "@/lib/auth/session";
import { studioActivity } from "@/lib/dashboard/activity";
import { boardGroups } from "@/lib/dashboard/board";
import { dashboardInsights } from "@/lib/dashboard/insights";
import { projectsBoard } from "@/lib/dashboard/projects-board";
import { dashboardViewLabels, pickView, tabNote, viewsFor } from "@/lib/dashboard/sections";
import { studioFigures } from "@/lib/dashboard/studio-figures";
import { firstEvents, upcoming } from "@/lib/dashboard/upcoming";
import { nextFourWeeksCash } from "@/lib/finance/cashflow-queries";
import { brisbaneDate } from "@/lib/finance/periods";
import { inboxFeed } from "@/lib/inbox/feed";
import { isUnread } from "@/lib/inbox/group";
import { buildNeedsYou } from "@/lib/inbox/needs-you";
import { listThreads } from "@/lib/mail/queries";
import { studioOverview } from "@/lib/studio/overview";
import { setupSteps } from "@/lib/studio/setup";
import { needsAttention } from "@/lib/tasks/attention";
import { canUseTasks } from "@/lib/tasks/permissions";
import { cn } from "@/lib/utils";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/shell/page-skeleton";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Dashboard" };

const zone = "Australia/Brisbane";
function greeting(now: Date) {
  const hour = Number(new Intl.DateTimeFormat("en-AU", { hour: "numeric", hourCycle: "h23", timeZone: zone }).format(now));
  return hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
}

// The dashboard: the headline figures, then four sections with tabs across the top. Today (what needs doing
// now, with the studio's cash, counts, the next fortnight and recent work), Projects, Money (for people who may see
// Finance) and Studio. Every section is read here, so switching tabs is instant; the address keeps the open
// section as ?view=, so it can be bookmarked.
async function DashboardPage({ searchParams }: { searchParams: Promise<{ view?: string | string[] }> }) {
  const ctx = await requireContext();
  const actor = { platformRole: ctx.user.platformRole, role: ctx.role };
  const firstName = ctx.user.name.split(" ")[0];
  const now = new Date();
  const today = new Intl.DateTimeFormat("en-AU", { weekday: "long", day: "numeric", month: "long", timeZone: zone }).format(now);

  // Clients land here after signing in, so they see their home straight away.
  if (ctx.role === "client") return <ClientHome ctx={ctx} basePath="/portal" />;

  const isStudio = can(actor, "projects.manage");
  const seesCosts = can(actor, "projects.view_costs");
  // Money is for the people who may open Finance.
  const views = viewsFor({ seesMoney: isStudio && seesCosts });
  const view = pickView((await searchParams).view, views);
  const todayIso = brisbaneDate(now);
    // Cash expected in and out, only for people who see costs. The slowest read here (every running project's
  // schedule), so it is not awaited: its card streams in on its own and the rest of the dashboard shows first.
  const cash =
    isStudio && seesCosts
      ? nextFourWeeksCash(ctx.studio.id).catch((error) => {
          console.error("Next Four Weeks failed", error instanceof Error ? error.message : error);
          return null;
        })
      : null;
  const [overview, steps, feed, insights, activity, attention, board, extra, drafts] = await Promise.all([
    isStudio ? studioOverview(ctx.studio.id) : null,
    can(actor, "studio.manage_branding") ? setupSteps(ctx.studio.id) : [],
    // Enough of the feed that the items waiting on someone still fill Needs You after finished work is left out.
    isStudio ? inboxFeed(ctx, { limit: 60, now }) : null,
    isStudio ? dashboardInsights(ctx.studio.id, actor, now) : null,
    isStudio ? studioActivity(ctx.studio.id, { limit: 8, canSeeCosts: seesCosts }) : null,
    // What is late or due today. A problem reading it never stops the dashboard: those lists are simply left out.
    isStudio && canUseTasks(actor)
      ? needsAttention(ctx, { now }).catch((error) => {
          console.error("Needs Attention failed", error instanceof Error ? error.message : error);
          return null;
        })
      : null,
    isStudio ? projectsBoard(ctx.studio.id, todayIso) : [],
    isStudio ? studioFigures(ctx.studio.id, todayIso, now) : null,
    // Email drafts waiting for approval belong in Needs You, the same as on the Inbox.
    isStudio ? listThreads(ctx.studio.id, ctx.user.id, { view: "drafts" }, 20).catch(() => []) : [],
  ]);
  const remaining = steps.filter((s) => !s.done).length;

  const header = (
    <header className="rise mb-6 flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
      <div className="min-w-0">
        <p className="eyebrow mb-1.5">{today}</p>
        <h1 className="text-[2rem] leading-tight sm:text-[2.35rem]">{`${greeting(now)}, ${firstName}`}</h1>
        <p className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground">
          {ctx.studio.name}, signed in as {roleLabels[ctx.role]} <HelpTip tip="dashboard.role" />
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <HelpLink route="/dashboard" />
        {isStudio ? (
          <Link href="/projects/new" className="inline-flex h-10 items-center gap-2 rounded-md bg-primary px-5 font-medium text-primary-foreground shadow-sm transition-colors hover:bg-primary/85 pointer-coarse:h-11">
            <Plus aria-hidden className="size-4" />
            New Project
          </Link>
        ) : null}
      </div>
    </header>
  );
  if (!isStudio || !feed || !insights || !overview) return header;

  // Needs You is the Inbox's own list: replies, drafts to approve, decisions, enquiries and supplier answers, urgent
  // first. Overdue tasks and goods at risk show beside it under Needs Attention, so they are not listed twice.
  const needs = buildNeedsYou({ feed: feed.items, drafts, attention: [], now });
  const needsYou = [...needs.urgent, ...needs.rest];
  const unread = needsYou.filter((item) => isUnread(item, feed.seenAt)).length;
  const projects = boardGroups(board, insights.today);
  const counts = { today: needsYou.length + (attention?.length ?? 0), atRisk: projects.atRisk, overdueInvoices: insights.overdueInvoices };
  const tabs: DashboardTab[] = views.map((v) => ({ view: v, label: dashboardViewLabels[v], note: tabNote(v, counts) }));
  // At most eight events, soonest first, so the list stays a sensible length.
  const coming = firstEvents(upcoming(insights.events, insights.today, 14), 8);
  // The headline figures above the tabs: the same five as always. Billed This Month sits with the money on its own tab.
  const headline = insights.tiles.filter((t) => t.key !== "billed");

  // A compact strip until every setup step is done. Open it to see the steps.
  const setup =
    remaining > 0 ? (
      <section aria-label="Studio setup">
      <details className="group overflow-hidden rounded-2xl bg-card shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
        <summary className="flex min-h-14 cursor-pointer list-none flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3 sm:px-6 [&::-webkit-details-marker]:hidden">
            <h2 className="font-heading text-[1.2rem] leading-tight">Set Up Your Studio</h2>
            <span aria-hidden className="h-1.5 max-w-56 flex-1 overflow-hidden rounded-full bg-muted">
              <span className="block h-full rounded-full bg-sage" style={{ width: `${((steps.length - remaining) / steps.length) * 100}%` }} />
            </span>
            <span className="text-sm text-muted-foreground">
              {steps.length - remaining} of {steps.length} Done
            </span>
            <ChevronDown aria-hidden className="ml-auto size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
        </summary>
        <ol aria-label="Setup steps" className="grid gap-3 border-t border-border/60 px-5 py-4 sm:grid-cols-2 sm:px-6 lg:grid-cols-3">
          {steps.map((step) => (
            <li key={step.key} className={step.done ? "flex gap-3 rounded-xl bg-sage/10 p-3.5 text-muted-foreground" : "flex gap-3 rounded-xl border border-input p-3.5"}>
              <span aria-hidden className={step.done ? "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-sage text-white dark:text-[#1c1a18]" : "mt-0.5 size-5 shrink-0 rounded-full border-2 border-input"}>
                {step.done ? <Check className="size-3" strokeWidth={3} /> : null}
              </span>
              <span>
                {step.done ? (
                  <span className="font-medium">{step.title}</span>
                ) : (
                  <Link href={step.href} className="font-medium underline underline-offset-4">
                    {step.title}
                  </Link>
                )}
                <span className="mt-0.5 block text-sm">{step.text}</span>
                <span className="sr-only">{step.done ? "Done" : "To Do"}</span>
              </span>
            </li>
          ))}
        </ol>
      </details>
      </section>
    ) : null;

  return (
    <>
      {header}
      {/* The headline figures stay in view on every tab. */}
      <div className="rise mb-6">
        <KeyFigures tiles={headline} guide="dashboard.figures" action={seesCosts ? <QuietLink href="/reports/studio-performance?period=month">Studio Performance</QuietLink> : null} />
      </div>
      <DashboardTabs
        tabs={tabs}
        initial={view}
        panels={{
          today: (
            <div data-guide="dashboard.today" className="grid gap-5">
              <div className={cn("grid gap-5", attention ? "lg:grid-cols-2" : "items-start")}>
                <NeedsYouCard items={needsYou} unread={unread} seenAt={feed.seenAt} now={now} />
                {attention ? <NeedsAttentionCard items={attention} /> : null}
              </div>
              <div className={cn("grid items-start gap-5", cash && "lg:grid-cols-3")}>
                {cash ? (
                  <Suspense fallback={<CashSkeleton className="lg:col-span-2" />}>
                    <CashCardAsync cash={cash} className="lg:col-span-2" />
                  </Suspense>
                ) : null}
                <AtAGlanceCard figures={overview.figures} />
              </div>
              <div className="grid items-start gap-5 lg:grid-cols-2">
                <ComingUpCard days={coming} seesCosts={seesCosts} />
                <RecentActivityCard activity={activity ?? []} now={now} />
              </div>
              {setup}
            </div>
          ),
          projects: <ProjectsSection board={projects} tiles={insights.tiles} completeThisYear={insights.completeThisYear} byStage={insights.byStage} cards={overview.projects} today={insights.today} seesCosts={seesCosts} />,
          money: views.includes("money") ? <MoneySection tiles={insights.tiles} cash={cash ?? Promise.resolve(null)} owed={insights.owed} toPay={insights.toPay} /> : null,
          studio: <StudioSection figures={extra ? { ...overview.figures, ...extra } : null} activity={activity ?? []} now={now} />,
        }}
      />
    </>
  );
}

// The screen's shape shows at once, in the side menu's frame, while its data loads.
export default function Page(props: Parameters<typeof DashboardPage>[0]) {
  return (
    <Suspense fallback={<PageSkeleton body="dashboard" compactHeader />}>
      <DashboardPage {...props} />
    </Suspense>
  );
}
