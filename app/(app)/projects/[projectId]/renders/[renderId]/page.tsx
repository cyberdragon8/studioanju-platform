import type { Metadata } from "next";
import { Download } from "lucide-react";
import { notFound } from "next/navigation";
import { z } from "zod";
import { Lightbox } from "@/components/renders/lightbox";
import { ChangeOneItem, DeleteRender, NewVersion, RenderWatcher } from "@/components/renders/render-forms";
import { ShopThisPhoto, UseAsInspiration } from "@/components/pictures/shop-this-photo";
import { SectionHeader } from "@/components/shell/page-header";
import { DangerZone, Panel } from "@/components/ui/panel";
import { formatTimestamp } from "@/lib/format";
import { loadProject } from "@/lib/projects/load";
import { getRoom } from "@/lib/projects/queries";
import type { RenderReference } from "@/lib/db/schema";
import { CheckDetails, CheckStatus } from "@/components/renders/render-check";
import { checkPending, loadCheck } from "@/lib/renders/checks";
import { getRender } from "@/lib/renders/generate";
import { RENDER_CAPTION } from "@/lib/renders/prompt";
import { startOf, type RenderStart } from "@/lib/renders/studio";
import { loadSchedule } from "@/lib/selection/queries";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Render" };

const baseText: Record<RenderStart, string> = { site: "The Room as It Is Now", photo: "The Room as It Is Now", view: "View From the 3D Plan", plan: "The Floor Plan", inspiration: "Inspiration Picture", render: "Before This Version", none: "" };
const changeText = "Before the Change";
const refText = (r: RenderReference) => `${r.label}: ${r.productName}${r.supplierName ? ` from ${r.supplierName}` : ""}`;

export default async function RenderPage({ params }: { params: Promise<{ projectId: string; renderId: string }> }) {
  const { ctx, project } = await loadProject(params);
  const { renderId } = await params;
  const render = z.uuid().safeParse(renderId).success ? await getRender(ctx.studio.id, renderId) : null;
  if (!render || render.projectId !== project.id) notFound();
  const room = await getRoom(ctx.studio.id, project.id, render.roomId);
  const list = `/projects/${project.id}/renders`;
  const selected = ((await loadSchedule(ctx.studio.id, project.id)).rooms.find((r) => r.id === render.roomId)?.slots ?? []).flatMap((slot) => {
    const chosen = slot.options.find((o) => o.selected);
    return chosen ? [{ slotId: slot.id, label: `${slot.name}: ${chosen.productName}` }] : [];
  });
  const isChange = Boolean(render.editOfPathname);
  const start = startOf(render);
  const hasBase = start !== "none" && Boolean(render.basePathname);
  const check = render.status === "ready" ? await loadCheck(ctx.studio.id, render.id) : null;
  const checking = checkPending(check);
  const shown = render.references.filter((r) => r.used);
  const described = render.references.filter((r) => !r.used);

  return (
    <>
      {render.status === "generating" || checking ? <RenderWatcher /> : null}
      <SectionHeader back={{ href: list, label: "Back to Renders" }} title={`${room?.name ?? "Room"} Render`} intro={`Made ${formatTimestamp(render.createdAt)}`} route="/projects/[projectId]/renders/[renderId]" />

      {render.status === "generating" ? (
        <div role="status" className="rise relative mb-5 max-w-2xl overflow-hidden rounded-xl bg-card p-5 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
          <h2 className="text-xl">Making Your Render</h2>
          <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">This takes about a minute. The page updates by itself, and you can leave and come back.</p>
          <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-muted">
            <div className="h-full w-1/3 animate-pulse rounded-full bg-brand" />
          </div>
        </div>
      ) : null}

      {render.status === "failed" ? (
        <div role="alert" className="rise mb-5 max-w-2xl rounded-xl bg-card p-5 shadow-[var(--shadow-soft)] ring-1 ring-destructive/20">
          <h2 className="text-xl">This Render Could Not Be Made</h2>
          <p className="mt-1.5 text-sm">{render.error ?? "Something went wrong."}</p>
          <p className="mt-1 text-sm text-muted-foreground">Use Make Another Version below to try again.</p>
        </div>
      ) : null}

      {render.status === "ready" && !render.references.length ? (
        <div role="note" className="mb-5 max-w-3xl rounded-xl bg-destructive/[0.06] px-4 py-3 text-sm ring-1 ring-destructive/20">
          <p className="font-medium text-destructive">Nothing in this render is from your suppliers.</p>
          <p className="mt-1 text-foreground/80">It was made before renders were limited to selected products, so every piece in it was made up. Delete it, choose a product for each item, then make a new render.</p>
        </div>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px] xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0">
          {render.status === "ready" ? (
            <>
              <div className={`rise grid gap-4 ${hasBase ? "xl:grid-cols-2" : ""}`}>
                {hasBase ? (
                  <figure>
                    <Lightbox src={`/api/renders/${render.id}/image?which=base`} label={isChange ? changeText : baseText[start]}>
                      {/* eslint-disable-next-line @next/next/no-img-element -- private file served by our own route */}
                      <img src={`/api/renders/${render.id}/image?which=base`} alt={isChange ? changeText : baseText[start]} className="w-full rounded-xl bg-muted ring-1 ring-foreground/10" />
                    </Lightbox>
                    <figcaption className="mt-2 text-sm font-medium">{isChange ? changeText : baseText[start]}</figcaption>
                  </figure>
                ) : null}
                <figure>
                  <Lightbox src={`/api/renders/${render.id}/image`} label="Render">
                    {/* eslint-disable-next-line @next/next/no-img-element -- private file served by our own route */}
                    <img src={`/api/renders/${render.id}/image`} alt={`Render of ${room?.name ?? "the room"}`} className="w-full rounded-xl bg-muted ring-1 ring-foreground/10" />
                  </Lightbox>
                  <figcaption className="mt-2 text-[13px] leading-relaxed">
                    <span className="font-medium">Render.</span> <span className="text-muted-foreground">{RENDER_CAPTION}</span>
                  </figcaption>
                </figure>
              </div>

              {check || checking ? (
                <Panel title="Product Check" description="After each render, AI compares the picture with each product's own photo and looks for anything that should not be there." className="mt-5">
                  <div data-guide="renders.check" className="grid gap-3">
                    <CheckStatus check={check} checking={checking} className="text-sm" />
                    <CheckDetails projectId={project.id} renderId={render.id} check={check} open="render" />
                  </div>
                </Panel>
              ) : null}

              <Panel title="What Went Into It" className="mt-5">
                <dl className="grid gap-4 text-sm leading-relaxed">
                  {shown.length ? (
                    <div>
                      <dt className="eyebrow">Products Shown From Their Pictures</dt>
                      <dd className="mt-1">
                        <ul className="grid gap-x-6 sm:grid-cols-2">
                          {shown.map((r, i) => (
                            <li key={i} className="border-b border-border/60 py-1.5 text-sm">
                              {refText(r)}
                            </li>
                          ))}
                        </ul>
                      </dd>
                    </div>
                  ) : null}
                  {described.length ? (
                    <div>
                      <dt className="eyebrow">Products Described in Words Only, Because No Picture Could Be Used</dt>
                      <dd className="mt-1">
                        <ul className="grid gap-x-6 sm:grid-cols-2">
                          {described.map((r, i) => (
                            <li key={i} className="border-b border-border/60 py-1.5 text-sm">
                              {refText(r)}
                            </li>
                          ))}
                        </ul>
                      </dd>
                    </div>
                  ) : null}
                  {!render.references.length ? (
                    <div>
                      <dt className="eyebrow">Products</dt>
                      <dd className="mt-2 text-foreground/85">None. Nothing in this render is from your suppliers.</dd>
                    </div>
                  ) : null}
                  {render.notes ? (
                    <div>
                      <dt className="eyebrow">Your Notes</dt>
                      <dd className="mt-2 text-foreground/85">{render.notes}</dd>
                    </div>
                  ) : null}
                </dl>
                {render.prompt ? (
                  <details className="mt-4 border-t border-border/70 pt-3">
                    <summary className="cursor-pointer text-sm underline underline-offset-4">Show the Full Instruction Used</summary>
                    <p className="mt-2 whitespace-pre-line rounded-xl bg-background/70 p-3 text-[13px] leading-relaxed ring-1 ring-foreground/[0.06]">{render.prompt}</p>
                  </details>
                ) : null}
              </Panel>
            </>
          ) : null}
        </div>

        <aside aria-label="Render actions" className="flex flex-col gap-5 self-start lg:sticky lg:top-[calc(var(--tabs-h)+1.25rem)]">
          {render.status === "ready" ? (
            <a
              href={`/api/renders/${render.id}/image`}
              download={`${(room?.name ?? "room").replace(/\W+/g, "-")}-render.png`}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-md bg-primary px-5 text-sm font-medium text-primary-foreground pointer-coarse:h-11"
            >
              <Download aria-hidden className="size-4" />
              Download the Render
            </a>
          ) : null}

          {render.status === "ready" ? (
            <Panel title="Use This Picture" description="Find products in your catalogue that match each piece in this render, or keep it as inspiration.">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <ShopThisPhoto projectId={project.id} source="render" id={render.id} className="text-sm" />
                <UseAsInspiration projectId={project.id} source="render" id={render.id} className="text-sm" />
              </div>
            </Panel>
          ) : null}

          {render.status === "ready" && selected.length ? (
            <Panel title="Change One Item" description="Swaps a single piece in this picture and leaves the rest as it is. Select the new product on the Selections page first, then choose the item here.">
              <ChangeOneItem projectId={project.id} renderId={render.id} items={selected} />
            </Panel>
          ) : null}

          {render.status !== "generating" && !isChange ? (
            <Panel title="Make Another Version" description="Uses the same starting image with the room's current selections and style profile. To swap a product, change the selection first, then make a new version.">
              <NewVersion projectId={project.id} renderId={render.id} />
            </Panel>
          ) : null}

          {render.status !== "generating" ? (
            <DangerZone description="Deleting this render removes the picture for good. Other versions stay as they are.">
              <DeleteRender projectId={project.id} renderId={render.id} />
            </DangerZone>
          ) : null}
        </aside>
      </div>
    </>
  );
}
