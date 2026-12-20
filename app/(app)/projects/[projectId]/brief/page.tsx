import type { Metadata } from "next";
import { ThePropertyCard } from "@/components/listings/the-property";
import { BriefRoomsCard, BriefStyleCard, styleHasContent } from "@/components/projects/brief-cards";
import { BriefEditor } from "@/components/projects/brief-editor";
import { SectionHeader } from "@/components/shell/page-header";
import { getShownStyleProfile } from "@/lib/inspiration/queries";
import { projectFormValues } from "@/lib/projects/form-values";
import { loadProject } from "@/lib/projects/load";
import { listRooms } from "@/lib/projects/queries";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Brief" };

/**
 * What the client wants, laid out to read, and changed in place: The Home across the top, then the design brief,
 * style and rooms on the left and the scope and must haves on the right.
 */
export default async function BriefPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { ctx, project } = await loadProject(params);
  // Neither card stops the page loading.
  const [style, rooms] = await Promise.all([getShownStyleProfile(ctx.studio.id, project.id, null).catch(() => null), listRooms(ctx.studio.id, project.id).catch(() => [])]);
  const content = style?.content ?? null;
  return (
    <>
      <SectionHeader title="Brief" intro="What the client wants, the scope and the must haves. Click any part to change it." route="/projects/[projectId]/brief" />
      <div className="grid gap-5">
        <ThePropertyCard ctx={ctx} project={project} />
        <BriefEditor
          projectId={project.id}
          initial={projectFormValues(project)}
          style={content && styleHasContent(content) ? <BriefStyleCard projectId={project.id} content={content} /> : null}
          rooms={<BriefRoomsCard projectId={project.id} rooms={rooms} />}
        />
      </div>
    </>
  );
}
