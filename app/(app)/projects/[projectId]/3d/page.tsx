import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { listPlans } from "@/lib/plans/queries";
import { loadProject } from "@/lib/projects/load";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "3D View" };

/**
 * 3D View in the project menu. Opens the latest floor plan that can be shown in 3D: a checked plan first, else the
 * newest one with walls drawn. With none yet, it opens Floor Plans with a note on how to get one.
 */
export default async function ProjectThreeDPage({ params }: PageProps<"/projects/[projectId]/3d">) {
  const { ctx, project } = await loadProject(params);
  const base = `/projects/${project.id}`;
  const plans = (await listPlans(ctx.studio.id, project.id)).filter((p) => p.geometry.walls.length && p.status !== "extracting");
  const plan = plans.find((p) => p.status === "ready") ?? plans[0];
  redirect(plan ? `${base}/plans/${plan.id}/view` : `${base}/plans?from=3d`);
}
