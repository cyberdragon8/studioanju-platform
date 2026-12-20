import type { Metadata } from "next";
import { BriefListingPrompt, ThePropertyCard } from "@/components/listings/the-property";
import { BriefEditor } from "@/components/projects/brief-editor";
import { SectionHeader } from "@/components/shell/page-header";
import { projectFormValues } from "@/lib/projects/form-values";
import { loadProject } from "@/lib/projects/load";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Brief" };

/** What the client wants, laid out to read, and changed in place: click any part to edit it. */
export default async function BriefPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { ctx, project } = await loadProject(params);
  return (
    <>
      <SectionHeader title="Brief" intro="What the client wants, the scope and the must haves. Click any part to change it." route="/projects/[projectId]/brief" />
      <BriefListingPrompt ctx={ctx} project={project} />
      <BriefEditor projectId={project.id} initial={projectFormValues(project)} />
      <div className="mt-6">
        <ThePropertyCard ctx={ctx} project={project} />
      </div>
    </>
  );
}
