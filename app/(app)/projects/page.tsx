import type { Metadata } from "next";
import { FolderKanban, Plus } from "lucide-react";
import Link from "next/link";
import { ProjectCard } from "@/components/projects/project-card";
import { PageHeader } from "@/components/shell/page-header";
import { EmptyState } from "@/components/ui/panel";
import { requirePermission } from "@/lib/auth/session";
import { formatTimestamp } from "@/lib/format";
import { projectCovers } from "@/lib/projects/covers";
import { listDesigners } from "@/lib/projects/designers";
import { installingIds } from "@/lib/projects/installation";
import { listProjects } from "@/lib/projects/queries";
import { phaseFor, phaseFromParam, phaseLabel } from "@/lib/projects/steps";
import { cn } from "@/lib/utils";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/shell/page-skeleton";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Projects" };

async function ProjectsPage({ searchParams }: PageProps<"/projects">) {
  const ctx = await requirePermission("projects.manage");
  const [all, designers, query] = await Promise.all([listProjects(ctx.studio.id), listDesigners(ctx.studio.id), searchParams]);
  // Filter by the designer in charge: "me", "none" for unassigned, or one person's id.
  const picked = typeof query.designer === "string" ? query.designer : "";
  const who = picked === "me" ? ctx.user.id : picked;
  const byDesigner = !who ? all : who === "none" ? all.filter((r) => !r.project.assignedTo) : all.filter((r) => r.project.assignedTo === who);
  // Filter by one of the six steps, such as ?stage=design from the dashboard. Old links naming a stored stage still work.
  const step = phaseFromParam(query.stage);
  // Covers are read for every project alongside the installation check, rather than after it, to save a round of reads.
  const [arrived, covers] = await Promise.all([installingIds(ctx.studio.id, all.map((r) => r.project)), projectCovers(ctx.studio.id, all.map((r) => r.project.id))]);
  const rows = step ? byDesigner.filter((r) => phaseFor(r.project.stage, arrived.has(r.project.id)) === step) : byDesigner;
  const names = new Map(designers.map((d) => [d.id, d.name]));
  const filters = [
    { key: "", label: "All", count: all.length },
    { key: "me", label: "Mine", count: all.filter((r) => r.project.assignedTo === ctx.user.id).length },
    ...designers.filter((d) => d.id !== ctx.user.id).map((d) => ({ key: d.id, label: d.name, count: all.filter((r) => r.project.assignedTo === d.id).length })),
    { key: "none", label: "Unassigned", count: all.filter((r) => !r.project.assignedTo).length },
  ].filter((f) => f.key === "" || f.key === "me" || f.count > 0);

  return (
    <>
      <PageHeader title="Projects" intro="Every job your studio is working on, newest activity first." route="/projects">
        <Link href="/projects/new" className="inline-flex h-10 items-center gap-2 rounded-md bg-primary px-5 font-medium text-primary-foreground">
          <Plus aria-hidden className="size-4" />
          New Project
        </Link>
      </PageHeader>
      {all.length > 0 ? (
        <nav aria-label="Filter by designer" className="rise mb-6 flex flex-wrap gap-2">
          {filters.map((f) => (
            <Link
              key={f.key || "all"}
              href={f.key ? `/projects?designer=${f.key}${step ? `&stage=${step}` : ""}` : step ? `/projects?stage=${step}` : "/projects"}
              aria-current={picked === f.key ? "page" : undefined}
              className={cn(
                "inline-flex h-9 items-center gap-2 rounded-md px-4 text-sm font-medium ring-1 ring-inset transition-colors pointer-coarse:h-11",
                picked === f.key ? "bg-foreground text-background ring-foreground" : "ring-foreground/15 hover:bg-muted",
              )}
            >
              {f.label}
              <span className={picked === f.key ? "text-background/70" : "text-muted-foreground"}>{f.count}</span>
            </Link>
          ))}
        </nav>
      ) : null}
      {step ? (
        <p data-guide="projects.stage-filter" className="rise -mt-3 mb-5 text-sm text-muted-foreground">
          Showing projects at {phaseLabel(step)}.{" "}
          <Link href={picked ? `/projects?designer=${picked}` : "/projects"} className="font-medium text-foreground underline underline-offset-4">
            Show Every Stage
          </Link>
        </p>
      ) : null}
      {all.length > 0 && rows.length === 0 ? <p className="rise text-sm text-muted-foreground">{step ? `No projects at ${phaseLabel(step)} for this designer.` : "No projects for this designer yet."}</p> : null}
      {all.length === 0 ? (
        <EmptyState
          icon={FolderKanban}
          title="Start Your First Project"
          action={
            <Link href="/projects/new" className="inline-flex h-10 items-center gap-2 rounded-md bg-primary px-5 font-medium text-primary-foreground">
              <Plus aria-hidden className="size-4" />
              New Project
            </Link>
          }
        >
          Upload a client proposal or specification and the details are drafted for you, or enter them yourself.
        </EmptyState>
      ) : (
        <ul aria-label="Projects" className="rise grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {rows.map(({ project, clientName }) => (
            <li key={project.id}>
              <ProjectCard
                p={{
                  id: project.id,
                  name: project.name,
                  clientName,
                  stage: project.stage,
                  arrived: arrived.has(project.id),
                  budgetCents: project.budgetCents,
                  rooms: covers.get(project.id)?.rooms ?? 0,
                  cover: covers.get(project.id)?.cover ?? null,
                  updated: [formatTimestamp(project.updatedAt), project.assignedTo ? names.get(project.assignedTo) : null].filter(Boolean).join(", "),
                }}
              />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

// The screen's shape shows at once, in the side menu's frame, while its data loads.
export default function Page(props: Parameters<typeof ProjectsPage>[0]) {
  return (
    <Suspense fallback={<PageSkeleton body="cards" />}>
      <ProjectsPage {...props} />
    </Suspense>
  );
}
