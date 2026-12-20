import type { Metadata } from "next";
import Link from "next/link";
import { secondAction } from "@/components/projects/workspace/ui";
import { SectionHeader } from "@/components/shell/page-header";
import { SampleLibrary } from "@/components/sourcing/sample-library";
import { loadProject } from "@/lib/projects/load";
import { loadSampleLibrary } from "@/lib/sourcing/sample-cards";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Samples With This Client" };

export default async function ProjectSamplesPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { ctx, project, client } = await loadProject(params);
  const library = await loadSampleLibrary(ctx.studio.id, { projectId: project.id });

  return (
    <>
      <SectionHeader
        title="Samples With This Client"
        intro={`The studio's sample library, filtered to samples checked out to ${client ? "this project's client" : "this project"} and not yet back. Check each one in when it returns. Every sample is in the full library.`}
        route="/projects/[projectId]/samples"
      >
        <Link href="/finishes/samples/library" className={secondAction}>
          See the Full Library
        </Link>
      </SectionHeader>
      <SampleLibrary samples={library.cards} projects={library.projects} finishes={library.finishes} today={library.today} projectId={project.id} />
    </>
  );
}
