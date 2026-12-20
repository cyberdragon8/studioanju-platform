import type { Metadata } from "next";
import Link from "next/link";
import { NewRender, RenderCardActions, RenderWatcher } from "@/components/renders/render-forms";
import { imageCardHost } from "@/components/ui/image-card-actions";
import { SectionHeader } from "@/components/shell/page-header";
import { EmptyState, Panel } from "@/components/ui/panel";
import { formatTimestamp } from "@/lib/format";
import { listInspiration } from "@/lib/inspiration/queries";
import { listingsReady } from "@/lib/listings/ready";
import { listSitePhotos } from "@/lib/listings/store";
import { loadProject } from "@/lib/projects/load";
import { loadRoomJourneys } from "@/lib/projects/room-journey-data";
import { listRenders } from "@/lib/renders/generate";
import { RENDER_CAPTION } from "@/lib/renders/prompt";
import { loadSchedule } from "@/lib/selection/queries";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Renders" };

const baseText = { photo: "From a room photo", view: "From the 3D plan", none: "From a description" };

export default async function RendersPage({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: Promise<{ room?: string; photo?: string }> }) {
  const { ctx, project } = await loadProject(params);
  const [renders, schedule, inspiration, journeys, sitePhotos] = await Promise.all([
    listRenders(ctx.studio.id, project.id),
    loadSchedule(ctx.studio.id, project.id),
    listInspiration(ctx.studio.id, project.id),
    loadRoomJourneys(ctx.studio.id, project.id),
    listingsReady().then((ready) => (ready ? listSitePhotos(ctx.studio.id, project.id) : [])),
  ]);
  const { room: requested, photo: requestedPhoto } = await searchParams;
  const rooms = schedule.rooms.map((room) => ({
    id: room.id,
    name: room.name,
    selected: room.slots.filter((s) => s.options.some((o) => o.selected && o.available && !o.discontinued)).length,
    photos: [
      ...inspiration.filter((i) => i.source === "photo" && i.roomId === room.id).map((i, n) => ({ id: i.id, label: `Room Photo: ${i.title ?? `Photo ${n + 1}`}` })),
      ...sitePhotos.filter((p) => p.tag === "interior" && p.roomId === room.id).map((p, n) => ({ id: `site:${p.id}`, label: `Site Photo: ${p.caption ?? `${room.name} ${n + 1}`}` })),
    ],
    journey: journeys.get(room.id) ?? null,
  }));
  const defaultRoom = rooms.find((r) => r.id === requested)?.id ?? (rooms.length === 1 ? rooms[0].id : "");
  const generating = renders.some((r) => r.status === "generating");

  return (
    <>
      {generating ? <RenderWatcher /> : null}
      <SectionHeader title="Renders" intro="Photoreal pictures of each room with the selected products and style." route="/projects/[projectId]/renders" />

      {rooms.length === 0 ? (
        <EmptyState title="Add the Rooms First" action={<Link href={`/projects/${project.id}/rooms`} className="inline-flex h-11 items-center rounded-lg bg-foreground px-5 text-sm font-medium text-background hover:opacity-90">Add Rooms</Link>}>
          A render is a picture of one room with its chosen products.
        </EmptyState>
      ) : (
        <>
          <Panel title="Make a Render" className="rise" data-guide="renders.new">
            <NewRender
              projectId={project.id}
              rooms={rooms}
              defaultRoomId={defaultRoom}
              defaultBase={(() => {
                // From a site photo (site:id) or a room photo in Inspiration (its own id).
                const photos = rooms.find((r) => r.id === defaultRoom)?.photos ?? [];
                return photos.find((p) => p.id === `site:${requestedPhoto}` || p.id === requestedPhoto)?.id ?? "";
              })()}
            />
          </Panel>

          {rooms.map((room) => {
            const mine = renders.filter((r) => r.roomId === room.id);
            if (!mine.length) return null;
            return (
              <section key={room.id} aria-label={`${room.name} renders`} data-guide="renders.grid" className="rise mt-8">
                <h2 className="mb-3 text-base leading-tight">
                  {room.name} <span className="font-sans text-sm text-muted-foreground">({mine.length})</span>
                </h2>
                <ul className="grid grid-cols-2 gap-x-3 gap-y-5 lg:grid-cols-3 xl:grid-cols-4">
                  {mine.map((render, i) => (
                    <li key={render.id} className={imageCardHost}>
                      <Link href={`/projects/${project.id}/renders/${render.id}`} className="group block">
                        <span className="block overflow-hidden rounded-xl bg-muted ring-1 ring-foreground/10 transition-shadow duration-300 group-hover:shadow-[var(--shadow-lift)]">
                          {render.status === "ready" ? (
                            // eslint-disable-next-line @next/next/no-img-element -- private file served by our own route
                            <img src={`/api/renders/${render.id}/image`} alt={`Render of ${room.name}, version ${mine.length - i}`} loading="lazy" className="aspect-[4/3] w-full bg-muted object-cover transition-transform duration-700 group-hover:scale-[1.03]" />
                          ) : (
                            <span className={`flex aspect-[4/3] w-full items-center justify-center px-4 text-center text-[13px] ${render.status === "generating" ? "bg-[linear-gradient(135deg,#ebe7df,#d9d2c5)] text-foreground/80" : "bg-muted text-muted-foreground"}`}>{render.status === "generating" ? "Being made. This page updates by itself." : "Could not be made"}</span>
                          )}
                        </span>
                        <span className="mt-2 block text-sm font-medium group-hover:underline group-hover:underline-offset-4">Version {mine.length - i}</span>
                        <span className="block text-[13px] text-muted-foreground">
                          {render.editOfPathname ? "One item changed" : baseText[render.baseKind]}, {formatTimestamp(render.createdAt)}
                        </span>
                      </Link>
                      {render.status !== "generating" ? <RenderCardActions projectId={project.id} renderId={render.id} name={`${room.name} Render, Version ${mine.length - i}`} ready={render.status === "ready"} /> : null}
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
          {renders.some((r) => r.status === "ready") ? <p className="mt-8 max-w-3xl border-t border-foreground/10 pt-4 text-[13px] leading-relaxed text-muted-foreground">{RENDER_CAPTION}</p> : null}
        </>
      )}
    </>
  );
}
