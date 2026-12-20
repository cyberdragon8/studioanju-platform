import type { Metadata } from "next";
import Link from "next/link";
import { SectionHeader } from "@/components/shell/page-header";
import { TourStudio, TourWatcher, type StudioTourRoom } from "@/components/tour/tour-studio";
import { TourViewerLoader } from "@/components/tour/tour-viewer-loader";
import { EmptyState, Panel } from "@/components/ui/panel";
import { loadProject } from "@/lib/projects/load";
import { RENDER_CAPTION } from "@/lib/renders/prompt";
import { standingPointFor } from "@/lib/tour/geometry";
import { loadTourView, loadTourWorkspace } from "@/lib/tour/queries";
import { photoTourReady } from "@/lib/tour/ready";
import { panoramaState } from "@/lib/tour/status";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Photo Tour" };

const linkButton = "inline-flex h-11 items-center rounded-lg bg-foreground px-5 text-sm font-medium text-background hover:opacity-90";

export default async function PhotoTourPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { ctx, project } = await loadProject(params);
  const header = <SectionHeader title="Photo Tour" intro="A 360 degree picture of each room, made from the floor plan and the chosen products, to walk through room by room." route="/projects/[projectId]/tour" />;

  if (!(await photoTourReady())) {
    return (
      <>
        {header}
        <EmptyState title="Photo Tour Is Not Switched On Yet">Photo Tour is being set up for your studio. It will appear here once it is ready.</EmptyState>
      </>
    );
  }

  const workspace = await loadTourWorkspace(ctx.studio.id, project.id);
  if (!workspace) {
    return (
      <>
        {header}
        <EmptyState title="Draw the Floor Plan First" action={<Link href={`/projects/${project.id}/plans`} className={linkButton}>Open Floor Plans</Link>}>
          A photo tour is built from the floor plan: its walls, doors and windows, and the furniture you place on it.
        </EmptyState>
      </>
    );
  }

  const rooms: StudioTourRoom[] = workspace.spaces.map(({ space, row, inputs, linked }) => {
    const chosen = row?.standX != null && row?.standY != null ? { x: row.standX, y: row.standY } : null;
    return {
      planRoomId: space.id,
      name: space.name,
      linked,
      products: inputs.items.length,
      state: panoramaState(row, inputs.key),
      imageSrc: row?.resultPathname ? `/api/tour/${row.id}/image?v=${row.version}` : null,
      pictureId: row?.resultPathname && row.status === "ready" ? row.id : null,
      error: row?.error ?? null,
      notes: row?.notes ?? "",
      chosen,
      stand: standingPointFor(space, chosen),
      costUsd: row?.costUsd != null ? Number(row.costUsd) : null,
    };
  });
  const view = await loadTourView(ctx.studio.id, project.id, (row) => `/api/tour/${row.id}/image?v=${row.version}`);
  const creating = rooms.some((r) => r.state === "creating");

  return (
    <>
      {creating ? <TourWatcher /> : null}
      {header}
      {workspace.plan.status !== "ready" ? (
        <p className="mb-5 max-w-3xl rounded-xl bg-brand/10 px-4 py-2.5 text-sm leading-relaxed">
          This plan has not been checked and saved yet, so the tour may not match the real space.{" "}
          <Link href={`/projects/${project.id}/plans/${workspace.plan.id}`} className="font-medium underline underline-offset-4">
            Check the Plan
          </Link>
        </p>
      ) : null}
      {view ? (
        <Panel title="Preview" className="rise mb-4" description="What the client sees in a presentation or their portal.">
          <TourViewerLoader view={view} caption={RENDER_CAPTION} />
        </Panel>
      ) : null}
      <TourStudio projectId={project.id} planId={workspace.plan.id} plans={workspace.plans} plan={workspace.plan.geometry} pieces={workspace.pieces} finishes={workspace.finishes} rooms={rooms} startPlanRoomId={workspace.tour?.startPlanRoomId ?? null} />
      <p className="mt-6 max-w-3xl text-[13px] leading-relaxed text-muted-foreground">
        Each room takes about a minute and is made in the background, so you can leave this page. Furniture you place on the plan is kept where you put it. Rooms without placed furniture are arranged the way a designer would. Doorway markers come from the doors on the plan.
      </p>
    </>
  );
}
