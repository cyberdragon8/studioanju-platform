import Link from "next/link";
import { BarList } from "@/components/reports/bar-list";
import { FigureGrid, FigureTile } from "@/components/reports/figure-tile";
import { ReportTableBlock, withoutComparison } from "@/components/reports/report-tables";
import { Panel } from "@/components/ui/panel";
import type { ReportViewProps } from "./types";
import { formatDays } from "@/lib/reports/figures";
import { periodQuery } from "@/lib/reports/periods";
import { projectsReport } from "@/lib/reports/projects";
import { phaseFromParam, phaseLabel, phases } from "@/lib/projects/steps";
import { timedPhases } from "@/lib/reports/figures";
import { phaseAccent } from "@/lib/ui/accents";
import { cn } from "@/lib/utils";

export async function ProjectsView({ params, input, compare }: ReportViewProps) {
  // One of the six steps. Old links that name a stored stage, such as ?stage=concept, land on its step.
  const stage = phaseFromParam(params.stage) ?? undefined;
  const report = await projectsReport(input, { stage });
  const figures = compare ? report.figures : withoutComparison(report.figures);
  const keep = { stage };
  const links = { slug: "projects", input, compare, keep, sort: params.sort, dir: params.dir };
  const stageHref = (value?: string) => `/reports?${periodQuery(input.period, { stage: value, compare: compare ? undefined : "off", tab: "projects" })}`;
  const averages = timedPhases.filter((s) => s.key !== "handover").map((s) => ({ value: s.key, label: s.label, days: report.averages[s.key] ?? null }));

  return (
    <>
      <section aria-label="Headline figures">
        <FigureGrid className="lg:grid-cols-3">
          {figures.map((f) => (
            <FigureTile key={f.label} figure={f} />
          ))}
        </FigureGrid>
      </section>

      <nav aria-label="Filter by stage" className="rise print:hidden">
        <ul className="inline-flex flex-wrap items-center gap-0.5 rounded-lg bg-muted/70 p-0.5 ring-1 ring-inset ring-foreground/[0.06]">
          {[{ value: undefined, label: "All Stages" }, ...phases.map((p) => ({ value: p.key, label: p.label }))].map((s) => {
            const active = stage === s.value;
            return (
              <li key={s.label}>
                <Link
                  href={stageHref(s.value)}
                  aria-current={active ? "page" : undefined}
                  scroll={false}
                  className={cn("inline-flex h-8 items-center rounded-[0.4rem] px-3 text-[13.5px] font-medium whitespace-nowrap transition-colors pointer-coarse:h-10", active ? "bg-card text-foreground shadow-[var(--shadow-soft)] ring-1 ring-foreground/10" : "text-muted-foreground hover:text-foreground")}
                >
                  {s.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <ReportTableBlock table={report.tables[0]} links={links} footnote="On Time: Late means the target date has passed. At Risk means the target date is within 30 days and the project has not reached Ordering, or is within 7 days. Margin So Far compares invoices with supplier bills, so it settles as bills arrive." />

      <section aria-label="Where the time goes" className="rise break-inside-avoid-page">
        <Panel as="div" title="Where the Time Goes" description={`The average days these projects spent at each stage${stage ? `, for projects now at ${phaseLabel(stage)}` : ""}. Worked out from stage changes, so a project only counts at stages it has reached. Installation days count in Ordering.`}>
          {averages.some((a) => a.days != null) ? (
            <BarList
              label="Average days at each stage"
              bars={averages.map((a) => ({ key: a.value, label: a.label, value: a.days ?? 0, display: a.days == null ? "None Yet" : formatDays(a.days), accent: phaseAccent[a.value] ?? "slate" }))}
            />
          ) : (
            <p className="text-muted-foreground">No stage times to show yet.</p>
          )}
        </Panel>
      </section>

      <ReportTableBlock table={report.tables[1]} links={links} />
    </>
  );
}
