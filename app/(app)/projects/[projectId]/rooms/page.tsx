import { TriangleAlert } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { HelpTip } from "@/components/help-tip";
import { budgetUse } from "@/components/projects/budget-bar";
import { RoomsManager } from "@/components/projects/rooms-manager";
import { textAction } from "@/components/projects/workspace/ui";
import { SectionHeader } from "@/components/shell/page-header";
import { Panel, Stat, StatGrid } from "@/components/ui/panel";
import { formatDimensions } from "@/lib/format";
import { summariseBudget } from "@/lib/pricing/budget";
import { formatMoney, moneyInputValue } from "@/lib/pricing/money";
import { loadProject } from "@/lib/projects/load";
import { listRooms } from "@/lib/projects/queries";
import { summariseRoomProgress } from "@/lib/projects/room-journey";
import { loadRoomJourneys } from "@/lib/projects/room-journey-data";
import { projectSchedule } from "@/lib/projects/workspace";
import { againstBudget } from "@/lib/selection/figures";
import { cn } from "@/lib/utils";
import { mmToMetres } from "@/lib/validation/projects";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Rooms" };

export default async function RoomsPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { ctx, project } = await loadProject(params);
  const [rooms, schedule, journeys] = await Promise.all([listRooms(ctx.studio.id, project.id), projectSchedule(ctx.studio.id, project.id), loadRoomJourneys(ctx.studio.id, project.id)]);
  const budget = summariseBudget({ budgetCents: project.budgetCents, gstInclusive: project.gstInclusive, targetMarginBps: project.targetMarginBps, roomBudgets: rooms.map((r) => r.budgetCents) });

  // Selected spend per room, on the same GST basis as the room budgets.
  const spendByRoom = new Map(schedule.rooms.map((r) => [r.id, againstBudget(r.totals.sellCents, project.gstInclusive)]));
  const progress = summariseRoomProgress([...journeys.values()]);

  return (
    <>
      <SectionHeader
        title="Rooms"
        intro="Each room, its size and its budget. Click a value to change it."
        route="/projects/[projectId]/rooms"
      />

      <Panel id="rooms" data-guide="rooms.list" className="rise mb-6" flush bodyClassName="border-t-0">
        <RoomsManager
            projectId={project.id}
            rooms={rooms.map((r) => ({
              id: r.id,
              name: r.name,
              type: r.type,
              dimensions: formatDimensions(r.lengthMm, r.widthMm, r.heightMm),
              budget: r.budgetCents == null ? "No budget" : formatMoney(r.budgetCents),
              notes: r.notes,
              values: { name: r.name, type: r.type ?? "", length: mmToMetres(r.lengthMm), width: mmToMetres(r.widthMm), height: mmToMetres(r.heightMm), budget: moneyInputValue(r.budgetCents), notes: r.notes ?? "" },
              spend: r.budgetCents != null || spendByRoom.get(r.id) ? budgetUse(spendByRoom.get(r.id) ?? 0, r.budgetCents) : null,
              budgetCents: r.budgetCents,
              selectedCents: spendByRoom.get(r.id) ?? 0,
            }))}
          />
      </Panel>
      {rooms.length ? (
        <p className="rise -mt-3 mb-6 text-sm text-muted-foreground">
          {progress.rendered} of {progress.total === 1 ? "1 room" : `${progress.total} rooms`} rendered.{" "}
          <Link href={`/projects/${project.id}/progress`} data-guide="rooms.progress-link" className={cn(textAction, "text-foreground")}>
            See Room Progress
          </Link>
        </p>
      ) : null}
      {budget.hasBudget ? (
        <section aria-label="Room budgets" className="rise mb-6">
          <StatGrid className="lg:grid-cols-3">
            <Stat label={project.gstInclusive ? "Project Budget Including GST" : "Project Budget Before GST"} value={formatMoney(project.budgetCents ?? 0)} help={<HelpTip tip="project.budget" />} />
            <Stat label="Allocated to Rooms" value={formatMoney(budget.allocated)} help={<HelpTip tip="room.budget" />} />
            <Stat label={budget.overAllocated ? "Over Allocated By" : "Left to Allocate"} value={formatMoney(Math.abs(budget.unallocated))} tone={budget.overAllocated ? "warn" : undefined} />
          </StatGrid>
          {budget.overAllocated ? (
            <div role="alert" data-guide="rooms.over-budget" className="mt-3 flex items-start gap-2.5 rounded-lg bg-destructive/[0.06] px-3.5 py-2.5 text-sm ring-1 ring-inset ring-destructive/25">
              <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-destructive" strokeWidth={1.9} />
              <p>
                <span className="font-medium text-destructive">Room budgets add up to more than the project budget.</span> Reduce a room or raise the budget.
              </p>
            </div>
          ) : null}
        </section>
      ) : null}
    </>
  );
}
