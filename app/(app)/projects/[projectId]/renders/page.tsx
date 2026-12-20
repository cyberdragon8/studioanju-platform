import type { Metadata } from "next";
import Link from "next/link";
import { RenderStudio } from "@/components/renders/studio/render-studio";
import { SectionHeader } from "@/components/shell/page-header";
import { EmptyState } from "@/components/ui/panel";
import { loadProject } from "@/lib/projects/load";
import { loadRenderStudio } from "@/lib/renders/studio-data";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Renders" };

export default async function RendersPage({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: Promise<{ room?: string; photo?: string }> }) {
  const { ctx, project } = await loadProject(params);
  const [data, { room: requested, photo: requestedPhoto }] = await Promise.all([loadRenderStudio(ctx.studio.id, project.id), searchParams]);

  // The room to open on: the one asked for, else the room with the newest render, else the first room.
  const roomId = data.rooms.find((r) => r.id === requested)?.id ?? data.renders[0]?.roomId ?? data.rooms[0]?.id ?? "";
  // Arriving from a site photo (Make Render From This) starts from that photo.
  const photo = requestedPhoto ? data.rooms.find((r) => r.id === roomId)?.photos.find((p) => p.id === requestedPhoto) : undefined;

  // The studio is keyed on the address only, so a refresh after a new render keeps what the designer has chosen.
  return (
    <>
      <SectionHeader title="Renders" intro="Photoreal pictures of each room with the selected products and style." route="/projects/[projectId]/renders" />
      {data.rooms.length === 0 ? (
        <EmptyState title="Add the Rooms First" action={<Link href={`/projects/${project.id}/rooms`} className="inline-flex h-11 items-center rounded-lg bg-foreground px-5 text-sm font-medium text-background hover:opacity-90">Add Rooms</Link>}>
          A render is a picture of one room with its chosen products.
        </EmptyState>
      ) : (
        <RenderStudio key={`${requested ?? ""}:${requestedPhoto ?? ""}`} projectId={project.id} data={data} initialRoomId={roomId} initialStart={photo ? { start: photo.kind, startId: photo.id } : null} />
      )}
    </>
  );
}
