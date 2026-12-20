import type { Metadata } from "next";
import Link from "next/link";
import { StageSteps } from "@/components/projects/stage-steps";
import { SectionHeader } from "@/components/shell/page-header";
import { secondAction } from "@/components/projects/workspace/ui";
import { Panel } from "@/components/ui/panel";
import { can } from "@/lib/auth/permissions";
import { formatPercent } from "@/lib/pricing/money";
import { deliveriesComplete } from "@/lib/projects/installation";
import { loadProject } from "@/lib/projects/load";
import { phaseFor } from "@/lib/projects/steps";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Project Settings" };

const sellPolicyText = (policy: string, adjustBps: number | null) =>
  policy === "markup" ? `Trade cost plus ${formatPercent(adjustBps ?? 0)}` : policy === "discount" ? `Retail less ${formatPercent(adjustBps ?? 0)}` : "Retail price";

/** The project's stage, and how its prices are worked out. The details themselves are changed under Details. */
export default async function ProjectSettingsPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { ctx, project } = await loadProject(params);
  const showCosts = can({ platformRole: ctx.user.platformRole, role: ctx.role }, "projects.view_costs");
  const base = `/projects/${project.id}`;
  const phase = phaseFor(project.stage, project.stage === "ordering" && (await deliveriesComplete(ctx.studio.id, project.id)));
  const facts = [
    { label: "Budget Includes GST", value: project.gstInclusive ? "Yes" : "No" },
    { label: "Client Prices", value: sellPolicyText(project.sellPolicy, project.sellAdjustBps) },
    ...(showCosts ? [{ label: "Target Margin", value: formatPercent(project.targetMarginBps) }] : []),
  ];

  return (
    <>
      <SectionHeader title="Settings" intro="Move the project to its next stage, and check how its prices are worked out." route="/projects/[projectId]/settings" />
      <div className="rise grid gap-5">
        <Panel title="Stage" description="The stage moves on by itself as work is done. Click a step to move it when it needs a nudge.">
          <div data-guide="project.stage-settings">
            <StageSteps key={phase} projectId={project.id} phase={phase} />
          </div>
        </Panel>
        <Panel
          title="Pricing"
          action={
            <Link href={`${base}/edit`} className={secondAction}>
              Change in Details
            </Link>
          }
        >
          <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-3">
            {facts.map((f) => (
              <div key={f.label}>
                <dt className="text-[13px] text-muted-foreground">{f.label}</dt>
                <dd className="mt-0.5 font-medium">{f.value}</dd>
              </div>
            ))}
          </dl>
        </Panel>
      </div>
    </>
  );
}
