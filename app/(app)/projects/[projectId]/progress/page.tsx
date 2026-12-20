import { ArrowRight, Check, LayoutTemplate } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { budgetUse } from "@/components/projects/budget-bar";
import { RoomJourneyStrip } from "@/components/projects/room-journey";
import { secondAction, textAction } from "@/components/projects/workspace/ui";
import { SectionHeader } from "@/components/shell/page-header";
import { EmptyState, Panel, Stat, StatGrid } from "@/components/ui/panel";
import { formatMoney } from "@/lib/pricing/money";
import { loadProject } from "@/lib/projects/load";
import { listRooms } from "@/lib/projects/queries";
import { asRoomProgressFilter, matchesRoomProgress, roomProgressFilters, summariseRoomProgress } from "@/lib/projects/room-journey";
import { loadRoomJourneys } from "@/lib/projects/room-journey-data";
import { projectSchedule } from "@/lib/projects/workspace";
import { againstBudget } from "@/lib/selection/figures";
import { cn } from "@/lib/utils";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Room Progress" };

const chip =
  "inline-flex h-9 items-center gap-2 rounded-md px-3.5 text-sm font-medium ring-1 ring-inset ring-foreground/15 transition-colors hover:ring-foreground/35 aria-[current=page]:bg-foreground aria-[current=page]:text-background aria-[current=page]:ring-foreground pointer-coarse:h-11";

/** Where each room is up to on its four steps, with filters for what is still to do and each room's spend. */
export default async function ProgressPage({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: Promise<{ show?: string }> }) {
  const { ctx, project } = await loadProject(params);
  const [rooms, schedule, journeys, query] = await Promise.all([listRooms(ctx.studio.id, project.id), projectSchedule(ctx.studio.id, project.id), loadRoomJourneys(ctx.studio.id, project.id), searchParams]);
  const filter = asRoomProgressFilter(query.show);
  const base = `/projects/${project.id}/progress`;

  // Rooms in the order of the Rooms page, each with its steps and its selected spend on the same GST basis as its budget.
  const spendByRoom = new Map(schedule.rooms.map((r) => [r.id, againstBudget(r.totals.sellCents, project.gstInclusive)]));
  const rows = rooms.flatMap((r) => {
    const journey = journeys.get(r.id);
    return journey ? [{ room: r, journey, spend: spendByRoom.get(r.id) ?? 0 }] : [];
  });
  const summary = summariseRoomProgress(rows.map((r) => r.journey));
  const shown = rows.filter((r) => matchesRoomProgress(r.journey, filter));
  const of = (n: number) => `${n} of ${summary.total}`;

  return (
    <>
      <SectionHeader title="Room Progress" intro="Where each room is up to, from inspiration to a render. Choose a step to open it." route="/projects/[projectId]/progress">
        <Link href={`/projects/${project.id}/rooms`} className={secondAction}>
          Edit Rooms
        </Link>
      </SectionHeader>

      {rows.length ? (
        <>
          <section aria-label="Room progress figures" data-guide="progress.figures" className="rise mb-6">
            <StatGrid className="lg:grid-cols-4">
              <Stat label="Rooms With Inspiration" value={of(summary.inspiration)} tone={summary.inspiration === summary.total ? "good" : undefined} />
              <Stat label="Rooms With Schemes" value={of(summary.schemes)} tone={summary.schemes === summary.total ? "good" : undefined} />
              <Stat label="Rooms With Products Chosen" value={of(summary.chosen)} tone={summary.chosen === summary.total ? "good" : undefined} />
              <Stat label="Rooms Rendered" value={of(summary.rendered)} tone={summary.rendered === summary.total ? "good" : undefined} />
            </StatGrid>
          </section>

          <nav aria-label="Show rooms" data-guide="progress.filters" className="rise mb-4 flex flex-wrap gap-2">
            {roomProgressFilters.map((f) => {
              const count = rows.filter((r) => matchesRoomProgress(r.journey, f.key)).length;
              return (
                <Link key={f.key || "all"} href={f.key ? `${base}?show=${f.key}` : base} aria-current={filter === f.key ? "page" : undefined} scroll={false} className={chip}>
                  {f.label}
                  <span className="text-[12.5px] font-normal opacity-70">{count}</span>
                </Link>
              );
            })}
          </nav>

          <Panel className="rise" flush bodyClassName="border-t-0" data-guide="progress.rooms">
            {shown.length ? (
              <ul aria-label="Room progress" className="divide-y divide-border/70">
                {shown.map(({ room, journey, spend }) => {
                  const use = room.budgetCents != null || spend ? budgetUse(spend, room.budgetCents) : null;
                  return (
                    <li key={room.id} className="grid gap-x-6 gap-y-3 px-6 py-4 sm:px-8 lg:grid-cols-[minmax(0,1fr)_11rem_9rem] lg:items-center">
                      <RoomJourneyStrip journey={journey} />
                      <div className="grid gap-1.5" title={use?.text}>
                        {use ? (
                          <>
                            <p className={cn("text-[13px]", use.over ? "font-medium text-destructive" : "text-muted-foreground")}>
                              {formatMoney(spend)}
                              {room.budgetCents != null ? ` of ${formatMoney(room.budgetCents)}` : " selected"}
                              <span className="sr-only">{`. ${use.text}`}</span>
                            </p>
                            {use.share != null ? (
                              <span aria-hidden className="block h-1 w-full overflow-hidden rounded-full bg-muted">
                                <span className={cn("block h-full rounded-full", use.over ? "bg-destructive" : "bg-foreground/70")} style={{ width: `${use.share}%` }} />
                              </span>
                            ) : null}
                          </>
                        ) : (
                          <p className="text-[13px] text-muted-foreground">No budget</p>
                        )}
                      </div>
                      <div className="lg:justify-self-end">
                        {journey.next ? (
                          <Link href={journey.next.href} data-guide="progress.do-next" className={cn(secondAction, "gap-1.5")}>
                            Do Next
                            <ArrowRight aria-hidden className="size-3.5" strokeWidth={1.8} />
                            <span className="sr-only">{`: ${journey.next.action}`}</span>
                          </Link>
                        ) : (
                          <span className="inline-flex h-9 items-center gap-1.5 text-sm font-medium text-sage">
                            <Check aria-hidden className="size-4" strokeWidth={2.4} />
                            All Done
                          </span>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="px-6 py-6 text-sm text-muted-foreground sm:px-8">
                No rooms here.{" "}
                <Link href={base} scroll={false} className={textAction}>
                  Show All Rooms
                </Link>
              </p>
            )}
          </Panel>
        </>
      ) : (
        <EmptyState
          className="rise"
          icon={LayoutTemplate}
          title="No Rooms Yet"
          action={
            <Link href={`/projects/${project.id}/rooms`} className={secondAction}>
              Add Rooms
            </Link>
          }
        >
          Add the project&apos;s rooms first. Each room then has four steps: Inspiration, Schemes, Choose and Render.
        </EmptyState>
      )}
    </>
  );
}
