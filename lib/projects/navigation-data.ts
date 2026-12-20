import "server-only";
import { cache } from "react";
import { unreadProjectMailCount } from "@/lib/mail/queries";
import { countOpenAlerts } from "@/lib/sourcing/alerts-server";
import { listingsReady } from "@/lib/listings/ready";
import { projectPlanning } from "@/lib/planning/server";
import { photoTourReady } from "@/lib/tour/ready";
import { brisbaneDate } from "@/lib/weekly/week";
import { loadProjectFlow } from "./flow";
import { projectNavigation } from "./navigation";
import { countOverdueTasks } from "./overview-data";
import { summariseRoomProgress } from "./room-journey";
import { loadRoomJourneys } from "./room-journey-data";
import { loadWorkspaceSummary } from "./workspace";

/**
 * A project's navigation with the words beside each page, such as "12 to choose". Read once per request, for the
 * project's menu and its area pages. Each count is an extra: a problem reading one never stops the project showing.
 */
export const loadProjectNavigation = cache(async (studioId: string, userId: string, projectId: string, gstInclusive: boolean, showCosts: boolean) => {
  const [summary, openAlerts, unreadMail, overdueTasks, approvalsWaiting, photoTour, rooms, sitePhotos, plan] = await Promise.all([
    loadWorkspaceSummary(studioId, projectId, gstInclusive),
    countOpenAlerts(studioId, projectId).catch(() => 0),
    unreadProjectMailCount(studioId, userId, projectId).catch(() => 0),
    countOverdueTasks(studioId, projectId).catch(() => 0),
    loadProjectFlow(studioId, projectId)
      .then((flow) => flow.approvals.waiting)
      .catch(() => 0),
    photoTourReady(),
    loadRoomJourneys(studioId, projectId)
      .then((journeys) => summariseRoomProgress([...journeys.values()]))
      .catch(() => undefined),
    listingsReady(),
    projectPlanning(studioId, projectId, brisbaneDate(new Date()))
      .then((p) => (p ? { state: p.status.state, risks: p.risks.length } : undefined))
      .catch(() => undefined),
  ]);
  return projectNavigation(`/projects/${projectId}`, { showCosts, itemsToChoose: summary.itemsToChoose, itemsTotal: summary.itemsTotal, unreadMessages: summary.unreadMessages, unreadMail, openAlerts, overdueTasks, approvalsWaiting, photoTour, rooms, sitePhotos, plan });
});
