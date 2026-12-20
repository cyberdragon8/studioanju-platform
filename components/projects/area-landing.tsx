import Link from "next/link";
import { notFound } from "next/navigation";
import { ProjectIcon, type ProjectGroup } from "@/components/projects/workspace/project-chrome";
import { SectionHeader } from "@/components/shell/page-header";
import { can } from "@/lib/auth/permissions";
import { listInspiration } from "@/lib/inspiration/queries";
import { loadProject } from "@/lib/projects/load";
import { pageSections } from "@/lib/projects/navigation";
import { loadProjectNavigation } from "@/lib/projects/navigation-data";
import { listRenders } from "@/lib/renders/generate";
import { cn } from "@/lib/utils";

const intros: Record<string, string> = {
  design: "Everything for how the rooms will look, from the brief to the fit check.",
  client: "What the client sees, approves and signs, and how you talk with them.",
  delivery: "Orders, price alerts, deliveries, the calendar and site visits.",
  budget: "The budget, invoices, changes to scope and time.",
  project: "The project's details, tasks, imports, team and activity.",
};

/** Small live pictures for some pages: the latest render and the latest inspiration. Extras: never block the page. */
async function thumbnails(studioId: string, projectId: string, area: string): Promise<Record<string, string>> {
  if (area !== "design") return {};
  const [renders, pictures] = await Promise.all([listRenders(studioId, projectId).catch(() => []), listInspiration(studioId, projectId).catch(() => [])]);
  const render = renders.find((r) => r.status === "ready");
  const picture = pictures.find((p) => p.status !== "failed");
  return { ...(render ? { renders: `/api/renders/${render.id}/image` } : {}), ...(picture ? { inspiration: `/api/inspiration/${picture.id}/image` } : {}) };
}

/**
 * An area's own page, such as Design: every page in the area as a large tile with a picture, its name and one line
 * in colour on where it is up to, such as "54 of 66 items chosen". Tiles sit in the area's small sets, such as The Look, each
 * under its name. Reached by choosing the area's name in the project menu.
 */
export async function AreaLanding({ params, area }: { params: Promise<{ projectId: string }>; area: string }) {
  const { ctx, project } = await loadProject(params);
  const showCosts = can({ platformRole: ctx.user.platformRole, role: ctx.role }, "projects.view_costs");
  const [groups, thumbs] = await Promise.all([loadProjectNavigation(ctx.studio.id, ctx.user.id, project.id, project.gstInclusive, showCosts), thumbnails(ctx.studio.id, project.id, area)]);
  const group: ProjectGroup | undefined = groups.find((g) => g.key === area);
  if (!group) notFound();

  return (
    <>
      <SectionHeader title={group.label} intro={intros[area]} route={`/projects/[projectId]/${group.match[0]}`} />
      <div data-guide="project.area" className="rise grid gap-8">
        {pageSections(group.pages).map((set) => (
          <section key={set.name ?? "pages"} aria-label={set.name ?? `${group.label} pages`}>
            {set.name ? <h2 className="mb-3 text-[13px] font-medium tracking-wide text-muted-foreground">{set.name}</h2> : null}
            <ul aria-label={set.name ? `${group.label}: ${set.name}` : `${group.label} pages`} className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
              {set.pages.map((page) => (
                <li key={page.key}>
                  <Link href={page.href} className="group flex h-full flex-col overflow-hidden rounded-xl bg-card shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.07] transition-shadow hover:shadow-[var(--shadow-lift)] focus-visible:ring-2 focus-visible:ring-ring/60 outline-none">
                    <span aria-hidden className="flex aspect-[16/9] items-center justify-center overflow-hidden bg-muted/60">
                      {thumbs[page.key] ? (
                        // eslint-disable-next-line @next/next/no-img-element -- private file served by our own route
                        <img src={thumbs[page.key]} alt="" loading="lazy" className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]" />
                      ) : (
                        <span className="flex size-14 items-center justify-center rounded-2xl bg-card text-foreground/70 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
                          <ProjectIcon name={page.icon} className="size-6" />
                        </span>
                      )}
                    </span>
                    <span className="flex flex-1 flex-col gap-0.5 p-4">
                      <span className="text-[15px] font-semibold">{page.label}</span>
                      {page.countShort ? (
                        <span title={page.countHint} className="text-[13px] font-medium text-clay">
                          <span aria-hidden>{page.countShort}</span>
                          <span className="sr-only">{page.countText}</span>
                        </span>
                      ) : page.clearText ? (
                        <span title={page.countHint} className={cn("text-[13px] font-medium text-sage")}>{page.clearText}</span>
                      ) : null}
                      <span className="text-[13px] leading-snug text-muted-foreground">{page.description}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}
