import { X } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { TourViewerLoader } from "@/components/tour/tour-viewer-loader";
import { loadProject } from "@/lib/projects/load";
import { RENDER_CAPTION } from "@/lib/renders/prompt";
import { loadTourView } from "@/lib/tour/queries";
import { photoTourReady } from "@/lib/tour/ready";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Photo Tour Preview" };

// Preview as Client: the tour filling the screen, exactly as the client walks it in a presentation or their portal,
// with Next and Previous Room, the small plan, doorway arrows and each product's label and price.
export default async function PhotoTourPreviewPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { ctx, project } = await loadProject(params);
  if (!(await photoTourReady())) notFound();
  const view = await loadTourView(ctx.studio.id, project.id, (row) => `/api/tour/${row.id}/image?v=${row.version}`, { products: true });
  if (!view) notFound();
  return (
    <div className="fixed inset-0 z-[60] bg-[#161412]" data-guide="tour.preview">
      <h1 className="sr-only">Photo Tour Preview, {project.name}</h1>
      <TourViewerLoader view={view} caption={RENDER_CAPTION} height="fill" className="rounded-none ring-0" />
      <Link
        href={`/projects/${project.id}/tour`}
        className="absolute top-[4.25rem] left-1/2 inline-flex h-11 -translate-x-1/2 items-center gap-2 rounded-full bg-white/90 px-5 text-sm font-medium text-[#1f1c19] shadow-lg backdrop-blur-md hover:bg-white sm:top-4"
      >
        <X aria-hidden className="size-4" />
        Exit Preview
      </Link>
    </div>
  );
}
