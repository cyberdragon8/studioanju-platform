import { Activity as ActivityIcon, CalendarRange, FileText, LayoutTemplate, Link2, Users } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Fragment } from "react";
import { ThePropertyCard } from "@/components/listings/the-property";
import { PlanningStatus } from "@/components/planning/planning-status";
import { ActivityTimeline } from "@/components/projects/activity-timeline";
import { NextStepPanel, OverviewBlock, RailCard, RailFacts, RoomsGlance, StageBar, WaitingPanel, type OverviewSection, type RoomGlance } from "@/components/projects/overview";
import { SetupStrip } from "@/components/projects/setup-strip";
import { ClampedText } from "@/components/projects/workspace/clamped-text";
import { HashRedirect } from "@/components/projects/workspace/hash-redirect";
import { ShowNextStep } from "@/components/projects/workspace/project-chrome";
import { OpenTasksPanel, WeeklySummaryCard } from "@/components/weekly/weekly-summary-card";
import { can } from "@/lib/auth/permissions";
import { formatDate } from "@/lib/format";
import { nameForTitle, SITE_NAME } from "@/lib/metadata";
import { projectNameForTitle } from "@/lib/metadata/records";
import { loadProjectActivity } from "@/lib/projects/activity";
import { listDesigners } from "@/lib/projects/designers";
import { loadProject } from "@/lib/projects/load";
import { daysBetween, overviewNextStep, phaseFor, waitingOnYou } from "@/lib/projects/overview";
import { loadOverview } from "@/lib/projects/overview-data";
import { summariseRoomProgress } from "@/lib/projects/room-journey";
import { loadRoomJourneys } from "@/lib/projects/room-journey-data";
import { loadWorkspaceSummary } from "@/lib/projects/workspace";
import { checklistFacts } from "@/lib/setup/queries";
import { checklistState } from "@/lib/setup/wizard";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

// The overview is titled with the project's name alone, to match its heading.
export async function generateMetadata({ params }: { params: Promise<{ projectId: string }> }): Promise<Metadata> {
  const name = await projectNameForTitle(params);
  return { title: name ? { absolute: `${nameForTitle(name, "Project")} | ${SITE_NAME}` } : "Project" };
}

// How many activity entries the overview shows before pointing to the Activity page.
const RECENT = 8;

const linkClass = "inline-flex min-h-11 items-center text-sm font-medium underline decoration-foreground/25 underline-offset-4 transition-colors hover:decoration-foreground pointer-fine:min-h-0";
const tileButton = "inline-flex h-8 items-center rounded-md px-3 text-[13px] font-medium ring-1 ring-inset ring-foreground/15 transition-colors hover:bg-muted pointer-coarse:h-10";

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
 * A slim rail beside them holds the weekly summary, open tasks, the team, key dates and quick links. Changing the
 * project's details is under Project, Details; the budget breakdown is on the Budget page.
 */
export default async function ProjectOverviewPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { ctx, project, client } = await loadProject(params);
  const showCosts = can({ platformRole: ctx.user.platformRole, role: ctx.role }, "projects.view_costs");
  const base = `/projects/${project.id}`;
  const summary = await loadWorkspaceSummary(ctx.studio.id, project.id, project.gstInclusive);
  const [overview, activity, setupFacts, journeys, designers] = await Promise.all([
    loadOverview(ctx.studio.id, ctx.user.id, project, { canSeeCosts: showCosts, unreadMessages: summary.unreadMessages }),
    loadProjectActivity(ctx.studio.id, project.id, { limit: RECENT, canSeeCosts: showCosts }),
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

  // A compact summary of the rooms' steps. Each room's progress is on Room Progress, and its spend is on Budget.
  const roomJourneys = flow.schedule.rooms.flatMap((r) => journeys.get(r.id) ?? []);
  const progress = summariseRoomProgress(roomJourneys);
  const rooms: RoomGlance = {
    total: progress.total,
    steps: [
      { label: "With Inspiration", done: progress.inspiration },
      { label: "With Schemes", done: progress.schemes },
      { label: "Products Chosen", done: progress.chosen },
      { label: "Rendered", done: progress.rendered },
    ],
    next: roomJourneys.find((j) => j.next) ?? null,
  };

  const designer = designers.find((d) => d.id === project.assignedTo)?.name ?? null;
  const quickLinks = [
    { label: "Plans", href: `${base}/plans` },
    { label: "Renders", href: `${base}/renders` },
    { label: "Selections", href: `${base}/schedule` },
    { label: "Presentations", href: `${base}/presentations` },
    { label: "Portal", href: `${base}/portal` },
  ];

  // The main column, in reading order. A section with nothing to show is left out.
  const main: OverviewSection[] = [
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
              <Link href={`${base}/rooms`} className={linkClass}>
                Open Rooms
              </Link>
            ) : undefined
          }
        >
          <RoomsGlance rooms={rooms} roomsHref={`${base}/rooms`} progressHref={`${base}/progress`} />
        </OverviewBlock>
      ),
    },
    {
      key: "brief",
      node: (
        <div data-guide="project.brief">
          <OverviewBlock
            title="Brief"
            icon={FileText}
            action={
              <Link href={`${base}/brief`} className={linkClass}>
                Open Brief
              </Link>
            }
          >
            <div className="rounded-2xl bg-card px-5 py-4 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
              {project.brief ? (
                <ClampedText text={project.brief} lines={3} />
              ) : (
                <p className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
                  No brief yet.
                  <Link href={`${base}/brief`} className={tileButton}>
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
      key: "activity",
      node: (
        <OverviewBlock
          id="activity"
          title="Activity"
          icon={ActivityIcon}
          action={
            activity.more ? (
              <Link href={`${base}/activity`} className={linkClass}>
                Show All
              </Link>
            ) : undefined
          }
        >
          <div className="rounded-2xl bg-card px-5 py-4 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
            <ActivityTimeline items={activity.items} />
          </div>
        </OverviewBlock>
      ),
    },
  ];

  // The slim rail beside the main column. It stays in view on wide screens.
  const rail: OverviewSection[] = [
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
            <Link href={`${base}/team`} className="text-[13px] font-medium underline decoration-foreground/25 underline-offset-4 hover:decoration-foreground">
              Open Team
            </Link>
          }
        >
          <RailFacts
            rows={[
              { label: "Designer", value: designer, setHref: `${base}/team` },
              { label: "Client", value: client?.name ?? null, setHref: `${base}/edit` },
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
              { label: "Start", value: project.startDate ? formatDate(project.startDate) : null, setHref: setDates },
              { label: "Target Completion", value: project.targetDate ? formatDate(project.targetDate) : null, setHref: setDates, note: daysNote(today, project.targetDate) },
              { label: "Installation", value: overview.installDate ? formatDate(overview.installDate) : null, setHref: `${base}/calendar` },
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
          <ul className="flex flex-wrap gap-1.5">
            {quickLinks.map((l) => (
              <li key={l.href}>
                <Link href={l.href} className={tileButton}>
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
      {/* The menu's second row shows the next step on the overview. */}
      <ShowNextStep step={step ? { title: step.title, action: step.action, href: step.href } : null} />
      <HashRedirect routes={{ "#messages": `${base}/messages`, "#rooms": `${base}/rooms`, "#finishes": `${base}/finishes` }} />
      <div className="grid gap-5">
        {/* The stage bar, where each step is also the way to change the stage, then the schedule line. The key figures are in the project header. */}
        <StageBar phase={phaseFor(project.stage, facts.deliveries.complete)} projectId={project.id} />
        {/* The status slot: the project's status line (On Track or At Risk) and its next deadlines. */}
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
