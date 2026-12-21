import { ArrowRight, Box, Camera, CalendarRange, FileText, LayoutTemplate, Link2, ListChecks, MonitorSmartphone, Presentation, Ruler, Users } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Fragment } from "react";
import { ThePropertyCard } from "@/components/listings/the-property";
import { PlanningStatus } from "@/components/planning/planning-status";
import { AttentionCard } from "@/components/projects/attention-card";
import { NextStepPanel, OverviewBlock, RailCard, RailFacts, RoomsGlance, StageBar, WaitingPanel, type OverviewSection, type RoomGlance } from "@/components/projects/overview";
import { SetupStrip } from "@/components/projects/setup-strip";
import { ClampedText } from "@/components/projects/workspace/clamped-text";
import { HashRedirect } from "@/components/projects/workspace/hash-redirect";
import { smallAction } from "@/components/projects/workspace/ui";
import { OpenTasksPanel, WeeklySummaryCard } from "@/components/weekly/weekly-summary-card";
import { can } from "@/lib/auth/permissions";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { nameForTitle, SITE_NAME } from "@/lib/metadata";
import { projectNameForTitle } from "@/lib/metadata/records";
import { loadProjectAttention } from "@/lib/projects/attention-data";
import { listDesigners } from "@/lib/projects/designers";
import { loadProject } from "@/lib/projects/load";
import { daysBetween, overviewNextStep, phaseFor, waitingOnYou } from "@/lib/projects/overview";
import { loadOverviewOnce } from "@/lib/projects/overview-data";
import { summariseRoomProgress } from "@/lib/projects/room-journey";
import { loadRoomJourneys } from "@/lib/projects/room-journey-data";
import { loadWorkspaceSummary } from "@/lib/projects/workspace";
import { checklistFacts } from "@/lib/setup/queries";
import { againstBudget } from "@/lib/selection/figures";
import { checklistState } from "@/lib/setup/wizard";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

// How many room cards the overview shows. Every room is on Room Progress.
const ROOM_CARDS = 6;

// The overview is titled with the project's name alone, to match its heading.
export async function generateMetadata({ params }: { params: Promise<{ projectId: string }> }): Promise<Metadata> {
  const name = await projectNameForTitle(params);
  return { title: name ? { absolute: `${nameForTitle(name, "Project")} | ${SITE_NAME}` } : "Project" };
}


function daysNote(today: string, day: string | null) {
  if (!day) return undefined;
  const days = daysBetween(today, day);
  if (days === 0) return "Today";
  if (days > 0) return days === 1 ? "1 day left" : `${days} days left`;
  return days === -1 ? "1 day ago" : `${-days} days ago`;
}

/**
 * A project's front page, read top to bottom: where it is up to and its key numbers, the one thing to do next with
 * what is waiting on the studio, setup while it is unfinished, then the rooms, the brief and the latest activity.
 * A slim rail beside them holds Needs Attention (every outstanding problem, in red), the weekly summary, open tasks,
 * the team, key dates and quick links. Changing the project's details is under Project, Details; the budget
 * breakdown is on the Budget page.
 */
export default async function ProjectOverviewPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { ctx, project, client } = await loadProject(params);
  const showCosts = can({ platformRole: ctx.user.platformRole, role: ctx.role }, "projects.view_costs");
  const base = `/projects/${project.id}`;
  // The summary (shared with the layout) feeds the overview; everything else is read alongside it, not after it.
  const [summary, overview, setupFacts, journeys, designers] = await Promise.all([
    loadWorkspaceSummary(ctx.studio.id, project.id, project.gstInclusive),
    loadWorkspaceSummary(ctx.studio.id, project.id, project.gstInclusive).then((s) => loadOverviewOnce(ctx.studio.id, ctx.user.id, project.id, project.stage, project.budgetCents, showCosts, s.unreadMessages)),
    // The setup checklist never stops the overview loading.
    checklistFacts(ctx.studio.id, project).catch(() => null),
    loadRoomJourneys(ctx.studio.id, project.id),
    listDesigners(ctx.studio.id).catch(() => []),
  ]);
  const { facts, waiting, today, flow } = overview;
  const checklist = setupFacts && !setupFacts.dismissed ? checklistState(setupFacts, base, project.clientId ? `/clients/${project.clientId}` : `${base}/edit`) : null;
  const waitingRows = waitingOnYou(project.id, waiting);
  const setDates = `${base}/edit#details-dates`;
  const step = overviewNextStep(facts);
  // Every outstanding problem on the project, for the Needs Attention card at the top of the rail.
  const attention = await loadProjectAttention({ studioId: ctx.studio.id, project, today, showCosts, facts, flow, selectedCents: summary.selectedCents });

  // A card for each room, rooms with a step still to do first, with its spend against its own budget.
  const roomJourneys = flow.schedule.rooms.flatMap((r) => journeys.get(r.id) ?? []);
  const progress = summariseRoomProgress(roomJourneys);
  const sellByRoom = new Map(flow.schedule.rooms.map((r) => [r.id, againstBudget(r.totals.sellCents, project.gstInclusive)]));
  const ordered = [...roomJourneys.filter((j) => j.next), ...roomJourneys.filter((j) => !j.next)];
  const rooms: RoomGlance = {
    total: progress.total,
    rooms: ordered.slice(0, ROOM_CARDS).map((journey) => {
      const budgetCents = overview.roomBudgets[journey.roomId] ?? null;
      return { journey, spend: budgetCents == null ? null : { selectedCents: sellByRoom.get(journey.roomId) ?? 0, budgetCents } };
    }),
  };

  const designer = designers.find((d) => d.id === project.assignedTo)?.name ?? null;
  const quickLinks = [
    { label: "Floor Plans", href: `${base}/plans`, icon: Ruler },
    { label: "Renders", href: `${base}/renders`, icon: Camera },
    { label: "Selections", href: `${base}/schedule`, icon: ListChecks },
    { label: "Presentations", href: `${base}/presentations`, icon: Presentation },
    { label: "Portal", href: `${base}/portal`, icon: MonitorSmartphone },
    { label: "3D View", href: `${base}/3d`, icon: Box },
  ];

  // The main column, in reading order. A section with nothing to show is left out.
  const main: OverviewSection[] = [
    {
      key: "brief",
      node: (
        <div data-guide="project.brief">
          <OverviewBlock
            title="Brief"
            icon={FileText}
            action={
              <Link href={`${base}/brief`} className={smallAction}>
                <FileText aria-hidden />
                Open Brief
              </Link>
            }
          >
            <div className="rounded-2xl bg-card px-4 py-3 text-[14px] shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
              {project.brief ? (
                <ClampedText text={project.brief} lines={3} />
              ) : (
                <p className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
                  No brief yet.
                  <Link href={`${base}/brief`} className={smallAction}>
                    <FileText aria-hidden />
                    Write the Brief
                  </Link>
                </p>
              )}
            </div>
          </OverviewBlock>
        </div>
      ),
    },
    {
      key: "do-next",
      node: (
        <div className={waitingRows.length ? "grid items-stretch gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]" : undefined}>
          <NextStepPanel step={step} allClear={!waitingRows.length} />
          <WaitingPanel rows={waitingRows} />
        </div>
      ),
    },
    { key: "setup", node: checklist ? <SetupStrip projectId={project.id} items={checklist.items} done={checklist.done} /> : null },
    {
      key: "rooms",
      node: (
        <OverviewBlock
          title="Rooms at a Glance"
          icon={LayoutTemplate}
          action={
            rooms.total ? (
              <Link href={`${base}/progress`} className={smallAction}>
                <ArrowRight aria-hidden />
                {rooms.total > rooms.rooms.length ? `All ${rooms.total} Rooms` : "Room Progress"}
              </Link>
            ) : undefined
          }
        >
          <RoomsGlance rooms={rooms} roomsHref={`${base}/rooms`} budgetHref={`${base}/budget`} />
        </OverviewBlock>
      ),
    },
  ];

  // The slim rail beside the main column. It stays in view on wide screens.
  const rail: OverviewSection[] = [
    { key: "attention", node: <AttentionCard rows={attention} /> },
    { key: "weekly", node: <WeeklySummaryCard studioId={ctx.studio.id} projectId={project.id} compact /> },
    { key: "tasks", node: <OpenTasksPanel studioId={ctx.studio.id} projectId={project.id} compact /> },
    { key: "property", node: <ThePropertyCard ctx={ctx} project={project} compact /> },
    {
      key: "team",
      node: (
        <RailCard
          title="Team"
          icon={Users}
          action={
            <Link href={`${base}/team`} className={smallAction}>
              <Users aria-hidden />
              Open Team
            </Link>
          }
        >
          <RailFacts
            rows={[
              { label: "Designer", value: designer, setHref: `${base}/team`, setLabel: "Choose Designer" },
              { label: "Client", value: client?.name ?? null, setHref: `${base}/edit`, setLabel: "Add Client" },
            ]}
          />
        </RailCard>
      ),
    },
    {
      key: "dates",
      node: (
        <RailCard title="Key Dates" icon={CalendarRange}>
          <RailFacts
            rows={[
              { label: "Start", value: project.startDate ? formatDate(project.startDate) : null, setHref: setDates, setLabel: "Set Date" },
              { label: "Target Completion", value: project.targetDate ? formatDate(project.targetDate) : null, setHref: setDates, setLabel: "Set Date", note: daysNote(today, project.targetDate) },
              { label: "Installation", value: overview.installDate ? formatDate(overview.installDate) : null, setHref: `${base}/calendar`, setLabel: "Set Date" },
            ]}
          />
          {overview.deliveries ? <p className="mt-2 border-t border-border/70 pt-2 text-[12.5px] text-muted-foreground">{overview.deliveries}</p> : null}
        </RailCard>
      ),
    },
    {
      key: "links",
      node: (
        <RailCard title="Quick Links" icon={Link2}>
          <ul className="grid grid-cols-2 gap-1.5">
            {quickLinks.map((l) => (
              <li key={l.href} className="flex min-w-0">
                <Link href={l.href} className={cn(smallAction, "flex-1 justify-start")}>
                  <l.icon aria-hidden />
                  {l.label}
                </Link>
              </li>
            ))}
          </ul>
        </RailCard>
      ),
    },
  ];

  const list = (sections: OverviewSection[]) =>
    sections
      .filter((s) => s.node)
      .map((s) => <Fragment key={s.key}>{s.node}</Fragment>);

  return (
    <>
      {/* The next step and Activity are in the menu's second row, from the @menurow slot. */}
      <HashRedirect routes={{ "#messages": `${base}/messages`, "#rooms": `${base}/rooms`, "#finishes": `${base}/finishes`, "#activity": `${base}/activity` }} />
      <div className="grid gap-5">
        {/* The stage bar, where each step is also the way to change the stage, then the schedule line. The key figures are in the project header. */}
        <StageBar phase={phaseFor(project.stage, facts.deliveries.complete)} projectId={project.id} />
        {/* The project's status line (On Track or At Risk) and its next deadlines, one slim line. Problems are in Needs Attention. */}
        <PlanningStatus studioId={ctx.studio.id} projectId={project.id} />
        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="grid min-w-0 gap-6">{list(main)}</div>
          <aside aria-label="Project at a glance" className="grid min-w-0 gap-4 xl:sticky xl:top-[calc(var(--tabs-top,0px)+var(--tabs-h,0px)+1.25rem)]">
            {list(rail)}
          </aside>
        </div>
      </div>
    </>
  );
}
