import type { Metadata } from "next";
import { Check, Columns3, LayoutGrid } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { RoomJourneyStrip } from "@/components/projects/room-journey";
import { liveState, SchemeCard } from "@/components/schemes/scheme-card";
import { SchemeCompare } from "@/components/schemes/scheme-compare";
import { ProposeHero, SchemeProgressProvider, type SchemeReadiness } from "@/components/schemes/scheme-forms";
import { SectionHeader } from "@/components/shell/page-header";
import { Panel } from "@/components/ui/panel";
import { can } from "@/lib/auth/permissions";
import { formatTimestamp } from "@/lib/format";
import { loadProject } from "@/lib/projects/load";
import { getRoom } from "@/lib/projects/queries";
import { loadRoomJourneys } from "@/lib/projects/room-journey-data";
import { worthWatching } from "@/lib/schemes/compare";
import { listRoomSchemes, type SchemeView } from "@/lib/schemes/queries";
import { cn } from "@/lib/utils";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Room Schemes" };

function CardGrid({ schemes, budgetCents, gstInclusive, showCosts, label, "data-guide": guide }: { schemes: SchemeView[]; budgetCents: number | null; gstInclusive: boolean; showCosts: boolean; label: string; "data-guide"?: string }) {
  return (
    <section aria-label={label} data-guide={guide} className="grid gap-x-6 gap-y-6 md:grid-cols-2 xl:grid-cols-3">
      {schemes.map((scheme) => (
        <SchemeCard key={scheme.id} scheme={scheme} budgetCents={budgetCents} gstInclusive={gstInclusive} showCosts={showCosts} />
      ))}
    </section>
  );
}

export default async function RoomSchemesPage({ params, searchParams }: { params: Promise<{ projectId: string; roomId: string }>; searchParams: Promise<{ view?: string }> }) {
  const { ctx, project } = await loadProject(params);
  const { roomId } = await params;
  const room = z.uuid().safeParse(roomId).success ? await getRoom(ctx.studio.id, project.id, roomId) : null;
  if (!room) notFound();
  const compare = (await searchParams).view === "compare";
  // Trade cost and margin are shown only to people allowed to see them.
  const showCosts = can({ platformRole: ctx.user.platformRole, role: ctx.role }, "projects.view_costs");
  const [{ latest, chosen, earlier }, journeys] = await Promise.all([listRoomSchemes(ctx.studio.id, project.id, room.id), loadRoomJourneys(ctx.studio.id, project.id)]);
  const journey = journeys.get(room.id);
  // What makes good schemes, each with the step to fix it when it is missing.
  const readiness: SchemeReadiness = [
    { key: "inspiration", label: "Inspiration added", done: Boolean(journey?.steps.find((s) => s.key === "inspiration")?.done), fix: { label: "Add Inspiration", href: `/projects/${project.id}/inspiration?room=${room.id}` } },
    { key: "size", label: "Room size set", done: Boolean(room.lengthMm && room.widthMm), fix: { label: "Add Size", href: `/projects/${project.id}/rooms` } },
    { key: "budget", label: "Room budget set", done: room.budgetCents != null, fix: { label: "Add Budget", href: `/projects/${project.id}/rooms` } },
  ];

  // The page keeps an eye on the latest batch, and on any other scheme still being worked on.
  const everything = [...latest, ...(chosen ? [chosen] : []), ...earlier.flatMap((b) => b.schemes)];
  const watched = [...new Map(everything.filter((s) => s.batchId === latest[0]?.batchId || worthWatching(liveState(s))).map((s) => [s.id, { id: s.id, ...liveState(s) }])).values()];
  const base = `/projects/${project.id}/rooms/${room.id}/schemes`;
  const views = [
    { key: "cards", name: "Schemes", icon: LayoutGrid, href: base, active: !compare },
    { key: "compare", name: "Compare Side by Side", icon: Columns3, href: `${base}?view=compare`, active: compare },
  ];

  return (
    <SchemeProgressProvider projectId={project.id} schemes={watched}>
      <SectionHeader
        back={{ href: `/projects/${project.id}/schemes`, label: "All Schemes" }}
        title={`${room.name} Schemes`}
        intro="Three complete ways to furnish this room, drawn from the project's inspiration and made only of products your suppliers have for sale. Each shows its real products first. Choose one, then fine tune it."
        route="/projects/[projectId]/rooms/[roomId]/schemes"
      />
      {journey ? <RoomJourneyStrip journey={journey} showName={false} className="rise -mt-2 mb-6" /> : null}

      {chosen ? (
        <p className="rise -mt-2 mb-8 flex max-w-3xl items-start gap-3 rounded-2xl bg-sage/10 px-5 py-4 text-[15px] leading-relaxed">
          <span aria-hidden className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg bg-sage/15 text-sage">
            <Check className="size-4" strokeWidth={2.6} />
          </span>
          <span>
          The chosen scheme is{" "}
          <Link href={`/projects/${project.id}/schemes/${chosen.id}`} className="font-medium underline underline-offset-4">
            {chosen.name}
          </Link>
          , from an earlier proposal. Its products are on the{" "}
          <Link href={`/projects/${project.id}/schedule`} className="underline underline-offset-4">
            Selections page
          </Link>
          .
          </span>
        </p>
      ) : null}

      {latest.length ? (
        <>
          <nav aria-label="Show schemes as" className="rise -mt-4 mb-8 w-fit max-w-full overflow-x-auto rounded-lg bg-card p-1 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
            <div className="flex w-max gap-1">
              {views.map((v) => (
                <Link
                  key={v.key}
                  href={v.href}
                  aria-current={v.active ? "page" : undefined}
                  className={cn("inline-flex h-11 items-center gap-2 whitespace-nowrap rounded-md px-4 text-sm transition-colors pointer-fine:h-10", v.active ? "bg-foreground font-medium text-background" : "text-muted-foreground hover:bg-muted hover:text-foreground")}
                >
                  <v.icon aria-hidden className="size-4" strokeWidth={1.7} />
                  {v.name}
                </Link>
              ))}
            </div>
          </nav>
          {compare ? (
            <SchemeCompare schemes={latest} budgetCents={room.budgetCents} gstInclusive={project.gstInclusive} showCosts={showCosts} />
          ) : (
            <CardGrid label="Proposed schemes" data-guide="schemes.options" schemes={latest} budgetCents={room.budgetCents} gstInclusive={project.gstInclusive} showCosts={showCosts} />
          )}
        </>
      ) : null}

      <div className={latest.length ? "mt-10" : undefined}>
        <ProposeHero projectId={project.id} roomId={room.id} roomName={room.name} readiness={readiness} again={latest.length > 0} />
      </div>

      {earlier.length ? (
        <Panel className="mt-6" flush title="Earlier Proposals" description="Every earlier batch for this room, newest first. Open one to see its schemes. You can still choose any of them.">
          <ul aria-label="Earlier proposals" className="divide-y divide-border/70">
            {earlier.map((batch) => (
              <li key={batch.batchId}>
                <details className="group">
                  <summary className="flex cursor-pointer list-none flex-wrap items-baseline justify-between gap-x-6 gap-y-1 px-6 py-4 hover:bg-muted/40 sm:px-8 [&::-webkit-details-marker]:hidden">
                    <span className="min-w-0">
                      <span className="block font-medium">{batch.schemes.map((s) => s.name).join(", ")}</span>
                      <span className="block text-sm text-muted-foreground">{batch.direction ? `Steered by: ${batch.direction}` : "No steer given"}</span>
                    </span>
                    <span className="text-sm text-muted-foreground">
                      {formatTimestamp(batch.createdAt)}
                      <span className="ml-3 font-medium text-foreground underline underline-offset-4 group-open:hidden">Show</span>
                      <span className="ml-3 hidden font-medium text-foreground underline underline-offset-4 group-open:inline">Hide</span>
                    </span>
                  </summary>
                  <div className="px-6 pb-8 pt-2 sm:px-8">
                    <CardGrid label={`Proposed ${formatTimestamp(batch.createdAt)}`} schemes={batch.schemes} budgetCents={room.budgetCents} gstInclusive={project.gstInclusive} showCosts={showCosts} />
                  </div>
                </details>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}
    </SchemeProgressProvider>
  );
}
