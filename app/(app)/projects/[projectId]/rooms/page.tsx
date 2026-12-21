import { TriangleAlert } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { RoomsManager } from "@/components/projects/rooms-manager";
import { textAction } from "@/components/projects/workspace/ui";
import { SectionHeader } from "@/components/shell/page-header";
import { Panel } from "@/components/ui/panel";
import { listingsReady } from "@/lib/listings/ready";
import { summariseBudget } from "@/lib/pricing/budget";
import { moneyInputValue } from "@/lib/pricing/money";
import { loadProject } from "@/lib/projects/load";
import { listRooms } from "@/lib/projects/queries";
import { summariseRoomProgress } from "@/lib/projects/room-journey";
import { roomSteps } from "@/lib/projects/rooms-table";
import { loadRoomPanels } from "@/lib/projects/room-panel-data";
import { loadRoomJourneys } from "@/lib/projects/room-journey-data";
import { projectSchedule } from "@/lib/projects/workspace";
import { againstBudget } from "@/lib/selection/figures";
import { cn } from "@/lib/utils";
import { mmToMetres } from "@/lib/validation/projects";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Rooms" };

export default async function RoomsPage({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: Promise<{ room?: string }> }) {
  const { ctx, project } = await loadProject(params);
  const [rooms, schedule, journeys, listings, query] = await Promise.all([listRooms(ctx.studio.id, project.id), projectSchedule(ctx.studio.id, project.id), loadRoomJourneys(ctx.studio.id, project.id), listingsReady(), searchParams]);
  // ?room=<id> opens that room's details, for links from elsewhere (such as a room card on the overview).
  const openRoom = rooms.find((r) => r.id === query.room)?.id ?? null;
  const budget = summariseBudget({ budgetCents: project.budgetCents, gstInclusive: project.gstInclusive, targetMarginBps: project.targetMarginBps, roomBudgets: rooms.map((r) => r.budgetCents) });

  // Selected spend per room, on the same GST basis as the room budgets.
  const spendByRoom = new Map(schedule.rooms.map((r) => [r.id, againstBudget(r.totals.sellCents, project.gstInclusive)]));
  const progress = summariseRoomProgress([...journeys.values()]);
  const panels = await loadRoomPanels(ctx.studio.id, project.id, schedule.rooms);
  const base = `/projects/${project.id}`;

  return (
    <>
      <SectionHeader
        title="Rooms"
        intro="Each room, its size, its budget and where it is up to. Click a value to change it, or click a row to see more."
        route="/projects/[projectId]/rooms"
      />

      <Panel id="rooms" data-guide="rooms.list" className="rise mb-6" flush bodyClassName="border-t-0">
        <RoomsManager
          key={openRoom ?? ""}
          initialOpen={openRoom}
          projectId={project.id}
          plansHref={`/projects/${project.id}/plans`}
          listingHref={listings ? `/projects/${project.id}/photos` : null}
          rooms={rooms.map((r) => {
            return {
              id: r.id,
              name: r.name,
              type: r.type,
              notes: r.notes,
              values: { name: r.name, type: r.type ?? "", length: mmToMetres(r.lengthMm), width: mmToMetres(r.widthMm), height: mmToMetres(r.heightMm), budget: moneyInputValue(r.budgetCents), notes: r.notes ?? "" },
              budgetCents: r.budgetCents,
              selectedCents: spendByRoom.get(r.id) ?? 0,
              progress: roomSteps({ sized: Boolean(r.lengthMm && r.widthMm), steps: journeys.get(r.id)?.steps ?? [] }),
              panel: panels.get(r.id) ?? { products: [], chosen: 0, items: 0, renders: [], inspiration: [] },
              links: {
                room: `${base}/rooms/${r.id}/schemes`,
                schemes: `${base}/rooms/${r.id}/schemes`,
                products: `/catalogue?project=${project.id}&room=${r.id}`,
                selections: `${base}/schedule#room-${r.id}`,
                renders: `${base}/renders?room=${r.id}`,
                inspiration: `${base}/inspiration?room=${r.id}`,
              },
            };
          })}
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
          {/* The spend figures live on Budget; this page is where each room's budget is typed. */}
          <p className="text-sm text-muted-foreground">
            How much is allocated and left to allocate is on{" "}
            <Link href={`/projects/${project.id}/budget`} className={cn(textAction, "text-foreground")}>
              Budget
            </Link>
            .
          </p>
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
