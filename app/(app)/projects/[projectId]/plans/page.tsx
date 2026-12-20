import { Box } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { PlanOutline } from "@/components/plans/plan-outline";
import { NewPlan } from "@/components/plans/plan-forms";
import { PlansShowcase } from "@/components/plans/plans-showcase";
import { SectionHeader } from "@/components/shell/page-header";
import { quietAction } from "@/components/projects/workspace/ui";
import { Panel, Pill } from "@/components/ui/panel";
import { formatTimestamp } from "@/lib/format";
import { roomAreaM2 } from "@/lib/plans/geometry";
import { listPlans } from "@/lib/plans/queries";
import { NEEDS_CHECK_BELOW } from "@/lib/plans/scale";
import { sortLevels } from "@/lib/plans/walk";
import { domainApiEnabled } from "@/lib/listings/domain-api";
import { importLeadFor } from "@/lib/listings/property";
import { listingsReady } from "@/lib/listings/ready";
import { loadProject } from "@/lib/projects/load";
import { listRooms } from "@/lib/projects/queries";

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
  const lead = ready ? await importLeadFor(project.siteAddress) : undefined;
  const levels = sortLevels(plans);

  return (
    <>
      <SectionHeader
        title="Floor Plans"
        intro={from3d ? "There is no plan to show in 3D yet. Add a floor plan below and check it, then open 3D View again." : plans.length ? "Each plan is one level of the home. Open one to check it, place furniture and see it in 3D." : "Add the home's floor plan to measure every room, place furniture at real size and walk through it in 3D."}
        route="/projects/[projectId]/plans"
      />
      {plans.length ? (
        <section aria-label="Plans" data-guide="plans.list" className="rise mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {levels.map((plan) => {
            const area = Math.round(plan.geometry.rooms.reduce((sum, r) => sum + roomAreaM2(r), 0));
            const toCheck = plan.geometry.rooms.filter((r) => r.read && !r.checked && r.read.confidence < NEEDS_CHECK_BELOW).length;
            const href = `/projects/${project.id}/plans/${plan.id}`;
            return (
              <article key={plan.id} className="group relative grid overflow-hidden rounded-2xl bg-card shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] transition hover:ring-foreground/20">
                <div className="aspect-[16/10] bg-background/60 p-4">
                  {plan.geometry.walls.length || plan.geometry.rooms.length ? (
                    <PlanOutline plan={plan.geometry} className="h-full w-full" title={`${plan.name} drawing`} />
                  ) : (
                    <div className="grid h-full place-items-center text-sm text-muted-foreground">{plan.status === "extracting" ? "Being read" : "Nothing drawn yet"}</div>
                  )}
                </div>
                <div className="grid gap-2 border-t border-border/60 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <h2 className="font-sans text-base font-semibold leading-tight">
                      <Link href={href} className="underline-offset-4 after:absolute after:inset-0 hover:underline">
                        {plan.name}
                      </Link>
                    </h2>
                    <Pill tone={statusTone[plan.status]}>{statusText[plan.status]}</Pill>
                  </div>
                  <p className="text-sm text-muted-foreground">
                    {plan.geometry.rooms.length === 1 ? "1 room" : `${plan.geometry.rooms.length} rooms`}
                    {area ? `, ${area} m²` : ""}. Updated {formatTimestamp(plan.updatedAt)}.
                  </p>
                  {toCheck ? <p className="text-sm font-medium text-clay">{toCheck === 1 ? "1 room to check" : `${toCheck} rooms to check`}</p> : null}
                  {plan.geometry.walls.length && plan.status !== "extracting" ? (
                    <div className="relative z-10 mt-1">
                      <Link href={`${href}/view`} className={quietAction}>
                        <Box aria-hidden />
                        View in 3D
                      </Link>
                    </div>
                  ) : null}
                </div>
              </article>
            );
          })}
        </section>
      ) : (
        <PlansShowcase />
      )}
      <Panel id="add" data-guide="plans.new" title="Add a Floor Plan" description={plans.length ? "Add another level, or a new version of the plan." : "Choose how to bring the plan in. You can check and correct everything afterwards."} className={plans.length ? undefined : "rise"}>
        <NewPlan projectId={project.id} rooms={rooms.map((r) => ({ id: r.id, name: r.name }))} listings={ready} domain={domainApiEnabled()} lead={lead} large={!plans.length} />
      </Panel>
    </>
  );
}
