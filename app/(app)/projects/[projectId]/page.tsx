import type { Metadata } from "next";
import Link from "next/link";
import { DeliverySummary } from "@/components/deliveries/overview-summary";
import { HelpTip } from "@/components/help-tip";
import { ActivityTimeline } from "@/components/projects/activity-timeline";
import { BudgetBar, budgetUse } from "@/components/projects/budget-bar";
import { PlanningStatus } from "@/components/planning/planning-status";
import { NextStepCard } from "@/components/projects/next-step-card";
import { SetupChecklist } from "@/components/projects/setup-checklist";
import { StageSelect } from "@/components/projects/stage-select";
import { ClampedText } from "@/components/projects/workspace/clamped-text";
import { HashRedirect } from "@/components/projects/workspace/hash-redirect";
import { EmptyState, Panel, PanelList, PanelRow, Pill, Stat, StatGrid } from "@/components/ui/panel";
import { OpenTasksPanel, WeeklySummaryCard } from "@/components/weekly/weekly-summary-card";
import { can } from "@/lib/auth/permissions";
import { formatDate, formatTimestamp } from "@/lib/format";
import { listInspiration } from "@/lib/inspiration/queries";
import { loadThread } from "@/lib/messages/server";
import { unreadText } from "@/lib/messages/unread";
import { summariseBudget } from "@/lib/pricing/budget";
import { formatMoney, formatPercent } from "@/lib/pricing/money";
import { loadProjectActivity } from "@/lib/projects/activity";
import { documentStatusText, documentStatusTone } from "@/lib/projects/document-status";
import { nameForTitle, SITE_NAME } from "@/lib/metadata";
import { projectNameForTitle } from "@/lib/metadata/records";
import { loadProjectFlow } from "@/lib/projects/flow";
import { loadProject } from "@/lib/projects/load";
import { nextStep } from "@/lib/projects/next-step";
import { listDocuments } from "@/lib/projects/queries";
import { loadWorkspaceSummary } from "@/lib/projects/workspace";
import { checklistFacts } from "@/lib/setup/queries";
import { checklistState } from "@/lib/setup/wizard";
import { documentKinds } from "@/lib/validation/projects";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

// The overview is titled with the project's name alone, to match its heading.
export async function generateMetadata({ params }: { params: Promise<{ projectId: string }> }): Promise<Metadata> {
  const name = await projectNameForTitle(params);
  return { title: name ? { absolute: `${nameForTitle(name, "Project")} | ${SITE_NAME}` } : "Project" };
}

// How many recent messages, activity entries and documents the overview shows before pointing to their tab.
const RECENT = 5;
const RECENT_DOCUMENTS = 3;

const linkClass = "inline-flex min-h-11 items-center text-sm font-medium underline decoration-foreground/25 underline-offset-4 transition-colors hover:decoration-foreground pointer-fine:min-h-0";

function BriefPart({ title, text }: { title: string; text: string | null }) {
  return (
    <div>
      <h3 className="eyebrow mb-1 font-sans">{title}</h3>
      {text ? <ClampedText text={text} lines={4} className="max-w-3xl" /> : <p className="text-muted-foreground">Not added yet</p>}
    </div>
  );
}

/** A small figure for the rooms summary: a plain label over its number, with no tile around it. */
function Figure({ value, label }: { value: string; label: string }) {
  return (
    <div className="min-w-0 border-l border-border/70 pl-4 first:border-l-0 first:pl-0">
      <dt className="text-[13px] text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-lg font-medium">{value}</dd>
    </div>
  );
}

export default async function ProjectOverviewPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { ctx, project } = await loadProject(params);
  const showCosts = can({ platformRole: ctx.user.platformRole, role: ctx.role }, "projects.view_costs");
  const [flow, inspiration, activity, thread, documents, summary] = await Promise.all([
    loadProjectFlow(ctx.studio.id, project.id),
    listInspiration(ctx.studio.id, project.id),
    loadProjectActivity(ctx.studio.id, project.id, { limit: RECENT, canSeeCosts: showCosts }),
    loadThread(ctx.studio.id, project.id, "studio", RECENT),
    listDocuments(ctx.studio.id, project.id),
    loadWorkspaceSummary(ctx.studio.id, project.id, project.gstInclusive),
  ]);
  // The setup checklist never stops the overview loading.
  const setupFacts = await checklistFacts(ctx.studio.id, project).catch(() => null);
  const rooms = flow.schedule.rooms;
  const budget = summariseBudget({ budgetCents: project.budgetCents, gstInclusive: project.gstInclusive, targetMarginBps: project.targetMarginBps, roomBudgets: rooms.map((r) => r.budgetCents) });
  const base = `/projects/${project.id}`;
  const dates = project.startDate || project.targetDate ? `${formatDate(project.startDate)} to ${formatDate(project.targetDate)}` : "No dates set";
  const checklist = setupFacts && !setupFacts.dismissed ? checklistState(setupFacts, `/projects/${project.id}`, project.clientId ? `/clients/${project.clientId}` : `/projects/${project.id}/edit`) : null;
  const step = nextStep({ projectId: project.id, hasBudget: budget.hasBudget, inspirationCount: inspiration.length, canSeeCosts: showCosts, ...flow });
  const schemesChosen = flow.rooms.filter((r) => r.hasChosenScheme).length;
  const items = rooms.reduce((n, r) => n + r.slots.length, 0);
  const itemsChosen = items - flow.itemsWithoutSelection;
  const recentMessages = [...thread.messages].reverse();

  return (
    <>
      <HashRedirect routes={{ "#messages": `${base}/messages`, "#rooms": `${base}/rooms`, "#finishes": `${base}/finishes` }} />
      <Panel className="rise">
        <StageSelect key={project.stage} projectId={project.id} stage={project.stage} dates={dates} />
      </Panel>
      <PlanningStatus studioId={ctx.studio.id} projectId={project.id} className="mt-4" />

      {step ? <NextStepCard step={step} /> : null}
      {checklist && !checklist.allDone ? <SetupChecklist projectId={project.id} items={checklist.items} done={checklist.done} /> : null}
      <DeliverySummary studioId={ctx.studio.id} projectId={project.id} />

      <section aria-labelledby="budget-heading" className="rise mt-6" style={{ animationDelay: "60ms" }}>
        <h2 id="budget-heading" className="mb-2.5 text-[1.25rem] leading-tight">
          Budget
        </h2>
        {budget.hasBudget ? (
          <>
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
          </>
        ) : (
          <EmptyState title="No budget yet" action={<Link href={`${base}/edit`} className="underline underline-offset-4">Add the client budget</Link>}>
            Add the budget to see GST, margin and how it splits across rooms.
          </EmptyState>
        )}
      </section>

      <div className="mt-6 grid items-start gap-5 xl:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
        <div className="grid min-w-0 gap-5">
          <Panel
            title="Rooms"
            description={rooms.length ? "Each room's schemes, budget and selections are on the Rooms tab." : undefined}
            action={
              rooms.length ? (
                <Link href={`${base}/rooms`} className={linkClass}>
                  Open Rooms
                </Link>
              ) : undefined
            }
          >
            {rooms.length ? (
              <div className="grid gap-4">
                <dl className="grid grid-cols-3 gap-4">
                  <Figure value={String(rooms.length)} label={rooms.length === 1 ? "Room" : "Rooms"} />
                  <Figure value={`${schemesChosen} of ${rooms.length}`} label="Schemes Chosen" />
                  <Figure value={items ? `${itemsChosen} of ${items}` : "0"} label="Items Selected" />
                </dl>
                <BudgetBar use={budgetUse(summary.selectedCents, project.budgetCents, "project")} />
              </div>
            ) : (
              <div className="grid gap-3">
                <p className="text-muted-foreground">No rooms yet. Add each room or space you are designing, or start a site visit and have the rooms drafted for you to check.</p>
                <p className="flex flex-wrap gap-x-6 gap-y-1">
                  <Link href={`${base}/rooms`} className={linkClass}>
                    Add Rooms
                  </Link>
                  <Link href={`${base}/visits`} className={linkClass}>
                    Start a Site Visit
                  </Link>
                </p>
              </div>
            )}
          </Panel>

          <Panel title="Brief">
            <div className="grid gap-4">
              <BriefPart title="Design Brief" text={project.brief} />
              <BriefPart title="Scope of Work" text={project.scope} />
              <BriefPart title="Constraints and Must Haves" text={project.constraints} />
            </div>
          </Panel>

          <Panel
            id="activity"
            title="Activity"
            description="The latest on this project, newest first."
            action={
              activity.more ? (
                <Link href={`${base}/activity`} className={linkClass}>
                  Show All
                </Link>
              ) : undefined
            }
          >
            <ActivityTimeline items={activity.items} />
          </Panel>
        </div>

        <div className="grid min-w-0 gap-5">
          <WeeklySummaryCard studioId={ctx.studio.id} projectId={project.id} />
          <OpenTasksPanel studioId={ctx.studio.id} projectId={project.id} />

          <Panel
            id="recent-messages"
            title="Messages"
            description={thread.total ? `Your conversation with the client.${thread.total > recentMessages.length ? ` The latest ${recentMessages.length} of ${thread.total}.` : ""}` : undefined}
            action={
              <>
                {summary.unreadMessages ? <Pill tone="brand">{unreadText(summary.unreadMessages)}</Pill> : null}
                <Link href={`${base}/messages`} className={linkClass}>
                  Open Messages
                </Link>
              </>
            }
          >
            {recentMessages.length ? (
              <ol aria-label="Latest messages" className="-my-1 divide-y divide-border/70">
                {recentMessages.map((m) => (
                  <li key={m.id} className="py-2.5">
                    <p className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[13px] text-muted-foreground">
                      <span className="text-sm font-medium text-foreground">{m.authorName}</span>
                      <span>{formatTimestamp(new Date(m.at))}</span>
                      {m.unread ? <Pill tone="brand">New</Pill> : null}
                    </p>
                    <p className="mt-0.5 line-clamp-2 break-words">{m.body}</p>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-muted-foreground">No messages yet. Clients can message you from their home page, and anything you send from the Messages tab is emailed to them.</p>
            )}
          </Panel>

          <Panel
            title="Documents"
            description={documents.length ? `${documents.length} ${documents.length === 1 ? "document" : "documents"} read into this project.` : "Proposals, specifications and briefs read into this project."}
            flush={documents.length > 0}
            action={
              documents.length ? (
                <Link href={`${base}/documents`} className={linkClass}>
                  Open Documents
                </Link>
              ) : undefined
            }
          >
            {documents.length ? (
              <PanelList label="Latest documents">
                {documents.slice(0, RECENT_DOCUMENTS).map((doc) => (
                  <PanelRow key={doc.id}>
                    <span className="min-w-0">
                      <Link href={`${base}/documents/${doc.id}`} className="font-medium break-all underline-offset-4 hover:underline">
                        {doc.filename}
                      </Link>
                      <span className="block text-[13px] text-muted-foreground">
                        {documentKinds.find((k) => k.value === doc.kind)?.label ?? doc.kind}, {formatTimestamp(doc.createdAt)}
                      </span>
                    </span>
                    <Pill tone={documentStatusTone[doc.status]}>{documentStatusText[doc.status]}</Pill>
                  </PanelRow>
                ))}
              </PanelList>
            ) : (
              <Link href={`${base}/documents`} className={linkClass}>
                Import a Proposal or Specification
              </Link>
            )}
          </Panel>
        </div>
      </div>
    </>
  );
}
