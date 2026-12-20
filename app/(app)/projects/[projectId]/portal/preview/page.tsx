import { Eye, Users } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ClientHome } from "@/components/portal/client-home";
import { SectionHeader } from "@/components/shell/page-header";
import { Panel } from "@/components/ui/panel";
import { cn } from "@/lib/utils";
import type { StudioContext } from "@/lib/auth/session";
import { loadProjectLogins } from "@/lib/portal/logins";
import { loadProject } from "@/lib/projects/load";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Preview as Client" };

/**
 * The client's portal home for this project, built with one client's own access, so it shows only what they are
 * allowed to see. Read only: nothing on it can be clicked, typed into or marked as read.
 */
export default async function PortalPreviewPage({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: Promise<{ as?: string }> }) {
  const [{ ctx, project }, { as }] = await Promise.all([loadProject(params), searchParams]);
  const people = (await loadProjectLogins(ctx.studio.id, project.id)).filter((p) => p.status.kind !== "removed");
  const person = people.find((p) => p.userId === as) ?? people[0] ?? null;
  const back = { href: `/projects/${project.id}/portal`, label: "Portal" };

  if (!person) {
    return (
      <>
        <SectionHeader title="Preview as Client" route="/projects/[projectId]/portal" back={back} />
        <Panel>
          <p className="flex items-center gap-2 text-[15px] text-muted-foreground">
            <Users aria-hidden className="size-4 shrink-0" strokeWidth={1.7} />
            Nobody can sign in to this project yet. Give someone access on the Portal page first.
          </p>
        </Panel>
      </>
    );
  }

  // The client's own view: their user, this studio and the client role, so every check treats them as the client.
  const asClient: StudioContext = { user: { id: person.userId, name: person.name, email: person.email, platformRole: null }, studio: ctx.studio, role: "client" };

  return (
    <>
      <SectionHeader title="Preview as Client" route="/projects/[projectId]/portal" back={back} />
      <div className="rise mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-muted/50 px-4 py-3 text-sm ring-1 ring-foreground/[0.06]">
        <p className="flex items-center gap-2">
          <Eye aria-hidden className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.8} />
          <span>
            What <span className="font-medium">{person.name}</span> sees for {project.name}. Read only, so nothing here can be clicked.
          </span>
        </p>
        {people.length > 1 ? (
          <nav aria-label="Preview as" className="flex flex-wrap items-center gap-2">
            {people.map((p) => (
              <Link
                key={p.userId}
                href={`/projects/${project.id}/portal/preview?as=${encodeURIComponent(p.userId)}`}
                aria-current={p.userId === person.userId ? "page" : undefined}
                className={cn("inline-flex h-8 items-center rounded-md px-3 text-[13px] font-medium ring-1 ring-inset transition-colors pointer-coarse:h-11", p.userId === person.userId ? "bg-foreground text-background ring-foreground" : "ring-foreground/15 hover:ring-foreground/35")}
              >
                {p.name}
              </Link>
            ))}
          </nav>
        ) : null}
      </div>
      <div inert className="rounded-2xl bg-background p-4 ring-1 ring-foreground/10 select-none sm:p-8" aria-label={`Preview of ${person.name}'s portal`} role="region">
        <ClientHome ctx={asClient} projectId={project.id} basePath={`/projects/${project.id}/portal/preview`} preview />
      </div>
    </>
  );
}
