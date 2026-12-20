import { Box } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { NewPlan } from "@/components/plans/plan-forms";
import { SectionHeader } from "@/components/shell/page-header";
import { quietAction } from "@/components/projects/workspace/ui";
import { Panel, Pill, stackBody, stackCaption, stackCell, stackHead, stackRow, stackTable } from "@/components/ui/panel";
import { formatTimestamp } from "@/lib/format";
import { listPlans } from "@/lib/plans/queries";
import { domainApiEnabled } from "@/lib/listings/domain-api";
import { importLeadFor } from "@/lib/listings/property";
import { listingsReady } from "@/lib/listings/ready";
import { loadProject } from "@/lib/projects/load";
import { listRooms } from "@/lib/projects/queries";
import { cn } from "@/lib/utils";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Floor Plans" };

const statusTone = { extracting: "plum", draft: "ochre", ready: "sage", failed: "warn" } as const;
const statusText = { extracting: "Being read", draft: "Needs checking", ready: "Checked and saved", failed: "Could not be read" };

export default async function PlansPage({ params, searchParams }: PageProps<"/projects/[projectId]/plans">) {
  const [{ ctx, project }, search] = await Promise.all([loadProject(params), searchParams]);
  // 3D View in the menu lands here when there is no plan to show in 3D yet.
  const from3d = search.from === "3d";
  const [plans, rooms, ready] = await Promise.all([listPlans(ctx.studio.id, project.id), listRooms(ctx.studio.id, project.id), listingsReady()]);
  return (
    <>
      <SectionHeader
        title="Floor Plans"
        intro={from3d ? "There is no plan to show in 3D yet. Add a floor plan below and check it, then open 3D View again." : "Upload a plan to have it redrawn, check it, then see it in 3D."}
        route="/projects/[projectId]/plans"
      />
      {plans.length ? (
        <Panel className="rise mb-5" flush data-guide="plans.list">
          <table className={stackTable}>
            <thead className={stackHead}>
              <tr>
                <th scope="col">Plan</th>
                <th scope="col">Status</th>
                <th scope="col" className="text-right!">
                  Rooms
                </th>
                <th scope="col">Updated</th>
                <th scope="col">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className={stackBody}>
              {plans.map((plan) => (
                <tr key={plan.id} className={cn(stackRow, "max-sm:grid-cols-2 max-sm:px-5!")}>
                  <td className={cn(stackCell, "max-sm:col-span-2")}>
                    <Link href={`/projects/${project.id}/plans/${plan.id}`} className="font-medium underline-offset-4 hover:underline max-sm:inline-flex max-sm:min-h-11 max-sm:items-center">
                      {plan.name}
                    </Link>
                  </td>
                  <td data-label="Status" className={stackCaption}>
                    <Pill tone={statusTone[plan.status]}>{statusText[plan.status]}</Pill>
                  </td>
                  <td data-label="Rooms" className={cn(stackCaption, "sm:text-right")}>
                    {plan.geometry.rooms.length}
                  </td>
                  <td data-label="Updated" className={cn(stackCaption, "text-muted-foreground")}>
                    {formatTimestamp(plan.updatedAt)}
                  </td>
                  <td className={cn(stackCell, "sm:text-right")}>
                    {plan.geometry.walls.length && plan.status !== "extracting" ? (
                      <Link href={`/projects/${project.id}/plans/${plan.id}/view`} className={quietAction}>
                        <Box aria-hidden />
                        View in 3D
                      </Link>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      ) : null}
      <Panel data-guide="plans.new" title="Add a Floor Plan" className={plans.length ? undefined : "rise"}>
        <NewPlan projectId={project.id} rooms={rooms.map((r) => ({ id: r.id, name: r.name }))} listings={ready} domain={domainApiEnabled()} lead={ready ? await importLeadFor(project.siteAddress) : undefined} />
      </Panel>
    </>
  );
}
