import { Plus, Pencil } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { HelpTip } from "@/components/help-tip";
import { BudgetBar, budgetUse } from "@/components/projects/budget-bar";
import { SectionHeader } from "@/components/shell/page-header";
import { secondAction, smallAction } from "@/components/projects/workspace/ui";
import { EmptyState, Panel, PanelList, PanelRow, Stat, StatGrid } from "@/components/ui/panel";
import { can } from "@/lib/auth/permissions";
import { summariseBudget } from "@/lib/pricing/budget";
import { formatMoney, formatPercent } from "@/lib/pricing/money";
import { loadProject } from "@/lib/projects/load";
import { loadWorkspaceSummary, projectSchedule } from "@/lib/projects/workspace";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Budget" };

/** The client's budget, how it splits across rooms, and how much of it the selections use. */
export default async function BudgetPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { ctx, project } = await loadProject(params);
  const showCosts = can({ platformRole: ctx.user.platformRole, role: ctx.role }, "projects.view_costs");
  const [schedule, summary] = await Promise.all([projectSchedule(ctx.studio.id, project.id), loadWorkspaceSummary(ctx.studio.id, project.id, project.gstInclusive)]);
  const rooms = schedule.rooms;
  const budget = summariseBudget({ budgetCents: project.budgetCents, gstInclusive: project.gstInclusive, targetMarginBps: project.targetMarginBps, roomBudgets: rooms.map((r) => r.budgetCents) });
  const base = `/projects/${project.id}`;
  const spent = (room: (typeof rooms)[number]) => (project.gstInclusive ? room.totals.sellCents : room.totals.sellExGstCents);

  return (
    <>
      <SectionHeader title="Budget" intro="What the client has to spend, how it splits across the rooms, and how much the selections use so far." route="/projects/[projectId]/budget">
        <Link href={`${base}/edit`} className={secondAction}>
          Change the Budget
        </Link>
      </SectionHeader>

      {budget.hasBudget ? (
        <section aria-label="Budget figures" className="rise">
          <StatGrid className={showCosts ? "lg:grid-cols-3" : "lg:grid-cols-4"}>
            <Stat label="Client Budget Including GST" value={formatMoney(budget.incGst)} help={<HelpTip tip="project.budget" />} />
            <Stat label="Before GST" value={formatMoney(budget.exGst)} />
            <Stat label="Allocated to Rooms" value={formatMoney(budget.allocated)} help={<HelpTip tip="room.budget" />} />
            <Stat label={budget.overAllocated ? "Over Allocated By" : "Left to Allocate"} value={formatMoney(Math.abs(budget.unallocated))} tone={budget.overAllocated ? "warn" : undefined} />
            {showCosts ? (
              <>
                <Stat label={`Target Margin (${formatPercent(project.targetMarginBps)})`} value={formatMoney(budget.targetMargin)} help={<HelpTip tip="project.margin" />} />
                <Stat label="Most to Spend With Suppliers" value={formatMoney(budget.maxTradeSpend)} help={<HelpTip tip="project.tradeSpend" />} />
              </>
            ) : null}
          </StatGrid>
          {budget.overAllocated ? (
            <p role="alert" className="mt-3 text-sm font-medium text-destructive">
              Room budgets add up to more than the project budget. Reduce a room or raise the budget.
            </p>
          ) : null}
          <div className="mt-5 max-w-3xl">
            <BudgetBar use={budgetUse(summary.selectedCents, project.budgetCents, "project")} />
          </div>
        </section>
      ) : (
        <EmptyState title="No Budget Yet" action={<Link href={`${base}/edit`} className={smallAction}><Plus aria-hidden />Add the Client Budget</Link>}>
          Add the budget to see GST, margin and how it splits across rooms.
        </EmptyState>
      )}

      <Panel
        className="rise mt-6"
        title="By Room"
        description={rooms.length ? "Each room's budget and what its selections add up to." : undefined}
        action={
          <Link href={`${base}/rooms`} className={smallAction}>
            <Pencil aria-hidden />
            Change Room Budgets
          </Link>
        }
        flush={rooms.length > 0}
      >
        {rooms.length ? (
          <PanelList label="Room budgets">
            {rooms.map((room) => (
              <PanelRow key={room.id} id={`room-${room.id}`} className="grid scroll-mt-[calc(var(--tabs-top,0px)+var(--tabs-h,0px)+1rem)] gap-2 transition-colors target:bg-muted/60 sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)] sm:items-center">
                <span className="font-medium">{room.name}</span>
                <BudgetBar use={budgetUse(spent(room), room.budgetCents)} />
              </PanelRow>
            ))}
          </PanelList>
        ) : (
          <p className="text-muted-foreground">No rooms yet. Add the rooms to split the budget across them.</p>
        )}
      </Panel>
    </>
  );
}
