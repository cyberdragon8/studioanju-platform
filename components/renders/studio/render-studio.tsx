"use client";

import { Images, Star } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { createRender } from "@/app/(app)/projects/render-actions";
import { useShopThisPhoto } from "@/components/pictures/shop-this-photo";
import { RenderWatcher } from "@/components/renders/render-forms";
import { Panel } from "@/components/ui/panel";
import type { RenderStudioData, StudioRender, StudioRoom } from "@/lib/renders/studio-data";
import { RENDER_CAPTION } from "@/lib/renders/prompt";
import {
  compareChoices,
  composerProblems,
  composerToRequest,
  defaultComposer,
  estimate,
  includedProducts,
  refinePrefill,
  type ComposerState,
  type RenderStart,
  type StudioProduct,
} from "@/lib/renders/studio";
import { cn } from "@/lib/utils";
import { CompareDialog } from "./compare";
import { Composer } from "./composer";
import { RenderGallery, type CardHandlers } from "./gallery";
import type { FoundProduct } from "./product-search";
import { SwapSheet } from "./swap";
import { chip, NoPicture } from "./ui";
import { RenderViewer } from "./viewer";
import { startPicture, WhatGoesIn } from "./what-goes-in";

const ALL = "all";

/**
 * The render studio: rooms on the left, the composer and each room's renders in the middle, and exactly what goes
 * into the next render on the right. Renders being made show straight away and update by themselves.
 */
export function RenderStudio({ projectId, data, initialRoomId, initialStart }: { projectId: string; data: RenderStudioData; initialRoomId: string; initialStart: { start: RenderStart; startId: string } | null }) {
  const router = useRouter();
  const composerRef = useRef<HTMLDivElement>(null);
  const [showing, setShowing] = useState<string>(initialRoomId || ALL);
  const [favouritesOnly, setFavouritesOnly] = useState(false);
  const [state, setState] = useState<ComposerState>(() => {
    const room = data.rooms.find((r) => r.id === initialRoomId);
    return { ...defaultComposer(initialRoomId, room?.styleWords ?? []), ...(initialStart ?? {}) };
  });
  const [extraInfo, setExtraInfo] = useState<Record<string, StudioProduct>>({});
  const [busy, setBusy] = useState(false);
  const [, startTransition] = useTransition();
  const [formError, setFormError] = useState<string | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);
  const [comparing, setComparing] = useState<string | null>(null);
  const [swapping, setSwapping] = useState<string | null>(null);
  const shop = useShopThisPhoto(projectId, "render");

  const room = data.rooms.find((r) => r.id === state.roomId);
  const roomName = (id: string) => data.rooms.find((r) => r.id === id)?.name ?? "Room";
  const set = (patch: Partial<ComposerState>) => setState((s) => ({ ...s, ...patch }));

  // Products added for this render, from the search or from renders that used them.
  const extras: StudioProduct[] = state.extras.flatMap((id) => {
    const known = extraInfo[id];
    if (known) return [known];
    const info = data.products[id];
    return info ? [{ key: id, slotId: null, variantId: id, productId: info.productId, label: info.label, name: info.name, supplierName: info.supplierName, quantity: 1, hasPicture: info.hasPicture, thumb: info.thumb, materials: info.materials, colour: info.colour, sizeText: null } as StudioProduct] : [];
  });
  const included = includedProducts(room?.items ?? [], state.excluded, extras);
  const problems = composerProblems(state, included.length);
  const est = estimate(state.variations);
  const refining = state.start === "render" ? data.renders.find((r) => r.id === state.startId) : undefined;

  const shown = useMemo(() => data.renders.filter((r) => (showing === ALL || r.roomId === showing) && (!favouritesOnly || r.favourite)), [data.renders, showing, favouritesOnly]);
  const viewable = shown.filter((r) => r.status === "ready");
  const generating = data.renders.some((r) => r.status === "generating");

  function chooseRoom(roomId: string) {
    setShowing(roomId);
    if (roomId === ALL || roomId === state.roomId) return;
    const next = data.rooms.find((r) => r.id === roomId);
    setState((s) => ({ ...defaultComposer(roomId, next?.styleWords ?? []), aspect: s.aspect, light: s.light, camera: s.camera, variations: s.variations }));
    setFormError(null);
  }

  async function submit() {
    setFormError(null);
    const request = composerToRequest(state);
    if (problems.length || !request) return;
    setBusy(true);
    const result = await createRender(projectId, request).catch(() => null);
    setBusy(false);
    if (!result) return setFormError("That did not work. Check your connection and try again.");
    if (!result.ok) return setFormError("formError" in result ? result.formError : "Check the choices above and try again.");
    toast.success(request.variations > 1 ? `${request.variations} renders started` : "Render started");
    setShowing(state.roomId);
    setFavouritesOnly(false);
    startTransition(() => router.refresh());
  }

  const handlers: CardHandlers = {
    onView: (id) => setViewing(id),
    onCompare: (id) => setComparing(id),
    onRefine: (id) => {
      const render = data.renders.find((r) => r.id === id);
      if (!render) return;
      const r = data.rooms.find((x) => x.id === render.roomId);
      setShowing(render.roomId);
      setState(refinePrefill({ id: render.id, roomId: render.roomId, notes: render.notes, settings: render.settings }, r?.styleWords ?? []));
      composerRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      toast("Refining Version " + render.version + ". Change the notes or choices, then Make Render.");
    },
    onSwap: (id) => setSwapping(id),
    onShop: (id) => shop.openFor(id),
  };

  const viewIndex = viewing ? viewable.findIndex((r) => r.id === viewing) : -1;
  const compareRender = comparing ? (data.renders.find((r) => r.id === comparing) ?? null) : null;
  const swapRender = swapping ? (data.renders.find((r) => r.id === swapping) ?? null) : null;
  const titleOf = (r: StudioRender | null) => (r ? `${roomName(r.roomId)}, Version ${r.version}` : "");

  const roomsToShow = showing === ALL ? data.rooms : data.rooms.filter((r) => r.id === showing);

  return (
    <>
      {generating ? <RenderWatcher /> : null}
      <div className="grid gap-5 lg:grid-cols-[200px_minmax(0,1fr)] xl:grid-cols-[200px_minmax(0,1fr)_320px] 2xl:grid-cols-[230px_minmax(0,1fr)_360px]">
        <RoomRail rooms={data.rooms} renders={data.renders} showing={showing} onChoose={chooseRoom} />

        <div className="min-w-0">
          <div ref={composerRef} className="scroll-mt-24">
            <Panel title={refining ? `Refine Version ${refining.version}` : "Make a Render"} description={room ? `For the ${room.name}. Choose a starting point, the style and the products, then make it.` : "Choose a room to start."} className="rise" data-guide="renders.new">
              <Composer
                projectId={projectId}
                rooms={data.rooms}
                room={room}
                data={data}
                state={state}
                set={set}
                onRoom={chooseRoom}
                refining={refining}
                included={included}
                extras={extras}
                busy={busy}
                problems={problems}
                estimateText={est.text}
                formError={formError}
                onSubmit={() => void submit()}
                onAddExtra={(p: FoundProduct) =>
                  setExtraInfo((m) => ({ ...m, [p.variantId]: { key: p.variantId, slotId: null, variantId: p.variantId, productId: p.productId, label: "Added piece", name: p.name, supplierName: p.supplierName, quantity: 1, hasPicture: p.hasPicture, thumb: p.thumb } }))
                }
              />
            </Panel>
          </div>

          <div className="mt-5 xl:hidden">
            <Panel title="What Goes In" description="Exactly what the next render is given." data-guide="renders.inputs">
              <WhatGoesIn room={room} state={state} start={startPicture(state, room, data, data.renders)} included={included} estimateText={est.text} />
            </Panel>
          </div>

          <section aria-label="Renders" className="mt-8">
            <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
              <h2 className="text-[1.75rem] leading-tight">{showing === ALL ? "All Renders" : `${roomName(showing)} Renders`}</h2>
              <div className="flex gap-2">
                <button type="button" aria-pressed={!favouritesOnly} className={chip(!favouritesOnly)} onClick={() => setFavouritesOnly(false)}>
                  All
                </button>
                <button type="button" aria-pressed={favouritesOnly} className={chip(favouritesOnly)} onClick={() => setFavouritesOnly(true)}>
                  <Star aria-hidden className="size-3.5" />
                  Favourites
                </button>
              </div>
            </div>
            {shown.length ? (
              roomsToShow.map((r) => {
                const mine = shown.filter((x) => x.roomId === r.id);
                if (!mine.length) return null;
                return (
                  <div key={r.id} data-guide="renders.grid" className="rise mb-8">
                    {showing === ALL ? (
                      <h3 className="mb-3 text-xl leading-tight">
                        {r.name} <span className="font-sans text-sm text-muted-foreground">({mine.length})</span>
                      </h3>
                    ) : null}
                    <RenderGallery renders={mine} roomName={roomName} projectId={projectId} presentations={data.presentations} handlers={handlers} />
                  </div>
                );
              })
            ) : (
              <div data-guide="renders.grid" className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-border px-6 py-12 text-center">
                <Images aria-hidden className="size-6 text-muted-foreground" strokeWidth={1.5} />
                <p className="text-[15px] font-medium">{favouritesOnly ? "No favourites here yet" : "No renders here yet"}</p>
                <p className="max-w-md text-[13px] text-muted-foreground">{favouritesOnly ? "Star a render to keep it here." : "Make the first one above. It shows straight away and fills in when it is done."}</p>
              </div>
            )}
            {data.renders.some((r) => r.status === "ready") ? <p className="mt-2 max-w-3xl border-t border-foreground/10 pt-4 text-[13px] leading-relaxed text-muted-foreground">{RENDER_CAPTION}</p> : null}
          </section>
        </div>

        <aside aria-label="What Goes In" className="hidden xl:block">
          <div className="sticky top-[calc(var(--tabs-h,0px)+1.25rem)]">
            <Panel title="What Goes In" description="Exactly what the next render is given." data-guide="renders.inputs">
              <WhatGoesIn room={room} state={state} start={startPicture(state, room, data, data.renders)} included={included} estimateText={est.text} />
            </Panel>
          </div>
        </aside>
      </div>

      <RenderViewer
        renders={viewable}
        index={viewIndex >= 0 ? viewIndex : null}
        onIndex={(i) => setViewing(viewable[i]?.id ?? null)}
        onClose={() => setViewing(null)}
        roomName={roomName}
        products={data.products}
        onCompare={handlers.onCompare}
        onRefine={handlers.onRefine}
        onSwap={handlers.onSwap}
        onShop={handlers.onShop}
      />
      <CompareDialog
        key={comparing ?? "none"}
        render={compareRender}
        renders={data.renders}
        title={titleOf(compareRender)}
        choices={compareRender ? compareChoices(compareRender, data.renders) : []}
        onClose={() => setComparing(null)}
      />
      <SwapSheet projectId={projectId} render={swapRender} title={titleOf(swapRender)} products={data.products} onClose={() => setSwapping(null)} />
      {shop.sheet}
    </>
  );
}

/** Each room with its latest render, how many renders and products it has, and where it is up to. */
function RoomRail({ rooms, renders, showing, onChoose }: { rooms: StudioRoom[]; renders: StudioRender[]; showing: string; onChoose: (id: string) => void }) {
  return (
    <nav aria-label="Rooms" data-guide="renders.rail" className="min-w-0 lg:sticky lg:top-[calc(var(--tabs-h,0px)+1.25rem)] lg:self-start">
      <ul className="flex gap-2 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible">
        <li className="shrink-0">
          <button type="button" aria-current={showing === ALL ? "true" : undefined} onClick={() => onChoose(ALL)} className={cn("flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm transition-colors", showing === ALL ? "bg-foreground text-background" : "hover:bg-muted")}>
            <Images aria-hidden className="size-4" strokeWidth={1.8} />
            <span className="font-medium">All Rooms</span>
            <span className={cn("ml-auto text-[12px]", showing === ALL ? "text-background/70" : "text-muted-foreground")}>{renders.length}</span>
          </button>
        </li>
        {rooms.map((room) => {
          const mine = renders.filter((r) => r.roomId === room.id);
          const latest = mine.find((r) => r.status === "ready");
          const making = mine.filter((r) => r.status === "generating").length;
          const on = showing === room.id;
          const status = making ? `Making ${making}` : room.selected === 0 ? "No Products Yet" : mine.length ? (latest ? "Rendered" : "Not Made Yet") : "Ready to Render";
          return (
            <li key={room.id} className="w-56 shrink-0 lg:w-auto">
              <button type="button" aria-current={on ? "true" : undefined} onClick={() => onChoose(room.id)} className={cn("flex w-full items-center gap-3 rounded-xl p-2 text-left ring-1 transition-colors", on ? "bg-card shadow-[var(--shadow-soft)] ring-foreground/25" : "ring-transparent hover:bg-muted/70")}>
                {latest ? (
                  // eslint-disable-next-line @next/next/no-img-element -- private pictures through signed links
                  <img src={latest.thumb} alt="" loading="lazy" className="aspect-[4/3] w-16 shrink-0 rounded-md bg-muted object-cover" />
                ) : (
                  <NoPicture label="No render yet" className="aspect-[4/3] w-16 shrink-0 rounded-md" />
                )}
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">{room.name}</span>
                  <span className="block truncate text-[12px] text-muted-foreground">
                    {mine.length === 1 ? "1 render" : `${mine.length} renders`}, {room.selected === 1 ? "1 product" : `${room.selected} products`}
                  </span>
                  <span className={cn("block truncate text-[12px] font-medium", making ? "text-brand" : room.selected === 0 ? "text-destructive" : "text-foreground/70")}>{status}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
