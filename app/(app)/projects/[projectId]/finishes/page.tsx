import type { Metadata } from "next";
import Link from "next/link";
import { ProjectFinishes } from "@/components/finishes/project-finishes";
import { secondAction } from "@/components/projects/workspace/ui";
import { SectionHeader } from "@/components/shell/page-header";
import { Panel } from "@/components/ui/panel";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { styleProfiles } from "@/lib/db/schema";
import { listFinishes, listProjectFinishes } from "@/lib/finishes/queries";
import type { FinishStyle } from "@/lib/finishes/suggest";
import { loadProject } from "@/lib/projects/load";
import { listRooms } from "@/lib/projects/queries";
import { trendContextFor } from "@/lib/trends/queries";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Finishes" };

export default async function ProjectFinishesPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { ctx, project } = await loadProject(params);
  const [rooms, items, library, profiles, trend] = await Promise.all([
    listRooms(ctx.studio.id, project.id),
    listProjectFinishes(ctx.studio.id, project.id),
    listFinishes(ctx.studio.id),
    db.select({ roomId: styleProfiles.roomId, content: styleProfiles.content }).from(styleProfiles).where(and(eq(styleProfiles.studioId, ctx.studio.id), eq(styleProfiles.projectId, project.id))),
    // The approved Trend Brief only when trends are switched on for finishes on this project; otherwise null.
    trendContextFor(ctx.studio.id, project.id, "finishes"),
  ]);
  // Each room's style for the finish suggestions: its own profile, else the project's.
  const toStyle = (c: (typeof profiles)[number]["content"]): FinishStyle => ({ palette: c.palette ?? [], materials: c.materials ?? [], keywords: c.keywords ?? [], avoid: c.avoid ?? [] });
  const projectStyle = profiles.find((p) => p.roomId === null);
  const styles: Record<string, FinishStyle> = Object.fromEntries(profiles.map((p) => [p.roomId ?? "", toStyle(p.content)]));
  if (projectStyle) for (const r of rooms) styles[r.id] ??= toStyle(projectStyle.content);
  const approved = items.filter((f) => f.status === "approved").length;

  return (
    <>
      <SectionHeader title="Finishes" intro="Paints, tiles, floors and fabrics for each room, chosen from your finish library." route="/projects/[projectId]/finishes">
        <Link href="/finishes" className={secondAction}>
          Open Library
        </Link>
      </SectionHeader>
      <Panel
        id="finishes"
        className="rise"
        title="Finishes by Room"
        description={items.length ? `${items.length} ${items.length === 1 ? "finish" : "finishes"} chosen, ${approved} approved.` : "Nothing chosen yet. Add a finish to a room from the library."}
      >
        <ProjectFinishes
          projectId={project.id}
          rooms={rooms.map((r) => ({ id: r.id, name: r.name }))}
          items={items}
          library={library.map((f) => ({ id: f.id, kind: f.kind, name: f.name, brand: f.brand, code: f.code, colourHex: f.colourHex, finish: f.finish, tags: f.tags, imageSrc: f.imageSrc }))}
          styles={styles}
          trend={trend}
        />
      </Panel>
    </>
  );
}
