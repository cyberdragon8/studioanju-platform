import type { Metadata } from "next";
import Link from "next/link";
import { PlanEditor } from "@/components/plans/plan-editor";
import { DeletePlan, PlanRetry, PlanVersions, PlanWatcher } from "@/components/plans/plan-forms";
import { secondAction } from "@/components/projects/workspace/ui";
import { SectionHeader } from "@/components/shell/page-header";
import { Panel } from "@/components/ui/panel";
import { formatTimestamp } from "@/lib/format";
import { loadPlan } from "@/lib/plans/load";
import { layoutForPlan } from "@/lib/plans/placements";
import { listPlanVersions } from "@/lib/plans/queries";
import { listRooms } from "@/lib/projects/queries";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Floor Plan" };

export default async function PlanPage({ params, searchParams }: { params: Promise<{ projectId: string; planId: string }>; searchParams: Promise<{ restored?: string }> }) {
  const { ctx, project, plan } = await loadPlan(params);
  // Restoring an earlier version adds this to the address, so the editor starts afresh from the restored drawing.
  const { restored } = await searchParams;
  const [rooms, layout, versions] = await Promise.all([listRooms(ctx.studio.id, project.id), layoutForPlan(ctx.studio.id, project.id, plan.id, plan.geometry), listPlanVersions(ctx.studio.id, plan.id, 12)]);
  const time = new Intl.DateTimeFormat("en-AU", { hour: "numeric", minute: "2-digit", timeZone: "Australia/Brisbane" });
  const base = `/projects/${project.id}/plans`;

  return (
    <>
      <SectionHeader back={{ href: base, label: "Back to Floor Plans" }} title={plan.name} intro={plan.status === "ready" ? "Checked and saved." : plan.status === "draft" ? "Check this plan against the original, fix anything that is wrong, then save." : undefined} route="/projects/[projectId]/plans/[planId]">
        {plan.sourcePathname ? (
          <a href={`/api/plans/${plan.id}/source`} target="_blank" rel="noreferrer" className={secondAction}>
            Open the Original
          </a>
        ) : null}
        {plan.status !== "extracting" && plan.geometry.walls.length ? (
          <Link href={`${base}/${plan.id}/view`} className="inline-flex h-9 items-center rounded-md bg-foreground px-4 font-medium text-background transition-opacity hover:opacity-90 pointer-coarse:h-11">
            View in 3D
          </Link>
        ) : null}
      </SectionHeader>

      {plan.status === "extracting" ? (
        <div role="status" className="rise max-w-xl rounded-xl bg-card p-5 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
          <PlanWatcher />
          <h2 className="text-base">Reading Your Plan</h2>
          <p className="mt-1.5 text-sm text-muted-foreground">This usually takes under a minute. The page updates by itself, and you can leave and come back.</p>
          <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-muted">
            <div className="h-full w-1/3 animate-pulse rounded-full bg-brand" />
          </div>
        </div>
      ) : null}

      {plan.status === "failed" ? (
        <div role="alert" className="mb-6 max-w-xl rounded-xl bg-card p-5 shadow-[var(--shadow-soft)] ring-1 ring-destructive/20">
          <h2 className="text-base">This Plan Could Not Be Read</h2>
          <p className="mt-1.5 text-sm">{plan.error ?? "Something went wrong reading the plan."}</p>
          <p className="mt-1 text-sm text-muted-foreground">You can try again, or draw the walls yourself below.</p>
          <div className="mt-4">
            <PlanRetry projectId={project.id} planId={plan.id} />
          </div>
        </div>
      ) : null}

      {plan.status !== "extracting" ? (
        <>
          {plan.status === "draft" && plan.sourcePathname ? (
            <p className="mb-5 max-w-3xl rounded-xl bg-brand/10 px-4 py-2.5 text-sm leading-relaxed">
              <span className="font-semibold">This plan was redrawn from your upload and is a starting point, not a survey.</span> Rooms are drawn as rectangles and positions are approximate. Open the original alongside and correct walls, doors, windows and sizes before relying on it.
            </p>
          ) : null}
          {/* The editor only shows once a plan has been read, so a new read mounts it afresh. A save, which can move
              the plan from draft to ready, must not remount it, or the designer's mode and selection would be lost. */}
          <PlanEditor
            key={`${plan.id}-${typeof restored === "string" ? restored.slice(0, 40) : ""}`}
            projectId={project.id}
            planId={plan.id}
            initialName={plan.name}
            initialGeometry={plan.geometry}
            projectRooms={rooms.map((r) => ({ id: r.id, name: r.name }))}
            scaleConfirmed={plan.scaleConfirmed !== "no"}
            sourceImageUrl={plan.sourcePathname && plan.sourceContentType?.startsWith("image/") ? `/api/plans/${plan.id}/source` : null}
            tray={layout.tray}
            initialPieces={layout.pieces}
          />
          {versions.length > 1 ? (
            <Panel className="mt-6 max-w-3xl" title="Earlier Versions" description="Every save is kept. Restoring one makes it the current plan, and the plan as it is now stays in this list." flush>
              <PlanVersions projectId={project.id} planId={plan.id} versions={versions.slice(1).map((v) => ({ id: v.id, label: `${formatTimestamp(v.createdAt)} at ${time.format(v.createdAt)}` }))} />
            </Panel>
          ) : null}
          <div className="mt-6 border-t border-border/70 pt-4">
            <DeletePlan projectId={project.id} planId={plan.id} />
          </div>
        </>
      ) : null}
    </>
  );
}
