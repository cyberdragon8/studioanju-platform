import { ActivityDrawer } from "@/components/projects/activity-drawer";
import { ActivityTimeline, countToday } from "@/components/projects/activity-timeline";
import { OverviewMenuRow } from "@/components/projects/overview-row";
import { can } from "@/lib/auth/permissions";
import { loadRecentActivity } from "@/lib/projects/activity";
import { loadProject } from "@/lib/projects/load";
import { overviewNextStep } from "@/lib/projects/overview";
import { loadOverviewOnce } from "@/lib/projects/overview-data";
import { loadWorkspaceSummary } from "@/lib/projects/workspace";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

// How many activity entries the Activity panel shows before Show All.
const RECENT = 30;

/**
 * The project menu's second row on the Overview: the next step with its button, and the Activity button. It shares
 * its reads with the Overview page, so nothing is read twice.
 */
export default async function OverviewMenuRowSlot({ params }: { params: Promise<{ projectId: string }> }) {
  const { ctx, project } = await loadProject(params);
  const showCosts = can({ platformRole: ctx.user.platformRole, role: ctx.role }, "projects.view_costs");
  const summary = await loadWorkspaceSummary(ctx.studio.id, project.id, project.gstInclusive);
  const [overview, activity] = await Promise.all([
    loadOverviewOnce(ctx.studio.id, ctx.user.id, project.id, project.stage, project.budgetCents, showCosts, summary.unreadMessages),
    loadRecentActivity(ctx.studio.id, project.id, RECENT, showCosts).catch(() => ({ items: [], more: false })),
  ]);
  const step = overviewNextStep(overview.facts);
  return (
    <OverviewMenuRow
      step={step ? { title: step.title, action: step.action, href: step.href } : null}
      activity={
        <ActivityDrawer today={countToday(activity.items)} href={`/projects/${project.id}/activity`}>
          <ActivityTimeline items={activity.items} />
        </ActivityDrawer>
      }
    />
  );
}
