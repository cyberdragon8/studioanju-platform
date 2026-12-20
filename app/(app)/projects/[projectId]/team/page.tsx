import { ArrowRight } from "lucide-react";
import { and, asc, eq, isNotNull } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { DesignerPicker } from "@/components/projects/workspace/designer-picker";
import { SectionHeader } from "@/components/shell/page-header";
import { emptyLine, quiet, smallAction, textAction } from "@/components/projects/workspace/ui";
import { Panel, PanelList, PanelRow } from "@/components/ui/panel";
import { db } from "@/lib/db";
import { projectTasks, users } from "@/lib/db/schema";
import { listDesigners } from "@/lib/projects/designers";
import { loadProject } from "@/lib/projects/load";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Team" };

/** The designer in charge, and the studio people with tasks on the project. */
export default async function TeamPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { ctx, project } = await loadProject(params);
  const base = `/projects/${project.id}`;
  const [designers, owners] = await Promise.all([
    listDesigners(ctx.studio.id),
    db
      .select({ id: users.id, name: users.name, done: projectTasks.done })
      .from(projectTasks)
      .innerJoin(users, eq(projectTasks.ownerUserId, users.id))
      .where(and(eq(projectTasks.studioId, ctx.studio.id), eq(projectTasks.projectId, project.id), isNotNull(projectTasks.ownerUserId)))
      .orderBy(asc(users.name)),
  ]);
  const people = [...new Map(owners.map((o) => [o.id, { id: o.id, name: o.name, open: owners.filter((x) => x.id === o.id && !x.done).length }])).values()];

  return (
    <>
      <SectionHeader title="Team" intro="Who is in charge of this project, and who else has work on it." route="/projects/[projectId]/team" />
      <div className="rise grid items-start gap-5 lg:grid-cols-2">
        <Panel title="Designer in Charge" description="They see this project first on their dashboard, and get its reminders.">
          <DesignerPicker projectId={project.id} value={project.assignedTo} designers={designers} />
        </Panel>
        <Panel
          title="People With Tasks"
          action={
            <Link href={`${base}/tasks`} className={smallAction}>
              <ArrowRight aria-hidden />
              Open Tasks
            </Link>
          }
          flush={people.length > 0}
        >
          {people.length ? (
            <PanelList label="People with tasks on this project">
              {people.map((p) => (
                <PanelRow key={p.id}>
                  <span className="font-medium">{p.name}</span>
                  <span className={quiet}>{p.open === 0 ? "All done" : p.open === 1 ? "1 open task" : `${p.open} open tasks`}</span>
                </PanelRow>
              ))}
            </PanelList>
          ) : (
            <p className={emptyLine}>Nobody has a task on this project yet.</p>
          )}
        </Panel>
      </div>
      <p className="mt-6 text-sm text-muted-foreground">
        To add someone to the studio or change what they can do, go to{" "}
        <Link href="/settings/team" className={textAction}>
          Team Settings
        </Link>
        .
      </p>
    </>
  );
}
