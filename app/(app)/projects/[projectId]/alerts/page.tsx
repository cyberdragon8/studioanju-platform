import { Tag } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { secondAction } from "@/components/projects/workspace/ui";
import { SectionHeader } from "@/components/shell/page-header";
import { AlertList } from "@/components/sourcing/alert-list";
import { EmptyState } from "@/components/ui/panel";
import { can } from "@/lib/auth/permissions";
import { loadProject } from "@/lib/projects/load";
import { toAlertCard } from "@/lib/sourcing/alert-cards";
import { listAlerts } from "@/lib/sourcing/alerts-server";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Price and Stock Alerts" };

export default async function ProjectAlertsPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { ctx, project } = await loadProject(params);
  const showCosts = can({ platformRole: ctx.user.platformRole, role: ctx.role }, "projects.view_costs");
  const [open, settled] = await Promise.all([listAlerts(ctx.studio.id, { projectId: project.id, status: "open" }), listAlerts(ctx.studio.id, { projectId: project.id, status: "settled", limit: 30 })]);

  return (
    <>
      <SectionHeader title="Price and Stock Alerts" intro="Selected products whose price or stock changed since they were chosen. Items already ordered are left alone." route="/projects/[projectId]/alerts">
        <Link href="/catalogue/alerts" className={secondAction}>
          All Projects
        </Link>
      </SectionHeader>

      {open.length ? (
        <AlertList alerts={open.map((a) => toAlertCard(a, showCosts))} showProject={false} label="Open alerts" />
      ) : (
        <EmptyState icon={Tag} title="No Open Alerts">
          Nothing selected on this project has changed since the last supplier import.
        </EmptyState>
      )}

      {settled.length ? (
        <section className="mt-6">
          <h2 className="mb-3 text-base">Dealt With</h2>
          <AlertList alerts={settled.map((a) => toAlertCard(a, showCosts))} showProject={false} label="Alerts dealt with" />
        </section>
      ) : null}
    </>
  );
}
