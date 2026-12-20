import type { Metadata } from "next";
import Link from "next/link";
import { PlanViewerLoader } from "@/components/plans/plan-viewer-loader";
import { CaptureView } from "@/components/renders/capture-view";
import { SectionHeader } from "@/components/shell/page-header";
import { loadPlan } from "@/lib/plans/load";
import { loadWalkLevels, sceneFinishes } from "@/lib/plans/scene-data";
import { getTour } from "@/lib/tour/queries";
import { photoTourReady } from "@/lib/tour/ready";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "3D View" };

export default async function PlanViewPage({ params }: { params: Promise<{ projectId: string; planId: string }> }) {
  const { ctx, project, plan } = await loadPlan(params);
  const [{ levels, details }, finishes, tourOn] = await Promise.all([loadWalkLevels(ctx.studio.id, project.id), sceneFinishes(ctx.studio.id, project.id), photoTourReady()]);
  const tour = tourOn ? { projectId: project.id, tourPlanId: (await getTour(ctx.studio.id, project.id))?.planId ?? null } : null;
  // This plan is shown even while it is still a draft with no walls elsewhere in the list.
  const here = levels.find((l) => l.id === plan.id);
  const pieces = here?.pieces ?? [];
  const furniture = here?.furniture ?? [];
  const { unsized = [], unlinked = [], rooms = [] } = details.get(plan.id) ?? {};
  const standIns = pieces.filter((p) => !p.size.sized).length;
  const base = `/projects/${project.id}/plans/${plan.id}`;

  return (
    <>
      <SectionHeader back={{ href: base, label: `Back to ${plan.name}` }} title="3D View" intro={`${plan.name}, ${project.name}`} route="/projects/[projectId]/plans/[planId]/view" />
      {plan.geometry.walls.length === 0 ? (
        <p className="max-w-2xl text-sm text-muted-foreground">
          This plan has no walls yet.{" "}
          <Link href={base} className="underline underline-offset-4">
            Draw or check the plan
          </Link>{" "}
          first.
        </p>
      ) : (
        <>
          {plan.status !== "ready" ? (
            <p className="mb-5 max-w-3xl rounded-xl bg-brand/10 px-4 py-2.5 text-sm leading-relaxed">
              This plan has not been checked and saved yet, so the model may not match the real space.{" "}
              <Link href={base} className="font-medium underline underline-offset-4">
                Check the Plan
              </Link>
            </p>
          ) : null}
          {levels.length > 1 ? <p className="mb-4 max-w-3xl text-sm text-muted-foreground">This home has {levels.length} levels, read from the plan names: {levels.map((l) => l.name).join(", ")}. Switch between them with Level.</p> : null}
          <CaptureView projectId={project.id} rooms={rooms}>
            <PlanViewerLoader levels={levels} initialLevelId={plan.id} finishes={finishes} tour={tour} />
          </CaptureView>
          <div className="mt-4 grid max-w-3xl gap-1.5 text-[13px] leading-relaxed text-muted-foreground">
            {pieces.length ? (
              <p>
                {pieces.length === 1 ? "1 placed piece is shown at its true size, where you put it on the plan." : `${pieces.length} placed pieces are shown at their true size, where you put them on the plan.`}{" "}
                {standIns ? `${standIns === 1 ? "1 has" : `${standIns} have`} no size on file, so a stand in size is used and the piece is see through.` : ""}
              </p>
            ) : (
              <p>
                {furniture.length === 0 ? "No furniture is shown yet." : furniture.length === 1 ? "1 selected piece is shown at its true size." : `${furniture.length} selected pieces are shown at their true size.`}{" "}
                {furniture.length === 0 ? "" : "They are set out in rows until you place them. Open the plan, choose Furniture, then Place Furniture Automatically, or put each one where it will go."}
              </p>
            )}
            {!pieces.length && unsized.length ? <p>Left out because their size is not recorded in the catalogue: {unsized.join(", ")}.</p> : null}
            {!pieces.length && unlinked.length ? <p>Selections for these rooms are not shown because no space on this plan is linked to them: {unlinked.join(", ")}. Select a room on the plan and choose its project room.</p> : null}
          </div>
        </>
      )}
    </>
  );
}
