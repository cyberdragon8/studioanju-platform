import type { Metadata } from "next";
import Link from "next/link";
import { SectionHeader } from "@/components/shell/page-header";
import { BuildPanel, TourWatcher } from "@/components/tour/build-panel";
import { PlanChooser } from "@/components/tour/plan-chooser";
import { TourHero } from "@/components/tour/tour-hero";
import { TourOverview } from "@/components/tour/tour-overview";
import { EmptyState } from "@/components/ui/panel";
import { loadProject } from "@/lib/projects/load";
import { loadTourPage } from "@/lib/tour/page-data";
import { loadTourView } from "@/lib/tour/queries";
import { buildRunning, buildSummary, chooseMode, readinessChecks } from "@/lib/tour/readiness";
import { photoTourReady } from "@/lib/tour/ready";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Photo Tour" };

export default async function PhotoTourPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { ctx, project } = await loadProject(params);
  const header = <SectionHeader title="Photo Tour" intro="A 360 degree picture of each room, finished with the chosen products, for your client to walk through room by room." route="/projects/[projectId]/tour" />;

  if (!(await photoTourReady())) {
    return (
      <>
        {header}
        <EmptyState title="Photo Tour Is Not Switched On Yet">Photo Tour is being set up for your studio. It will appear here once it is ready.</EmptyState>
      </>
    );
  }

  const [data, view] = await Promise.all([loadTourPage(ctx.studio.id, project.id), loadTourView(ctx.studio.id, project.id, (row) => `/api/tour/${row.id}/image?v=${row.version}`, { products: true })]);
  const checks = readinessChecks(data.readiness);
  const create = buildSummary(data.readiness, chooseMode(data.readiness, "plan"));
  const running = buildRunning(data.build);
  const creating = data.rooms.some((r) => r.state === "creating");
  const photoRooms = data.readiness.sitePhotos.rooms;
  const photos = {
    rooms: photoRooms,
    ready: photoRooms > 0,
    note: photoRooms ? `Site photos for ${photoRooms === 1 ? "1 room" : `${photoRooms} rooms`} are ready to use.` : "No site photos sorted into rooms yet.",
  };

  const panel = (
    <BuildPanel
      projectId={project.id}
      checks={checks}
      create={create}
      photos={photos}
      build={data.build}
      running={running}
      rooms={data.rooms.map((r) => ({ key: r.key, name: r.name, stage: r.stage, state: r.state }))}
    />
  );
  // Once a room is made, the tour itself leads the page and Build Your Tour follows. Before then, the sample leads.
  const overview = data.rooms.length ? (
    <div className="mb-6">
      {data.plans.length > 1 && data.plan ? <PlanChooser projectId={project.id} planId={data.plan.id} plans={data.plans} disabled={running || creating} /> : null}
      <TourOverview
        projectId={project.id}
        view={view}
        map={data.map}
        rooms={data.rooms}
        presentations={data.presentations}
        plan={data.plan?.geometry ?? null}
        planId={data.plan?.id ?? null}
        startKey={data.tour?.startPlanRoomId ?? view?.startId ?? null}
        spentUsd={data.spentUsd}
        busy={running}
      />
    </div>
  ) : null;

  return (
    <>
      {running || creating ? <TourWatcher /> : null}
      {header}
      {data.plan && data.plan.status !== "ready" ? (
        <p className="mb-5 max-w-3xl rounded-xl bg-brand/10 px-4 py-2.5 text-sm leading-relaxed">
          This plan has not been checked and saved yet, so the tour may not match the real space.{" "}
          <Link href={`/projects/${project.id}/plans/${data.plan.id}`} className="font-medium underline underline-offset-4">
            Check the Plan
          </Link>
        </p>
      ) : null}
      {view ? overview : <TourHero />}
      {panel}
      {view ? null : overview}
      <p className="mt-6 max-w-3xl text-[13px] leading-relaxed text-muted-foreground">
        Each room takes about a minute and is made in the background, so you can leave this page. Furniture you place on the plan is kept where you put it. Rooms without placed furniture are arranged the way a designer would. Doorway arrows come from the doors on the plan.
      </p>
    </>
  );
}
