import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { HelpTip } from "@/components/help-tip";
import { ProjectSkeleton } from "@/components/projects/workspace/project-skeleton";
import { OnOverview, ProjectCrumbs, ProjectTabs, ProjectTitle } from "@/components/projects/workspace/project-chrome";
import { WorkspaceBody } from "@/components/projects/workspace/workspace-body";
import { HelpIconLink } from "@/components/shell/page-header";
import { can } from "@/lib/auth/permissions";
import { getMarginSettings } from "@/lib/finance/margin-guard";
import { formatDate } from "@/lib/format";
import { projectTitles } from "@/lib/metadata";
import { projectNameForTitle } from "@/lib/metadata/records";
import { assessMargin, marginHealthLabels, marginPercent } from "@/lib/pricing/guardrail";
import { formatMoney } from "@/lib/pricing/money";
import { listDesigners } from "@/lib/projects/designers";
import { deliveriesComplete } from "@/lib/projects/installation";
import { loadProject } from "@/lib/projects/load";
import { loadProjectNavigation } from "@/lib/projects/navigation-data";
import { phaseFor, phaseLabel } from "@/lib/projects/steps";
import { loadWorkspaceSummary, projectSchedule } from "@/lib/projects/workspace";
import { scheduleMarginLines } from "@/lib/selection/margin-lines";
import { accentSolid, phaseAccent } from "@/lib/ui/accents";
import { cn } from "@/lib/utils";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

// Every page of a project is titled with the project's name first, such as "Project Name: Selections". The
// project is read once for the request and shared with the page. When there is no project to name, each page
// keeps its plain title.
export async function generateMetadata({ params }: LayoutProps<"/projects/[projectId]">): Promise<Metadata> {
  const name = await projectNameForTitle(params);
  return name ? projectTitles(name) : {};
}

/**
 * Every project page sits inside this: a compact header with the project's key facts, then a bar of tabs that
 * stays in view while scrolling. Each tab is its own page, so a long project never has to be one long screen.
 */
export default function ProjectLayout(props: LayoutProps<"/projects/[projectId]">) {
  // Coming from another screen, the project's shape shows at once while its header and menu load.
  return (
    <Suspense fallback={<ProjectSkeleton />}>
      <ProjectFrame {...props} />
    </Suspense>
  );
}

async function ProjectFrame({ children, menurow, params }: LayoutProps<"/projects/[projectId]">) {
  const { ctx, project, client } = await loadProject(params);
  const showCosts = can({ platformRole: ctx.user.platformRole, role: ctx.role }, "projects.view_costs");
  // The words beside menu pages, such as "12 to choose", are extras: a problem reading one never stops the project showing.
  // Margin health (against the project's target and the studio's guardrails, for people allowed to see costs) is
  // read alongside, not after, so the header waits for one round of reads.
  const [summary, designers, groups, arrived, health] = await Promise.all([
    loadWorkspaceSummary(ctx.studio.id, project.id, project.gstInclusive),
    listDesigners(ctx.studio.id),
    loadProjectNavigation(ctx.studio.id, ctx.user.id, project.id, project.gstInclusive, showCosts),
    project.stage === "ordering" ? deliveriesComplete(ctx.studio.id, project.id) : false,
    showCosts
      ? Promise.all([projectSchedule(ctx.studio.id, project.id), getMarginSettings(ctx.studio.id)])
          .then(([schedule, guardrails]) => assessMargin(scheduleMarginLines(schedule), { targetBps: project.targetMarginBps, warnBelowBps: guardrails.warnBelowBps, blockBelowBps: guardrails.blockBelowBps }))
          .catch(() => null)
      : null,
  ]);
  // The same step the stage bar shows, so Installation reads the same in the header.
  const phase = phaseFor(project.stage, arrived);
  const base = `/projects/${project.id}`;

  // Trade cost and margin are only for people allowed to see costs. Clients never reach project pages at all.
  const facts = [
    { label: "Budget", value: project.budgetCents == null ? "Not set" : formatMoney(project.budgetCents) },
    { label: "Selected", value: formatMoney(summary.selectedCents) },
    // Margin from the selections, labelled so it is never mistaken for the Invoiced Margin on Invoices and Bills.
    ...(showCosts ? [{ label: "Selected Margin", value: formatMoney(summary.marginCents), tip: "margin.selected" as const }] : []),
    { label: "Target Date", value: project.targetDate ? formatDate(project.targetDate) : "Not set" },
  ];


  return (
    // The navigation sits under the phone's top bar, and at the very top once the side menu shows instead. It is one
    // row of areas, plus a row of the current area's pages when the area has more than one.
    <div className="[--tabs-h:6.9rem] [--tabs-top:3.75rem] lg:[--tabs-top:0px]">
      <header data-guide="project.header" className="rise -mt-2 sm:-mt-5">
        <ProjectCrumbs base={base} name={project.name} />
        <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-3">
          <div className="min-w-0 max-w-3xl">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <ProjectTitle base={base} name={project.name} />
              <span className={cn("inline-flex items-center rounded-md px-2.5 py-0.5 text-xs font-medium whitespace-nowrap", accentSolid[phaseAccent[phase] ?? "slate"])}>{phaseLabel(phase)} Stage</span>
              {project.isPractice ? (
                <span title="A made up project for trying things out. It is left out of reports, finance and the dashboard." className="inline-flex items-center rounded-md px-2.5 py-0.5 text-xs font-medium whitespace-nowrap text-foreground ring-1 ring-foreground/25">
                  Practice
                </span>
              ) : null}
            </div>
            <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{[client ? client.name : "No client yet", project.siteAddress].filter(Boolean).join(", ")}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <OnOverview base={base}>
              <HelpIconLink route="/projects/[projectId]" />
            </OnOverview>
          </div>
        </div>
        {/* The same on every page, so the header is always the same height and nothing moves between pages. */}
        <>
        <ul aria-label="Key facts" className="mt-3 grid grid-cols-2 gap-x-6 gap-y-2 text-sm min-[480px]:flex min-[480px]:flex-wrap min-[480px]:items-stretch min-[480px]:gap-x-7">
          <li className="col-span-2 flex flex-col justify-between gap-0.5">
            <span className="text-xs text-muted-foreground">Designer</span>
            {/* The designer in charge is chosen on Team; the header names them and links there. */}
            <Link href={`${base}/team`} data-guide="project.designer" className="flex h-6 items-center font-medium text-foreground underline decoration-foreground/25 underline-offset-4 hover:decoration-foreground min-[480px]:pointer-coarse:h-11">
              {designers.find((d) => d.id === project.assignedTo)?.name ?? "Choose on Team"}
            </Link>
          </li>
          {facts.map((fact) => (
            <li key={fact.label} className="flex flex-col justify-between gap-0.5 min-[480px]:border-l min-[480px]:border-border/70 min-[480px]:pl-7">
              <span className="flex items-center gap-0.5 text-xs text-muted-foreground">
                {fact.label}
                {"tip" in fact && fact.tip ? <HelpTip tip={fact.tip} /> : null}
              </span>
              <span className="flex h-6 items-center font-medium tabular-nums text-foreground min-[480px]:pointer-coarse:h-11">{fact.value}</span>
            </li>
          ))}
          {health && health.health !== "unknown" ? (
            <li className="flex flex-col justify-between gap-0.5 min-[480px]:border-l min-[480px]:border-border/70 min-[480px]:pl-7">
              <span className="text-xs text-muted-foreground">Margin Health</span>
              <span className={cn("flex h-6 items-center font-medium min-[480px]:pointer-coarse:h-11", health.health === "above_target" ? "text-foreground" : "text-destructive")}>
                {marginHealthLabels[health.health]}
                <span className="sr-only">
                  , {marginPercent(health.marginBps)} against a target of {marginPercent(health.targetBps)}
                </span>
              </span>
            </li>
          ) : null}
        </ul>
        </>
      </header>

      {/* The menu's second row on the Overview (next step and Activity) comes from the @menurow slot, drawn on the server. */}
      <ProjectTabs base={base} groups={groups} overviewRow={menurow} />

      <WorkspaceBody base={base}>{children}</WorkspaceBody>
    </div>
  );
}
