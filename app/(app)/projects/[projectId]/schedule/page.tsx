import type { Metadata } from "next";
import { BellRing } from "lucide-react";
import Link from "next/link";
import { DownloadSchedule } from "@/components/selection/download-schedule";
import { OptimisePanel } from "@/components/selection/optimise-panel";
import { RebalancePanel } from "@/components/selection/rebalance-panel";
import { ScheduleWorkspace } from "@/components/selection/schedule-workspace";
import { SectionHeader } from "@/components/shell/page-header";
import { Panel, stackBody, stackCaption, stackCell, stackHead, stackRow, stackTable } from "@/components/ui/panel";
import { can } from "@/lib/auth/permissions";
import { formatMoney, formatPercent } from "@/lib/pricing/money";
import { getPlanningSettings, installDays } from "@/lib/planning/server";
import { loadProject } from "@/lib/projects/load";
import { projectSchedule } from "@/lib/projects/workspace";
import { buildScheduleView } from "@/lib/selection/build-view";
import { allFields } from "@/lib/selection/custom-fields";
import { marginBps, sellPolicyText } from "@/lib/selection/figures";
import { todayInBrisbane } from "@/lib/selection/lead-time";
import { overBudget } from "@/lib/selection/rebalance";
import { listSavedViews, listStudioFields } from "@/lib/selection/server";
import { countOpenPriceChanges } from "@/lib/sourcing/alerts-server";
import { fitWarning } from "@/lib/sourcing/fit-notes";
import { loadFitChecker } from "@/lib/sourcing/queries";
import { cn } from "@/lib/utils";
import { latestDecisions, orderedSlots } from "@/lib/variations/queries";
import { poaNote } from "@/lib/pricing/poa";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Selections" };

export default async function SchedulePage({ params }: { params: Promise<{ projectId: string }> }) {
  const { ctx, project } = await loadProject(params);
  // The client's latest decision on each item, so a change to something they approved can prompt a variation.
  // The openings each room is reached through, so anything that will not get in is flagged.
  const [schedule, decisions, fit, ordered, studioFields, views, install, planning, priceChanges] = await Promise.all([
    projectSchedule(ctx.studio.id, project.id),
    latestDecisions(ctx.studio.id, project.id),
    loadFitChecker(ctx.studio.id, project.id),
    orderedSlots(ctx.studio.id, project.id),
    listStudioFields(ctx.studio.id),
    listSavedViews(ctx.studio.id, project.id, ctx.user.id),
    // The Order By column counts back from the installation day by each supplier's lead time.
    installDays(ctx.studio.id, [project.id]),
    getPlanningSettings(ctx.studio.id),
    // Chosen products whose price a supplier update changed, not yet checked. Shown on the status line.
    countOpenPriceChanges(ctx.studio.id, project.id).catch(() => 0),
  ]);
  const canSeeCosts = can({ platformRole: ctx.user.platformRole, role: ctx.role }, "projects.view_costs");
  const basis = project.gstInclusive ? "including GST" : "before GST";
  const itemCount = schedule.rooms.reduce((n, r) => n + r.slots.length, 0);
  const chosenCount = schedule.rooms.reduce((n, r) => n + r.slots.filter((s) => s.options.some((o) => o.selected)).length, 0);
  const over = overBudget(schedule, project);
  const view = buildScheduleView({ project, rooms: schedule.rooms, canSeeCosts, today: todayInBrisbane(), decisions, ordered, fitFor: (roomId, option) => fitWarning(fit, roomId, option), planning: { installDate: install.get(project.id)?.date ?? null, defaultLeadDays: planning.defaultLeadTimeDays, today: todayInBrisbane() } });
  const tools = schedule.rooms.length > 0 && ((canSeeCosts && itemCount > 0) || chosenCount > 0);

  return (
    <>
      <SectionHeader title="Selections" intro="Every room, what it needs and what is chosen, against budget." route="/projects/[projectId]/schedule">
        {chosenCount > 0 ? <DownloadSchedule projectId={project.id} canSeeCosts={canSeeCosts} /> : null}
      </SectionHeader>
      {priceChanges ? (
        <p role="status" data-guide="schedule.price-changes" className="-mt-4 mb-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          <BellRing aria-hidden className="size-4 text-clay" strokeWidth={1.8} />
          <span className="font-medium text-clay">{priceChanges === 1 ? "1 price change" : `${priceChanges} price changes`}</span>
          <span className="text-muted-foreground">on chosen products since the last supplier update.</span>
          <Link href={`/projects/${project.id}/alerts`} className="text-foreground underline underline-offset-4">
            Check Them
          </Link>
        </p>
      ) : null}
      {canSeeCosts ? (
        <p className="-mt-4 mb-4 text-sm text-muted-foreground">
          Client prices on this project are {sellPolicyText(schedule.policy)}, unless an item has its own client price.{" "}
          <Link href={`/projects/${project.id}/edit`} className="text-foreground underline underline-offset-4">
            Change
          </Link>
          {tools ? (
            <>
              . Best margin, rebalancing and margin by supplier are under{" "}
              <a href="#budget-tools" className="text-foreground underline underline-offset-4">
                Budget Tools
              </a>
              .
            </>
          ) : null}
        </p>
      ) : null}

      <ScheduleWorkspace view={view} canSeeCosts={canSeeCosts} fields={allFields(studioFields)} studioFields={studioFields} views={views}>

      {tools ? (
        <section id="budget-tools" aria-label="Budget tools" className="mt-14 grid scroll-mt-[calc(var(--tabs-top,0px)+var(--tabs-h,0px)+8rem)] gap-6">
          {canSeeCosts && itemCount > 0 ? <OptimisePanel projectId={project.id} /> : null}
          {chosenCount > 0 ? <RebalancePanel projectId={project.id} canSeeCosts={canSeeCosts} rooms={over.rooms.map((r) => ({ id: r.id, name: r.name, overCents: r.overCents, hasItems: r.hasItems }))} projectOverCents={over.projectCents} suggestedCents={over.suggestedCents} basis={basis} /> : null}
          {canSeeCosts && schedule.bySupplier.length ? (
            <Panel title="Margin by Supplier" flush>
              <div className="overflow-x-auto rounded-b-2xl" data-scroll-x>
                <table className={cn("min-w-[40rem] text-[15px]", stackTable)}>
                  <thead className={stackHead}>
                    <tr>
                      <th scope="col">Supplier</th>
                      <th scope="col" className="text-right!">Items</th>
                      <th scope="col" className="text-right!">Client Pays</th>
                      <th scope="col" className="text-right!">You Pay</th>
                      <th scope="col" className="text-right!">Margin Before GST</th>
                      <th scope="col" className="text-right!">Rate</th>
                    </tr>
                  </thead>
                  <tbody className={stackBody}>
                    {schedule.bySupplier.map((s) => (
                      <tr key={s.name} className={cn(stackRow, "max-sm:grid-cols-3")}>
                        <td className={cn(stackCell, "font-medium max-sm:col-span-3")}>
                          {s.name}
                          {s.totals.unpriced ? <span className="block text-xs font-normal text-muted-foreground">{poaNote(s.totals.unpriced)}</span> : null}
                        </td>
                        <td data-label="Items" className={cn(stackCaption, "text-right max-sm:text-left")}>{s.totals.items}</td>
                        <td data-label="Client Pays" className={cn(stackCaption, "text-right max-sm:text-left")}>{formatMoney(s.totals.sellCents)}</td>
                        <td data-label="You Pay" className={cn(stackCaption, "text-right max-sm:text-left")}>{formatMoney(s.totals.costCents)}</td>
                        <td data-label="Margin Before GST" className={cn(stackCaption, "text-right max-sm:text-left")}>{formatMoney(s.totals.marginExGstCents)}</td>
                        <td data-label="Rate" className={cn(stackCaption, "text-right max-sm:text-left")}>{marginBps(s.totals) == null ? "" : formatPercent(marginBps(s.totals)!)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Panel>
          ) : null}
        </section>
      ) : null}
      </ScheduleWorkspace>
    </>
  );
}
