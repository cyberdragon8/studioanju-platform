import type { Metadata } from "next";
import { ProjectForm } from "@/components/projects/project-form";
import { SectionHeader } from "@/components/shell/page-header";
import { can } from "@/lib/auth/permissions";
import { projectFormValues } from "@/lib/projects/form-values";
import { loadProject } from "@/lib/projects/load";
import { listClients } from "@/lib/projects/queries";
import { ProjectTrendModeCard } from "@/components/trends/project-trend-mode";
import { getProjectTrendMode, getTrendSettings } from "@/lib/trends/queries";
import { trendsReady } from "@/lib/trends/ready";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Project Details" };

export default async function EditProjectPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { ctx, project } = await loadProject(params);
  const actor = { platformRole: ctx.user.platformRole, role: ctx.role };
  // The project's own trend choice shows only once Trends is set up (its migration run).
  const [clients, trends] = await Promise.all([
    listClients(ctx.studio.id),
    trendsReady().then(async (ready) => (ready ? { mode: await getProjectTrendMode(ctx.studio.id, project.id), settings: await getTrendSettings(ctx.studio.id) } : null)).catch(() => null),
  ]);
  const studioLine = trends
    ? trends.settings.useProducts || trends.settings.useFinishes
      ? "Your studio uses its approved Trend Brief when choosing products and finishes. Some clients want timeless rather than trendy."
      : "Your studio has trends switched off, so Studio Default uses none. Some clients want timeless rather than trendy."
    : "";
  return (
    <>
      <SectionHeader title="Details" intro="Everything here can be changed again at any time." route="/projects/[projectId]/edit" />
      <div className="rise">
        <ProjectForm
          projectId={project.id}
          clients={clients.map((c) => ({ id: c.id, name: c.name }))}
          canEditMargin={can(actor, "studio.manage_pricing_policy")}
          initial={projectFormValues(project)}
        />
      </div>
      {trends ? <ProjectTrendModeCard projectId={project.id} mode={trends.mode} canChange={can(actor, "studio.manage_team")} studioLine={studioLine} /> : null}
    </>
  );
}
