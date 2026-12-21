import { FolderKanban, LayoutDashboard, Mail, Sofa, Sparkles, ThumbsUp, TrendingUp, Truck, Users, type LucideIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { TrendChart } from "@/components/finance/trend-chart";
import { SummaryEmailSwitch } from "@/components/reports/summary-email-switch";
import { AiUsageView } from "@/components/reports/views/ai-usage";
import { ClientDecisionsView } from "@/components/reports/views/client-decisions";
import { ProductsView } from "@/components/reports/views/products-and-categories";
import { ProjectsView } from "@/components/reports/views/projects";
import { StudioPerformanceView } from "@/components/reports/views/studio-performance";
import { SuppliersView } from "@/components/reports/views/suppliers-and-spend";
import { TeamWorkloadView } from "@/components/reports/views/team-workload";
import type { ReportViewProps } from "@/components/reports/views/types";
import { PrintAction } from "@/components/section/header-actions";
import { HeadlineFigures, type Headline as BigHeadline } from "@/components/section/headline-figures";
import { PeriodPicker } from "@/components/section/period-picker";
import { SectionTabs } from "@/components/section/section-tabs";
import { SeeAllLink, TopList, type TopListRow } from "@/components/section/top-list";
import { PageHeader } from "@/components/shell/page-header";
import { Panel } from "@/components/ui/panel";
import { can } from "@/lib/auth/permissions";
import type { Change } from "@/lib/finance/format";
import { rangeLabel } from "@/lib/finance/periods";
import { formatDate } from "@/lib/format";
import { builders } from "@/lib/reports/build";
import { reportsFor, type ReportDefinition, type ReportSlug } from "@/lib/reports/catalogue";
import { openReport, type ReportSearch } from "@/lib/reports/context";
import { monthlyEmailOn } from "@/lib/reports/email-preference";
import { deltaWords } from "@/lib/reports/figures";
import { studioPerformance } from "@/lib/reports/performance";
import { periodQuery } from "@/lib/reports/periods";
import { wholeMoney, type ReportTable } from "@/lib/reports/table";
import { reportHref, resolveReportTab, type ReportTab } from "@/lib/reports/tabs";
import type { Headline, ReportInput, ReportResult } from "@/lib/reports/types";
import { cn } from "@/lib/utils";
import { safeError } from "@/lib/log/safe-error";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Reports" };

type Search = ReportSearch & { tab?: string };

const icons: Record<ReportDefinition["icon"], LucideIcon> = { "trending-up": TrendingUp, "folder-kanban": FolderKanban, truck: Truck, sofa: Sofa, "thumbs-up": ThumbsUp, users: Users, sparkles: Sparkles, "user-plus": Users };

const views: Record<Exclude<ReportTab, "overview">, (props: ReportViewProps) => Promise<React.JSX.Element>> = {
  "studio-performance": StudioPerformanceView,
  projects: ProjectsView,
  "suppliers-and-spend": SuppliersView,
  "products-and-categories": ProductsView,
  "client-decisions": ClientDecisionsView,
  "team-workload": TeamWorkloadView,
  "ai-usage": AiUsageView,
};

// The reports whose headline leads the overview, most important first. A person sees the first four they may open.
const leading: ReportSlug[] = ["studio-performance", "projects", "client-decisions", "suppliers-and-spend", "products-and-categories", "team-workload", "ai-usage"];
const TOP = 3;

export default async function ReportsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const params = await searchParams;
  const { ctx, actor, input, compare } = await openReport(null, params);
  const list = reportsFor(actor);
  const tab = resolveReportTab(params.tab);
  // A report this person may not open goes back to the overview, as its own page used to.
  if (tab !== "overview" && !list.some((r) => r.slug === tab)) redirect("/reports");
  const current = list.find((r) => r.slug === tab);
  const View = current ? views[current.slug as Exclude<ReportTab, "overview">] : null;
  const { period, comparison } = input;
  const admin = can(actor, "studio.manage_team");

  // What every tab link keeps: the period and the comparison switch. A sort or a stage filter belongs to one report.
  const keep: Record<string, string | undefined> = { compare: compare ? undefined : "off" };
  const pickerKeep: Record<string, string> = Object.fromEntries(Object.entries({ ...keep, tab: tab === "overview" ? undefined : tab, stage: tab === "projects" ? params.stage : undefined }).filter((e): e is [string, string] => Boolean(e[1])));
  const toggle = `/reports?${periodQuery(period, { ...pickerKeep, compare: compare ? "off" : undefined })}`;
  const compareText = `Changes compare with ${comparison.label}${comparison.partial ? ", the same number of days, since this period is still running" : ""}.`;

  return (
    <div data-report={tab}>
      <PageHeader title="Reports" intro="How the studio is doing, report by report." route="/reports">
        <PrintAction />
      </PageHeader>

      <PeriodPicker
        key={`${period.key}:${period.from}:${period.to}`}
        period={period}
        basePath="/reports"
        keep={pickerKeep}
        summary={compare ? `${rangeLabel(period)}, compared with ${comparison.label}` : rangeLabel(period)}
        tipLabel="What the changes compare with"
        tip={`${compareText} The small lines show the last twelve months. Drafts and voided documents are not counted.`}
        after={
          tab === "overview" ? null : (
            <Link href={toggle} scroll={false} className="inline-flex min-h-11 items-center underline underline-offset-4 hover:text-foreground pointer-fine:min-h-0 print:hidden">
              {compare ? "Hide the Comparison" : "Compare With the Previous Period"}
            </Link>
          )
        }
        className="-mt-6 mb-5 print:hidden"
      />
      <p className="mb-4 hidden text-sm text-muted-foreground tabular-nums lining-nums print:block">
        {current ? `${current.title}. ` : ""}
        {period.label}, {formatDate(period.from)} to {formatDate(period.to)}. {compare ? compareText : ""}
      </p>

      <SectionTabs
        label="Reports"
        current={tab}
        items={[
          { key: "overview", label: "Overview", href: reportHref("overview", period, keep), icon: <LayoutDashboard /> },
          ...list.map((r) => {
            const Icon = icons[r.icon];
            return { key: r.slug, label: r.title, href: reportHref(r.slug as ReportTab, period, keep), icon: <Icon /> };
          }),
        ]}
      />

      <div className="mt-6">
        {current && View ? (
          <section aria-label={current.title} className="flex flex-col gap-6">
            <p className="max-w-2xl text-[15px] leading-relaxed text-muted-foreground">{current.question}</p>
            <View params={params} input={input} compare={compare} />
          </section>
        ) : (
          <Overview list={list} input={input} compare={compare} admin={admin} emailOn={admin ? await monthlyEmailOn(ctx.studio.id, ctx.user.id) : false} />
        )}
      </div>
    </div>
  );
}

// A report's figures for the overview. A report that fails to load leaves a gap rather than stopping the page.
async function load<T>(slug: string, run: () => Promise<T>): Promise<T | null> {
  try {
    return await run();
  } catch (error) {
    console.error(`Report failed on the overview: ${slug}`, safeError(error));
    return null;
  }
}

// A report headline's change, as the quiet line under a big figure.
function changeOf(h: Headline): Change | null {
  if (!h.delta) return null;
  if (h.delta.direction === "same") return { text: h.previous ? `Same as ${h.previous}` : "Same as the period before", direction: "flat" };
  const against = h.previous ? `${h.deltaKind === "count" ? "from" : "on"} ${h.previous}` : "on the period before";
  return { text: `${deltaWords(h.delta, h.deltaKind)} ${against}`, direction: h.delta.direction };
}

const tableOf = (result: ReportResult | null, key: string): ReportTable | undefined => result?.tables.find((t) => t.key === key);
const num = (value: unknown) => (typeof value === "number" ? value : 0);

async function Overview({ list, input, compare, admin, emailOn }: { list: ReportDefinition[]; input: ReportInput; compare: boolean; admin: boolean; emailOn: boolean }) {
  const has = (slug: ReportSlug) => list.some((r) => r.slug === slug);
  const others = list.filter((r) => r.slug !== "studio-performance");
  const [performance, ...results] = await Promise.all([
    has("studio-performance") ? load("studio-performance", () => studioPerformance(input)) : Promise.resolve(null),
    ...others.map((r) => {
      const build = builders[r.slug];
      return build ? load(r.slug, () => build(input)) : Promise.resolve(null);
    }),
  ]);
  const resultOf = (slug: ReportSlug): ReportResult | null => (slug === "studio-performance" ? performance : (results[others.findIndex((r) => r.slug === slug)] ?? null));

  const headlines: BigHeadline[] = leading
    .filter(has)
    .slice(0, 4)
    .map((slug) => {
      const report = list.find((r) => r.slug === slug)!;
      const h = resultOf(slug)?.headline;
      return {
        key: slug,
        label: h?.label ?? report.title,
        value: h?.value ?? "Not Available",
        sub: (
          <Link href={reportHref(slug as ReportTab, input.period)} scroll={false} className="underline-offset-4 hover:text-foreground hover:underline">
            {report.title}
          </Link>
        ),
        change: compare && h ? changeOf(h) : null,
      };
    });

  // Projects that are late or close to their target date, late first.
  const projects = tableOf(resultOf("projects"), "projects");
  const watch = (projects?.rows ?? [])
    .filter((r) => r.cells.status === "Late" || r.cells.status === "At Risk")
    .sort((a, b) => (a.cells.status === b.cells.status ? num(b.cells.daysInStage) - num(a.cells.daysInStage) : a.cells.status === "Late" ? -1 : 1));
  // Projects with the most items waiting on the client today.
  const waiting = [...(tableOf(resultOf("client-decisions"), "by-project")?.rows ?? [])].filter((r) => num(r.cells.waiting) > 0).sort((a, b) => num(b.cells.waiting) - num(a.cells.waiting));
  // The suppliers the studio spent most with, at trade cost.
  const suppliers = [...(tableOf(resultOf("suppliers-and-spend"), "suppliers")?.rows ?? [])].filter((r) => num(r.cells.cost) > 0).sort((a, b) => num(b.cells.cost) - num(a.cells.cost));

  const lists: { slug: ReportSlug; title: string; label: string; empty: string; total: number; rows: TopListRow[] }[] = [
    {
      slug: "projects" as const,
      title: "Projects to Watch",
      label: "Projects late or at risk",
      empty: "No projects are late or at risk.",
      total: watch.length,
      rows: watch.slice(0, TOP).map((r) => ({ id: r.id, href: r.href, name: String(r.cells.project ?? "Project"), sub: `${r.cells.status}, ${r.cells.stage ?? "No Stage"}`, warn: r.cells.status === "Late", amount: typeof r.cells.targetDate === "string" ? formatDate(r.cells.targetDate) : undefined })),
    },
    {
      slug: "client-decisions" as const,
      title: "Waiting on Clients",
      label: "Projects with items waiting on the client",
      empty: "Nothing is waiting on a client.",
      total: waiting.length,
      rows: waiting.slice(0, TOP).map((r) => ({ id: r.id, href: r.href, name: String(r.cells.project ?? "Project"), sub: r.sub, amount: `${num(r.cells.waiting)} waiting` })),
    },
    {
      slug: "suppliers-and-spend" as const,
      title: "Top Suppliers",
      label: "Suppliers with the most spend",
      empty: "No products were chosen in this period.",
      total: suppliers.length,
      rows: suppliers.slice(0, TOP).map((r) => ({ id: r.id, href: r.href, name: String(r.cells.supplier ?? "Supplier"), sub: `${num(r.cells.items)} ${num(r.cells.items) === 1 ? "item" : "items"} chosen`, amount: wholeMoney(num(r.cells.cost)) })),
    },
  ].filter((l) => has(l.slug));

  return (
    <>
      {headlines.length ? (
        <section className="rise" aria-label="Report headlines">
          <HeadlineFigures items={headlines} className={cn(headlines.length < 4 && "lg:grid-cols-3")} />
        </section>
      ) : null}

      <div className={cn("mt-6 grid items-start gap-6", performance && lists.length ? "xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]" : "")}>
        {performance ? (
          <section className="rise min-w-0" aria-label="Revenue and profit by month">
            <Panel
              as="div"
              title={performance.chart.whole ? "Revenue and Profit by Month" : "The Last Six Months"}
              description={performance.gst ? "Revenue, cost of sales and gross profit each month, before GST." : "Revenue, cost of sales and gross profit each month."}
              action={<SeeAllLink href={reportHref("studio-performance", input.period)} label="See Studio Performance" />}
            >
              <TrendChart months={performance.chart.months} compact />
            </Panel>
          </section>
        ) : null}
        {lists.length ? (
          <div className="grid min-w-0 gap-6">
            {lists.map((l) => (
              <TopList key={l.slug} title={l.title} label={l.label} empty={l.empty} rows={l.rows} more={<SeeAllLink href={reportHref(l.slug as ReportTab, input.period)} total={l.total} top={TOP} />} />
            ))}
          </div>
        ) : null}
      </div>

      {admin ? (
        <section aria-label="Monthly summary email" className="rise mt-10 print:hidden">
          <div className="flex items-center gap-4 rounded-2xl border border-border bg-card px-5 py-4 sm:px-6">
            <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-lg bg-foreground/[0.06] text-muted-foreground">
              <Mail className="size-[18px]" strokeWidth={1.7} />
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="font-medium">Monthly Summary Email</h2>
              <p className="text-sm text-muted-foreground">Last month&apos;s headline figures by email on the first of each month. This switch is for you only.</p>
            </div>
            <SummaryEmailSwitch initialOn={emailOn} />
          </div>
        </section>
      ) : null}
    </>
  );
}
