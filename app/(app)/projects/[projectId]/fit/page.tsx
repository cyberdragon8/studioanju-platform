import type { Metadata } from "next";
import Link from "next/link";
import { SectionHeader } from "@/components/shell/page-header";
import { AccessEditor, type AccessPointView } from "@/components/sourcing/access-editor";
import { FitPill } from "@/components/sourcing/fit-pill";
import { Panel, PanelList, PanelRow, Pill } from "@/components/ui/panel";
import { formatDimensions } from "@/lib/catalogue/search-query";
import { loadProject } from "@/lib/projects/load";
import { projectSchedule } from "@/lib/projects/workspace";
import { summariseFit } from "@/lib/sourcing/fit";
import { toFitNote } from "@/lib/sourcing/fit-notes";
import { listAccessPoints, loadFitChecker } from "@/lib/sourcing/queries";
import { projectPrefix } from "@/lib/storage";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Fit Check" };

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export default async function FitCheckPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { ctx, project } = await loadProject(params);
  const [schedule, points, checker] = await Promise.all([projectSchedule(ctx.studio.id, project.id), listAccessPoints(ctx.studio.id, project.id), loadFitChecker(ctx.studio.id, project.id)]);
  const views: AccessPointView[] = points.map((p) => ({ id: p.id, kind: p.kind, label: p.label, roomId: p.roomId, widthMm: p.widthMm, heightMm: p.heightMm, depthMm: p.depthMm, diagonalMm: p.diagonalMm, turnMm: p.turnMm, notes: p.notes, photos: p.photos.map((path) => path.slice(-12).replace(/[^a-zA-Z0-9]/g, "")), fromVisit: Boolean(p.siteVisitId) }));

  const rooms = schedule.rooms.map((room) => {
    const rows = room.slots.flatMap((slot) => {
      const chosen = slot.options.find((o) => o.selected);
      if (!chosen) return [];
      const result = checker.check(room.id, chosen);
      return [{ slot, chosen, result, note: toFitNote(result) }];
    });
    return { room, rows, summary: summariseFit(rows.map((r) => r.result)) };
  });
  const selected = rooms.reduce((n, r) => n + r.rows.length, 0);

  return (
    <>
      <SectionHeader title="Fit Check" intro="Will each selected piece get through the door? Record the openings on the way in, and every selection is checked against them." route="/projects/[projectId]/fit" />

      <Panel className="rise" title="Access Sizes" description="Measure the clear opening in millimetres. The way in covers the front door, halls, stairs and lifts every delivery passes. A room's own door and ceiling go under that room.">
        <AccessEditor projectId={project.id} uploadPrefix={projectPrefix(ctx.studio.id, project.id)} rooms={schedule.rooms.map((r) => ({ id: r.id, name: r.name }))} points={views} />
      </Panel>

      <h2 className="mt-8 text-xl">Fit Check by Room</h2>
      <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted-foreground">
        A piece is carried long end first and tilted where that helps. Tight means within 30 mm at the tightest opening. This is a guide: measure again on site for anything tight.
      </p>

      {!checker.recorded ? (
        <p className="mt-3 text-sm text-muted-foreground">Add at least one access size above and each selected product will be checked.</p>
      ) : !selected ? (
        <p className="mt-3 text-sm text-muted-foreground">
          Nothing is selected yet.{" "}
          <Link href={`/projects/${project.id}/schedule`} className="font-medium text-foreground underline underline-offset-4">
            Choose products on the Selections tab
          </Link>{" "}
          and they are checked here.
        </p>
      ) : null}

      <div className="mt-4 grid gap-4">
        {rooms
          .filter((r) => r.rows.length)
          .map(({ room, rows, summary }) => (
            <Panel
              key={room.id}
              as="div"
              title={room.name}
              flush
              action={
                checker.recorded ? (
                  <ul aria-label={`${room.name} fit summary`} className="flex flex-wrap items-center gap-x-4 gap-y-1">
                    {summary.willNotFit ? (
                      <li>
                        <Pill tone="warn">{summary.willNotFit} Will Not Fit</Pill>
                      </li>
                    ) : null}
                    {summary.tight ? (
                      <li>
                        <Pill tone="ochre">{summary.tight} Tight</Pill>
                      </li>
                    ) : null}
                    {summary.fits ? (
                      <li>
                        <Pill tone="good">
                          {summary.fits} {summary.fits === 1 ? "Fits" : "Fit"}
                        </Pill>
                      </li>
                    ) : null}
                    {summary.noSize ? (
                      <li>
                        <Pill>{summary.noSize} No Size on File</Pill>
                      </li>
                    ) : null}
                  </ul>
                ) : (
                  <span className="text-muted-foreground">{plural(rows.length, "selected product", "selected products")}</span>
                )
              }
            >
              <section aria-label={`${room.name} fit check`}>
                <PanelList>
                  {rows.map(({ slot, chosen, note }) => (
                    <PanelRow key={slot.id} className="items-start">
                      <div className="flex min-w-0 items-center gap-3">
                        {chosen.imageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element -- our stored copy of the product picture
                          <img src={chosen.imageUrl} alt="" referrerPolicy="no-referrer" loading="lazy" className="size-12 shrink-0 rounded-lg bg-muted object-cover ring-1 ring-foreground/10" />
                        ) : (
                          <span aria-hidden className="size-12 shrink-0 rounded-lg border border-dashed border-foreground/15 bg-background" />
                        )}
                        <div className="min-w-0">
                          <p className="text-sm font-medium">
                            {slot.name}
                            {slot.quantity > 1 ? <span className="font-normal text-muted-foreground"> × {slot.quantity}</span> : null}
                          </p>
                          <p className="text-[13px] text-muted-foreground">
                            <Link href={`/catalogue/${chosen.productId}`} className="underline-offset-4 hover:underline">
                              {chosen.productName}
                            </Link>
                            , {formatDimensions(chosen.widthMm, chosen.depthMm, chosen.heightMm) ?? "no size on file"}
                          </p>
                        </div>
                      </div>
                      {checker.recorded || note.status === "no_size" ? (
                        <div className="flex max-w-md flex-wrap items-center gap-x-3 gap-y-1 text-sm sm:justify-end sm:text-right">
                          <FitPill status={note.status} />
                          <span className="text-muted-foreground">{note.text}</span>
                        </div>
                      ) : null}
                    </PanelRow>
                  ))}
                </PanelList>
              </section>
            </Panel>
          ))}
      </div>
    </>
  );
}
