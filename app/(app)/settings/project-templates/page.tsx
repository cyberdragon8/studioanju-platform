import { LayoutTemplate } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { PlanningDefaultsForm } from "@/components/planning/planning-defaults-form";
import { PageHeader } from "@/components/shell/page-header";
import { RemoveTemplate } from "@/components/tasks/template-editor";
import { EmptyState, Panel, PanelList, PanelRow } from "@/components/ui/panel";
import { requirePermission } from "@/lib/auth/session";
import { formatTimestamp } from "@/lib/format";
import { getPlanningSettings } from "@/lib/planning/server";
import { templateSummary } from "@/lib/tasks/templates";
import { listTemplates } from "@/lib/tasks/templates-server";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Project Templates" };

// The studio's project templates. Studio admins look after them. Anyone who runs projects can apply one.
export default async function ProjectTemplatesPage() {
  const ctx = await requirePermission("studio.manage_team");
  const [templates, planning] = await Promise.all([listTemplates(ctx.studio.id), getPlanningSettings(ctx.studio.id)]);
  return (
    <>
      <PageHeader title="Project Templates" intro="Named sets of phases and tasks to start a project from, with due dates worked out from the day the project starts." route="/settings/project-templates">
        <Link href="/settings/project-templates/new" className="inline-flex h-11 items-center rounded-md bg-foreground px-5 font-medium text-background transition-opacity hover:opacity-90 pointer-fine:h-10">
          New Template
        </Link>
      </PageHeader>

      {templates.length ? (
        <Panel className="rise" title="Your Templates" description="Choose one when creating a project, or later from the project's Tasks tab under Add From a Template." flush>
          <PanelList label="Project templates">
            {templates.map((t) => (
              <PanelRow key={t.id} className="items-start">
                <span className="min-w-0 flex-1 basis-64">
                  <span className="flex flex-wrap items-baseline gap-x-3">
                    <Link href={`/settings/project-templates/${t.id}`} className="inline-flex min-h-11 items-center font-medium underline-offset-4 hover:underline pointer-fine:min-h-0">
                      {t.name}
                    </Link>
                    {t.standard ? <span className="text-sm text-muted-foreground">Included With Studio Anju</span> : null}
                  </span>
                  {t.description ? <span className="block text-sm text-muted-foreground">{t.description}</span> : null}
                  <span className="block text-sm text-muted-foreground">
                    {templateSummary(t.content)}. Last changed {formatTimestamp(t.updatedAt)}.
                  </span>
                </span>
                <span className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
                  <Link href={`/settings/project-templates/${t.id}`} className="inline-flex min-h-11 items-center underline underline-offset-4 pointer-fine:min-h-0">
                    Edit<span className="sr-only"> {t.name}</span>
                  </Link>
                  <RemoveTemplate templateId={t.id} name={t.name} />
                </span>
              </PanelRow>
            ))}
          </PanelList>
        </Panel>
      ) : (
        <EmptyState
          icon={LayoutTemplate}
          title="No Templates Yet"
          action={
            <Link href="/settings/project-templates/new" className="inline-flex h-11 items-center rounded-md px-5 text-sm font-medium ring-1 ring-inset ring-foreground/15 hover:ring-foreground/35 pointer-fine:h-10">
              New Template
            </Link>
          }
        >
          Build one here, or open a project you were happy with and choose Save This Project&rsquo;s Tasks as a Template on its Tasks tab.
        </EmptyState>
      )}

      <Panel className="rise mt-6" title="Planning Defaults" description="Order by dates count back from each project's installation day by the supplier's lead time. Items from a supplier with no lead time use this one.">
        <PlanningDefaultsForm leadTimeDays={planning.defaultLeadTimeDays} />
      </Panel>
    </>
  );
}
