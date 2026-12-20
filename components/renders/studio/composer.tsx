"use client";

import { Check, ExternalLink, Plus, X } from "lucide-react";
import Link from "next/link";
import { useId, useState } from "react";
import { FormError } from "@/components/form/field";
import { HelpTip } from "@/components/help-tip";
import { RoomJourneyStrip } from "@/components/projects/room-journey";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { RenderStudioData, StudioPicture, StudioRender, StudioRoom } from "@/lib/renders/studio-data";
import {
  addSuggestion,
  ASPECTS,
  CAMERAS,
  cleanWords,
  fixesCamera,
  LIGHTS,
  MAX_STYLE_WORDS,
  MAX_VARIATIONS,
  NOTE_SUGGESTIONS,
  toggleExcluded,
  type ComposerState,
  type IncludedProduct,
  type RenderStart,
  type StudioProduct,
} from "@/lib/renders/studio";
import { cn } from "@/lib/utils";
import { ProductSearch, type FoundProduct } from "./product-search";
import { chip, fieldLabel, hint, NoPicture, startIcons } from "./ui";

type Tile = { start: RenderStart; label: string; pictures: (StudioPicture & { kind?: string })[]; empty: string };

/** The pictures each starting point offers for the chosen room. */
export function startTiles(room: StudioRoom | undefined, data: RenderStudioData): Tile[] {
  const photos = room?.photos.length ? room.photos : data.unsortedPhotos;
  return [
    { start: "site", label: "Site Photo", pictures: photos, empty: "No photos of this room yet. Add them on Site Photos, or upload a room photo under Inspiration." },
    { start: "view", label: "3D View", pictures: room?.views ?? [], empty: "No saved 3D views of this room yet. Open the 3D view, stand in the room and choose Use This View for a Render." },
    { start: "plan", label: "Floor Plan", pictures: data.plans, empty: "No floor plan picture yet. Add one on the Plans page. A plan uploaded as a PDF cannot be used here." },
    { start: "inspiration", label: "Inspiration", pictures: data.inspiration, empty: "No inspiration pictures yet. Add some on the Inspiration page." },
    { start: "none", label: "Description Only", pictures: [], empty: "" },
  ];
}

export function Composer({
  projectId,
  rooms,
  room,
  data,
  state,
  set,
  onRoom,
  refining,
  included,
  extras,
  busy,
  problems,
  estimateText,
  formError,
  onSubmit,
  onAddExtra,
}: {
  projectId: string;
  rooms: StudioRoom[];
  room: StudioRoom | undefined;
  data: RenderStudioData;
  state: ComposerState;
  set: (patch: Partial<ComposerState>) => void;
  onRoom: (roomId: string) => void;
  refining: StudioRender | undefined;
  included: IncludedProduct[];
  extras: StudioProduct[];
  busy: boolean;
  problems: string[];
  estimateText: string;
  formError: string | null;
  onSubmit: () => void;
  /** Remembers an added product's details, so it can be shown before the page reloads. */
  onAddExtra: (p: FoundProduct) => void;
}) {
  const notesId = useId();
  const wordId = useId();
  const [word, setWord] = useState("");
  const [adding, setAdding] = useState(false);
  const [tried, setTried] = useState(false);
  const tiles = startTiles(room, data);
  const tile = tiles.find((t) => t.start === state.start || (state.start === "photo" && t.start === "site"));
  const sitePick = (p: StudioPicture & { kind?: string }) => ({ start: (p.kind === "photo" ? "photo" : "site") as RenderStart, startId: p.id });
  const includedKeys = new Set(included.map((p) => p.variantId));

  function addWord() {
    const next = cleanWords([...state.styleWords, ...word.split(",")]);
    set({ styleWords: next });
    setWord("");
  }

  return (
    <form
      noValidate
      aria-label="Make a render"
      className="grid gap-6"
      onSubmit={(e) => {
        e.preventDefault();
        setTried(true);
        onSubmit();
      }}
    >
      {/* Room */}
      <fieldset className="grid gap-2">
        <legend className={cn(fieldLabel, "mb-2")}>Room</legend>
        <div className="flex flex-wrap gap-2">
          {rooms.map((r) => (
            <button key={r.id} type="button" aria-pressed={r.id === state.roomId} className={chip(r.id === state.roomId)} onClick={() => onRoom(r.id)}>
              {r.name}
            </button>
          ))}
        </div>
        {room && room.selected === 0 && room.journey ? (
          <div role="status" className="mt-1 rounded-xl bg-muted/60 p-4 ring-1 ring-foreground/[0.06]">
            <p className="mb-3 text-[15px] font-medium">The {room.name} has no products chosen yet. A render shows the chosen products, so do these steps first, or add a product below.</p>
            <RoomJourneyStrip journey={room.journey} big showName={false} />
          </div>
        ) : null}
      </fieldset>

      {/* Start From */}
      <fieldset className="grid gap-3">
        <legend className={cn(fieldLabel, "mb-2 flex items-center gap-1.5")}>
          Start From <HelpTip tip="render.base" />
        </legend>
        <div role="radiogroup" aria-label="Start from" className="grid grid-cols-2 gap-2 sm:grid-cols-3 2xl:grid-cols-6">
          {refining ? <StartTile label="Earlier Render" icon="render" picture={refining.thumb} count={null} on={state.start === "render"} onClick={() => set({ start: "render", startId: refining.id })} /> : null}
          {tiles.map((t) => (
            <StartTile
              key={t.start}
              label={t.label}
              icon={t.start}
              picture={t.pictures[0]?.src ?? null}
              count={t.start === "none" ? null : t.pictures.length}
              on={tile?.start === t.start && state.start !== "render"}
              onClick={() => {
                if (t.start === "none") return set({ start: "none", startId: null });
                const first = t.pictures.length === 1 ? t.pictures[0] : null;
                if (t.start === "site") return set(first ? sitePick(first) : { start: "site", startId: null });
                set({ start: t.start, startId: first?.id ?? null });
              }}
            />
          ))}
        </div>
        {state.start === "render" && refining ? (
          <p className={hint}>
            Refining Version {refining.version}. The room, camera and layout stay, and your notes below say what to change.
          </p>
        ) : tile && tile.start !== "none" ? (
          <div className="grid gap-2 rounded-xl bg-muted/40 p-3 ring-1 ring-foreground/[0.05]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[13px] font-medium">Choose a {tile.label.toLowerCase()}</p>
              {tile.start === "view" ? (
                data.viewHref ? (
                  <Link href={data.viewHref} className="inline-flex items-center gap-1.5 text-[13px] font-medium underline decoration-foreground/25 underline-offset-4 hover:decoration-foreground">
                    Open 3D View <ExternalLink aria-hidden className="size-3.5" />
                  </Link>
                ) : (
                  <Link href={`/projects/${projectId}/plans`} className="text-[13px] font-medium underline decoration-foreground/25 underline-offset-4 hover:decoration-foreground">
                    Add a Floor Plan
                  </Link>
                )
              ) : null}
            </div>
            {tile.pictures.length ? (
              <ul className="flex snap-x gap-2 overflow-x-auto pb-1">
                {tile.pictures.map((p) => {
                  const pick = tile.start === "site" ? sitePick(p) : { start: tile.start, startId: p.id };
                  const on = state.startId === p.id;
                  return (
                    <li key={p.id} className="shrink-0 snap-start">
                      <button type="button" aria-pressed={on} onClick={() => set(pick)} className={cn("relative block w-36 overflow-hidden rounded-lg text-left ring-2 transition-shadow", on ? "ring-foreground" : "ring-transparent hover:ring-foreground/30")}>
                        {/* eslint-disable-next-line @next/next/no-img-element -- private pictures served by our own routes */}
                        <img src={p.src} alt="" loading="lazy" className={cn("aspect-[4/3] w-full bg-muted", tile.start === "plan" ? "bg-white object-contain p-1" : "object-cover")} />
                        <span className="block truncate px-1.5 py-1 text-[12px]">{p.label}</span>
                        {on ? (
                          <span className="absolute top-1.5 right-1.5 inline-flex size-6 items-center justify-center rounded-full bg-foreground text-background">
                            <Check aria-hidden className="size-3.5" strokeWidth={2.4} />
                          </span>
                        ) : null}
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className={hint}>{tile.empty}</p>
            )}
            {tile.start === "site" && room && !room.photos.length && data.unsortedPhotos.length ? <p className={hint}>These photos of the home are not sorted into a room yet.</p> : null}
            {tile.start === "inspiration" ? <p className={hint}>Only its mood, light and colours are used. Its room and furniture are not copied.</p> : null}
            {tile.start === "plan" ? <p className={hint}>The room is found on the plan and shown from inside, with its true shape.</p> : null}
          </div>
        ) : (
          <p className={hint}>Quickest, but it shows a typical room of this kind, not the client&apos;s actual room.</p>
        )}
      </fieldset>

      {/* Style */}
      <fieldset className="grid gap-2">
        <legend className={cn(fieldLabel, "mb-2")}>Style</legend>
        <ul className="flex flex-wrap gap-2" aria-label="Style words">
          {state.styleWords.map((w) => (
            <li key={w}>
              <span className="inline-flex h-8 items-center gap-1 rounded-full bg-muted pr-1 pl-3 text-[13px] text-foreground ring-1 ring-inset ring-foreground/[0.06]">
                {w}
                <button type="button" aria-label={`Remove ${w}`} className="inline-flex size-6 items-center justify-center rounded-full text-muted-foreground hover:bg-background hover:text-foreground" onClick={() => set({ styleWords: state.styleWords.filter((x) => x !== w) })}>
                  <X aria-hidden className="size-3.5" />
                </button>
              </span>
            </li>
          ))}
          {state.styleWords.length < MAX_STYLE_WORDS ? (
            <li className="flex items-center gap-1">
              <label htmlFor={wordId} className="sr-only">
                Add a style word
              </label>
              <input
                id={wordId}
                value={word}
                maxLength={40}
                placeholder="Add a word"
                onChange={(e) => setWord(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === ",") {
                    e.preventDefault();
                    if (word.trim()) addWord();
                  }
                }}
                className="h-8 w-32 rounded-full border border-dashed border-border bg-transparent px-3 text-[13px] placeholder:text-muted-foreground focus:border-foreground/40 focus:outline-none"
              />
              {word.trim() ? (
                <button type="button" className="inline-flex h-8 items-center rounded-full px-2 text-[13px] font-medium underline underline-offset-4" onClick={addWord}>
                  Add
                </button>
              ) : null}
            </li>
          ) : null}
        </ul>
        <p className={hint}>
          {room?.profile ? (room.profileFromProject ? "From the project's style profile. The room has none of its own." : "From the room's style profile.") : "No style profile yet, so add a few words of your own."} Changes apply to this render only.
        </p>
      </fieldset>

      {/* Products */}
      <fieldset className="grid gap-2">
        <legend className={cn(fieldLabel, "mb-2")}>Products</legend>
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] gap-2">
          {(room?.items ?? []).map((p) => {
            const on = !state.excluded.includes(p.slotId!);
            return (
              <li key={p.key}>
                <ProductToggle product={p} on={on} sent={included.find((x) => x.variantId === p.variantId)?.sendsPicture ?? false} onToggle={() => set({ excluded: toggleExcluded(state.excluded, p.slotId!) })} />
              </li>
            );
          })}
          {extras.map((p) => (
            <li key={p.key}>
              <ProductToggle product={p} on added sent={included.find((x) => x.variantId === p.variantId)?.sendsPicture ?? false} onToggle={() => set({ extras: state.extras.filter((id) => id !== p.variantId) })} />
            </li>
          ))}
          <li>
            <button
              type="button"
              aria-expanded={adding}
              onClick={() => setAdding(!adding)}
              className="flex h-full min-h-32 w-full flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-border text-[13px] font-medium text-muted-foreground transition-colors hover:border-foreground/40 hover:text-foreground"
            >
              <Plus aria-hidden className="size-4" />
              Add Product
            </button>
          </li>
        </ul>
        {adding ? (
          <div className="rounded-xl bg-card p-3 ring-1 ring-foreground/[0.08]">
            <ProductSearch
              projectId={projectId}
              autoFocus
              label="Add a Product to This Render"
              picked={[...includedKeys]}
              onPick={(p: FoundProduct) => {
                set({ extras: [...state.extras, p.variantId] });
                onAddExtra(p);
              }}
            />
            <p className={cn(hint, "mt-2")}>Added products show in this render only. They are not added to the room&apos;s selections.</p>
          </div>
        ) : null}
        <p className={hint}>
          {included.length === 1 ? "1 product will be shown, and nothing else." : `${included.length} products will be shown, and nothing else.`} Click a product to leave it out.
        </p>
      </fieldset>

      {/* Options */}
      <div className="grid gap-5 sm:grid-cols-2">
        <OptionGroup label="Shape" options={ASPECTS.map((a) => ({ key: a.key, label: `${a.label} ${a.ratio}` }))} value={state.aspect} onChange={(aspect) => set({ aspect })} />
        <OptionGroup label="Time of Day" options={LIGHTS} value={state.light} onChange={(light) => set({ light })} />
        <OptionGroup label="Camera" options={CAMERAS} value={state.camera} onChange={(camera) => set({ camera })} note={fixesCamera(state.start) ? "The starting picture sets the camera." : undefined} />
        <OptionGroup label="Variations" options={Array.from({ length: MAX_VARIATIONS }, (_, i) => ({ key: String(i + 1), label: String(i + 1) }))} value={String(state.variations)} onChange={(v) => set({ variations: Number(v) })} note="Each is a separate take, made at the same time." />
      </div>

      {/* Notes */}
      <div className="grid gap-2">
        <div className="flex min-h-6 items-center gap-1.5">
          <label htmlFor={notesId} className={fieldLabel}>
            Notes for This Render
          </label>
          <HelpTip tip="render.notes" />
        </div>
        <div className="flex flex-wrap gap-2">
          {NOTE_SUGGESTIONS.map((s) => (
            <button key={s} type="button" className={chip(state.notes.toLowerCase().includes(s.toLowerCase()))} onClick={() => set({ notes: addSuggestion(state.notes, s) })}>
              {s}
            </button>
          ))}
        </div>
        <Textarea id={notesId} rows={3} maxLength={1000} value={state.notes} onChange={(e) => set({ notes: e.target.value })} className="min-h-20 bg-card" placeholder="For example, show the fireplace lit and keep the bay window clear." />
      </div>

      <div className="grid gap-2 border-t border-border/70 pt-5">
        {tried && problems.length ? (
          <ul role="alert" className="grid gap-0.5 text-[13px] font-medium text-destructive">
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        ) : null}
        <FormError message={formError} />
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Button type="submit" size="lg" disabled={busy} className="min-w-40">
            {busy ? "Starting" : state.variations > 1 ? `Make ${state.variations} Renders` : "Make Render"}
          </Button>
          <p className={hint}>{estimateText}</p>
        </div>
      </div>
    </form>
  );
}

function StartTile({ label, icon, picture, count, on, onClick }: { label: string; icon: RenderStart; picture: string | null; count: number | null; on: boolean; onClick: () => void }) {
  const Icon = startIcons[icon];
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      onClick={onClick}
      className={cn("group grid overflow-hidden rounded-xl bg-card text-left ring-1 transition-shadow focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring", on ? "ring-2 ring-foreground" : "ring-border hover:ring-foreground/30")}
    >
      <span className="relative block aspect-[4/3] overflow-hidden bg-muted">
        {picture ? (
          // eslint-disable-next-line @next/next/no-img-element -- private pictures served by our own routes
          <img src={picture} alt="" loading="lazy" className={cn("size-full object-cover transition-transform duration-500 group-hover:scale-[1.03]", icon === "plan" && "bg-white object-contain p-1")} />
        ) : (
          <span className="flex size-full items-center justify-center text-muted-foreground">
            <Icon aria-hidden className="size-6" strokeWidth={1.5} />
          </span>
        )}
      </span>
      <span className="flex items-center gap-1.5 px-2.5 py-2">
        <Icon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" strokeWidth={1.8} />
        <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{label}</span>
        {count != null ? <span className="text-[12px] text-muted-foreground">{count}</span> : null}
      </span>
    </button>
  );
}

function ProductToggle({ product, on, added, sent, onToggle }: { product: StudioProduct; on: boolean; added?: boolean; sent: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={`${added ? "Remove" : on ? "Leave out" : "Include"}: ${product.label}, ${product.name}`}
      title={product.name}
      onClick={onToggle}
      className={cn("group relative grid w-full gap-1 rounded-lg p-1.5 text-left ring-1 transition-[box-shadow,opacity]", on ? "bg-card ring-foreground/25" : "bg-transparent opacity-55 ring-border hover:opacity-80")}
    >
      {product.thumb ? (
        // eslint-disable-next-line @next/next/no-img-element -- stored product pictures through signed links
        <img src={product.thumb} alt="" loading="lazy" referrerPolicy="no-referrer" className="aspect-square w-full rounded-md bg-white object-contain p-1" />
      ) : (
        <NoPicture label="No picture" className="aspect-square w-full rounded-md" />
      )}
      <span className="truncate text-[12px] font-semibold">
        {product.quantity > 1 ? `${product.quantity} x ` : ""}
        {product.label}
      </span>
      <span className="line-clamp-2 text-[12px] leading-snug text-muted-foreground">{product.name}</span>
      <span className="text-[11px] text-muted-foreground">{!on ? "Left out" : added ? "Added" : sent ? "Picture sent" : "In words only"}</span>
      <span className={cn("absolute top-2.5 right-2.5 inline-flex size-5 items-center justify-center rounded-full ring-1", on ? "bg-foreground text-background ring-foreground" : "bg-card text-transparent ring-border")}>
        {added ? <X aria-hidden className="size-3" strokeWidth={2.4} /> : <Check aria-hidden className="size-3" strokeWidth={2.6} />}
      </span>
    </button>
  );
}

function OptionGroup<K extends string>({ label, options, value, onChange, note }: { label: string; options: { key: K; label: string }[]; value: K; onChange: (k: K) => void; note?: string }) {
  return (
    <fieldset className="grid content-start gap-2">
      <legend className={cn(fieldLabel, "mb-2")}>{label}</legend>
      <div className="flex flex-wrap gap-1.5">
        {options.map((o) => (
          <button key={o.key} type="button" aria-pressed={value === o.key} className={chip(value === o.key)} onClick={() => onChange(o.key)}>
            {o.label}
          </button>
        ))}
      </div>
      {note ? <p className={hint}>{note}</p> : null}
    </fieldset>
  );
}
