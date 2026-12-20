import Link from "next/link";
import type { boardGroups } from "@/lib/dashboard/board";
import type { Tile } from "@/lib/dashboard/insights";
import { dayLabel } from "@/lib/dashboard/upcoming";
import { cn } from "@/lib/utils";
import { ProjectCards, StagesCard, tileTrend, type ProjectCardData, type StageBar } from "./cards";
import { DashCard, DashFigure, FigureRow, Quiet, QuietLink } from "./parts";

// Projects: every running project grouped by stage, with its client, next deadline, whether it will make its
// target date and who runs it. Above it, the project figures, projects by stage and the latest project cards.

type Board = ReturnType<typeof boardGroups>;

const dayFormat = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "short", timeZone: "UTC" });
const shortDate = (on: string) => dayFormat.format(new Date(`${on}T00:00:00Z`));

export function ProjectsSection({ board, tiles, completeThisYear, byStage, cards, today, seesCosts }: { board: Board; tiles: Tile[]; completeThisYear: number; byStage: StageBar[]; cards: ProjectCardData[]; today: string; seesCosts: boolean }) {
  const active = tiles.find((t) => t.key === "active");
  const waiting = tiles.find((t) => t.key === "waiting");
  const lateCount = board.groups.reduce((n, g) => n + g.rows.filter((r) => r.status === "late").length, 0);
  return (
    <div data-guide="dashboard.projects" className="grid gap-5">
      <DashCard title="Projects at a Glance" label="Project figures" action={seesCosts ? <QuietLink href="/reports/projects">Projects Report</QuietLink> : null}>
        <FigureRow label="Project figures" className="lg:grid-cols-4">
          {active ? (
            <DashFigure
              label={active.label}
              value={active.value}
              sub={active.sub}
              delta={active.delta}
              deltaKind={active.deltaKind}
              against={active.against}
              href={active.href}
              trend={tileTrend(active)}
            />
          ) : null}
          <DashFigure label="At Risk or Late" value={String(board.atRisk)} sub={board.atRisk ? `${lateCount} past the target date` : "All on track or without a target date"} subTone={board.atRisk ? "clay" : "sage"} />
          {waiting ? <DashFigure label={waiting.label} value={waiting.value} sub={waiting.sub} href={waiting.href} /> : null}
          <DashFigure label="Completed This Year" value={String(completeThisYear)} sub="Since the start of the financial year" />
        </FigureRow>
      </DashCard>

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <StagesCard byStage={byStage} completeThisYear={completeThisYear} seesCosts={seesCosts} />
        <ProjectCards projects={cards} />
      </div>

      <DashCard title="Projects in Progress" note={board.atRisk ? `${board.atRisk} at risk` : null} action={<QuietLink href="/projects">All Projects</QuietLink>}>
        {board.total ? (
          <>
            <dl aria-label="Projects at each stage" className="flex flex-wrap gap-x-7 gap-y-3 border-b border-border/60 px-5 py-4 sm:px-6">
              {board.groups.map((g) => (
                <div key={g.stage} className="min-w-0">
                  <dt className="text-xs text-muted-foreground">{g.label}</dt>
                  <dd className={cn("font-heading text-[1.5rem] leading-none", !g.rows.length && "text-muted-foreground/60")}>{g.rows.length}</dd>
                </div>
              ))}
            </dl>
            {/* Wide screens: one table, a heading row for each stage. */}
            <table className="hidden w-full text-sm md:table">
              <caption className="sr-only">Running projects by stage</caption>
              <thead>
                <tr className="text-left text-xs text-muted-foreground">
                  <th scope="col" className="px-6 py-2.5 font-medium">Project</th>
                  <th scope="col" className="px-3 py-2.5 font-medium">Client</th>
                  <th scope="col" className="px-3 py-2.5 font-medium">Next Deadline</th>
                  <th scope="col" className="px-3 py-2.5 font-medium">Target</th>
                  <th scope="col" className="px-6 py-2.5 font-medium">Designer</th>
                </tr>
              </thead>
              {board.groups
                .filter((g) => g.rows.length)
                .map((g) => (
                  <tbody key={g.stage} className="border-t border-border/60">
                    <tr>
                      <th scope="rowgroup" colSpan={5} className="bg-muted/50 px-6 py-2 text-left text-[0.8125rem] font-medium text-muted-foreground">
                        {g.label}, {g.rows.length}
                      </th>
                    </tr>
                    {g.rows.map((r) => (
                      <tr key={r.id} className="border-t border-border/40 align-top">
                        <th scope="row" className="px-6 py-3 text-left font-medium">
                          <Link href={`/projects/${r.id}`} className="underline-offset-4 hover:underline">
                            {r.name}
                          </Link>
                        </th>
                        <td className="px-3 py-3 text-muted-foreground">{r.clientName ?? "No Client"}</td>
                        <td className="px-3 py-3">
                          {r.deadline ? (
                            <>
                              <span>{dayLabel(r.deadline.on, today)}</span>
                              <span className="block max-w-[16rem] truncate text-xs text-muted-foreground">{r.deadline.what}</span>
                            </>
                          ) : (
                            <span className="text-muted-foreground">None Set</span>
                          )}
                        </td>
                        <td className={cn("px-3 py-3", r.attention ? "font-medium text-clay" : "text-muted-foreground")}>
                          {r.statusLabel}
                          {r.targetDate ? <span className="block text-xs font-normal text-muted-foreground">{shortDate(r.targetDate)}</span> : null}
                        </td>
                        <td className="px-6 py-3 text-muted-foreground">{r.designer ?? "Nobody Assigned"}</td>
                      </tr>
                    ))}
                  </tbody>
                ))}
            </table>
            {/* Phones: the same projects as a list under each stage. */}
            <div className="md:hidden">
              {board.groups
                .filter((g) => g.rows.length)
                .map((g) => (
                  <section key={g.stage} aria-label={`${g.label} projects`} className="border-t border-border/60 first:border-t-0">
                    <h3 className="bg-muted/35 px-5 py-2 font-sans text-xs font-semibold tracking-[0.12em] text-muted-foreground uppercase">
                      {g.label}, {g.rows.length}
                    </h3>
                    <ul className="divide-y divide-border/40">
                      {g.rows.map((r) => (
                        <li key={r.id} className="px-5 py-3 text-sm">
                          <Link href={`/projects/${r.id}`} className="inline-flex min-h-11 items-center font-medium underline-offset-4 hover:underline pointer-fine:min-h-0">
                            {r.name}
                          </Link>
                          <span className="block text-muted-foreground">{[r.clientName, r.designer].filter(Boolean).join(", ") || "No client yet"}</span>
                          <span className="block text-muted-foreground">
                            <span className={cn(r.attention && "font-medium text-clay")}>{r.statusLabel}</span>
                            {r.deadline ? `. Next: ${r.deadline.what}, ${dayLabel(r.deadline.on, today)}` : null}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
            </div>
          </>
        ) : (
          <Quiet>No projects are running. Start one with New Project.</Quiet>
        )}
      </DashCard>

    </div>
  );
}
