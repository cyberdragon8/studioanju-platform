import "server-only";
import { cache } from "react";
import { loadReceiving } from "@/lib/deliveries/queries";
import { rollUp } from "@/lib/deliveries/receiving";
import { todayInBrisbane } from "@/lib/xero/drafts";

// Installation is the one step that is never saved: a project in Ordering shows as Installation once everything on
// order has arrived. These work that out, so every screen that shows a project's step agrees with its Overview.
// A problem reading deliveries never stops a page: the project just shows as Ordering.

/** True when everything on order for this project has arrived. */
export const deliveriesComplete = cache(async (studioId: string, projectId: string): Promise<boolean> => {
  try {
    const lines = await loadReceiving(studioId, todayInBrisbane(), projectId);
    return rollUp(lines.map((l) => l.progress)).complete;
  } catch (error) {
    console.error("Reading deliveries for the project step failed", error instanceof Error ? error.message : error);
    return false;
  }
});

/** The projects in the studio with everything on order arrived, by id. Only worth asking when some are in Ordering. */
export const projectsWithDeliveriesIn = cache(async (studioId: string): Promise<Set<string>> => {
  try {
    const lines = await loadReceiving(studioId, todayInBrisbane());
    const byProject = new Map<string, (typeof lines)[number]["progress"][]>();
    for (const line of lines) byProject.set(line.projectId, [...(byProject.get(line.projectId) ?? []), line.progress]);
    return new Set([...byProject].filter(([, progress]) => rollUp(progress).complete).map(([id]) => id));
  } catch (error) {
    console.error("Reading deliveries for project steps failed", error instanceof Error ? error.message : error);
    return new Set();
  }
});

/** The same, but skips the read when no project is in Ordering. */
export async function installingIds(studioId: string, projects: { stage: string }[]): Promise<Set<string>> {
  return projects.some((p) => p.stage === "ordering") ? projectsWithDeliveriesIn(studioId) : new Set();
}
