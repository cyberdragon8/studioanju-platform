import { MonitorSmartphone } from "lucide-react";
import { and, desc, eq } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { smallAction } from "@/components/projects/workspace/ui";
import { PresentationForm } from "@/components/presentations/builder";
import { SectionHeader } from "@/components/shell/page-header";
import { Panel, Pill } from "@/components/ui/panel";
import { db } from "@/lib/db";
import { presentations } from "@/lib/db/schema";
import { formatTimestamp } from "@/lib/format";
import { listMembers } from "@/lib/presentations/notify";
import { loadProject } from "@/lib/projects/load";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Presentations" };

export default async function PresentationsPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { ctx, project } = await loadProject(params);
  const [rows, members] = await Promise.all([
    db.select().from(presentations).where(and(eq(presentations.studioId, ctx.studio.id), eq(presentations.projectId, project.id))).orderBy(desc(presentations.createdAt)),
    listMembers(ctx.studio.id, project.id),
  ]);
  return (
    <>
      <SectionHeader title="Presentations" intro="Show clients the moodboard, renders and selections, and collect their comments and approvals." route="/projects/[projectId]/presentations" />
      <div className="rise grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <Panel title="All Presentations" data-guide="presentations.list" flush={rows.length > 0}>
          {rows.length ? (
            <ul aria-label="Presentations" className="divide-y divide-border/70">
              {rows.map((p) => {
                const live = p.status === "published" && p.publishedAt ? `Published ${formatTimestamp(p.publishedAt)}` : null;
                return (
                  <li key={p.id} className="relative flex flex-wrap items-baseline justify-between gap-x-6 gap-y-0.5 px-5 py-3 transition-colors hover:bg-muted/40">
                    <Link href={`/projects/${project.id}/presentations/${p.id}`} className="min-w-0 break-words text-[15px] font-medium after:absolute after:inset-0 after:content-['']">
                      {p.title}
                    </Link>
                    <span className="flex items-baseline gap-x-5">
                      <Pill tone={live ? "good" : "neutral"}>{live ?? "Draft, not visible to clients"}</Pill>
                      <span className="hidden text-[13px] text-muted-foreground sm:inline">Made {formatTimestamp(p.createdAt)}</span>
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-muted-foreground">No presentations yet. Name the first one under New Presentation.</p>
          )}
        </Panel>
        <div className="grid gap-4">
          <Panel title="New Presentation" data-guide="presentations.new">
            <PresentationForm projectId={project.id} presentationId={null} initial={{ title: "", intro: "" }} />
          </Panel>
          <Panel
            title="Who Can See This"
            description="People with portal access see every published presentation. They never see costs or margin."
            data-guide="presentations.access"
            action={
              <Link href={`/projects/${project.id}/portal`} className={smallAction}>
                <MonitorSmartphone aria-hidden />
                Manage on Portal
              </Link>
            }
          >
            {members.length ? (
              <ul aria-label="People who can see presentations" className="grid gap-1.5 text-[15px]">
                {members.map((m) => (
                  <li key={m.id} className="min-w-0 break-words">
                    <span className="font-medium">{m.name}</span> <span className="text-[13px] text-muted-foreground">{m.email}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground">
                Nobody yet. Give the client access on the{" "}
                <Link href={`/projects/${project.id}/portal`} className="font-medium text-foreground underline underline-offset-4">
                  Portal
                </Link>{" "}
                page.
              </p>
            )}
          </Panel>
        </div>
      </div>
    </>
  );
}
