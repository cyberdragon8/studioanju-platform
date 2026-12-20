import type { Metadata } from "next";
import Link from "next/link";
import { RoomFilter } from "@/components/projects/workspace/room-filter";
import { StyleProfileSummary } from "@/components/inspiration/style-profile-summary";
import { BoardEditor } from "@/components/moodboard/board-editor";
import { secondAction } from "@/components/projects/workspace/ui";
import { SectionHeader } from "@/components/shell/page-header";
import type { BoardImages } from "@/components/moodboard/board-view";
import { getShownStyleProfile } from "@/lib/inspiration/queries";
import { boardFor, loadBoardSources } from "@/lib/moodboards/queries";
import { loadProject } from "@/lib/projects/load";
import { listRooms } from "@/lib/projects/queries";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Moodboard" };

export default async function MoodboardPage({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: Promise<{ room?: string }> }) {
  const { ctx, project } = await loadProject(params);
  const rooms = await listRooms(ctx.studio.id, project.id);
  const requested = (await searchParams).room;
  const room = rooms.find((r) => r.id === requested) ?? null;
  const [sources, profile] = await Promise.all([
    loadBoardSources(ctx.studio.id, project.id, room?.id ?? null),
    // The same profile Inspiration shows: a room without its own falls back to the whole project's.
    getShownStyleProfile(ctx.studio.id, project.id, room?.id ?? null),
  ]);
  const title = room ? room.name : project.name;
  const board = await boardFor(ctx.studio.id, project.id, room?.id ?? null, title, sources);
  const back = `/projects/${project.id}/inspiration${room ? `?room=${room.id}` : ""}`;

  const images: BoardImages = {};
  for (const i of sources.images) images[i.id] = `/api/inspiration/${i.id}/image`;
  for (const p of sources.products) images[p.id] = p.image;
  // A picture placed earlier and since taken off the moodboard still shows to the studio, so it can be removed.
  for (const item of board.doc.items) if (item.kind === "inspiration" && item.refId && !(item.refId in images)) images[item.refId] = `/api/inspiration/${item.refId}/image`;

  const pdfHref = `/api/projects/${project.id}/moodboard-pdf${room ? `?room=${room.id}` : ""}`;

  return (
    <>
      <SectionHeader
        eyebrow="Moodboard"
        title={title}
        intro={room ? `The ${room.name} board. Arrange it here, then share it in a presentation.` : "The whole project on one board. Arrange it here, then share it in a presentation."}
        route="/projects/[projectId]/moodboard"
      >
        <Link href={back} className={secondAction}>
          Open Inspiration
        </Link>
      </SectionHeader>

      {rooms.length ? <RoomFilter className="-mt-1 mb-4" label="Board" value={room?.id ?? ""} rooms={rooms.map((r) => ({ id: r.id, name: r.name }))} /> : null}

      <section className="rise" aria-label="Arrange the moodboard" data-guide="moodboard.canvas">
        {/* Keyed by scope so switching rooms starts a fresh editor with its own history. */}
        <BoardEditor
          key={room?.id ?? "project"}
          projectId={project.id}
          roomId={room?.id ?? null}
          initial={board.doc}
          saved={board.saved}
          images={images}
          tray={{ images: sources.images, products: sources.products, palette: sources.palette }}
          pdfHref={pdfHref}
          boardName={`${title} moodboard`}
        />
      </section>

      {/* The look behind the board, read only. Inspiration owns the style profile, so it is changed there. */}
      <section id="style-profile" aria-label="Style profile" className="rise mt-6 rounded-2xl bg-card p-5 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] sm:p-6">
        <StyleProfileSummary content={profile.content} scopeName={room ? room.name : "Whole Project"} fromProject={profile.fromProject} changeHref={`${back}#style-profile`} />
      </section>
    </>
  );
}
