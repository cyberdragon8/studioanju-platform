"use client";

import { Ruler, Undo2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { applyRoomCheck } from "@/app/(app)/projects/plan-actions";
import { FormError } from "@/components/form/field";
import { HelpTip } from "@/components/help-tip";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { planBounds, wallLength, type PlanGeometry } from "@/lib/plans/geometry";
import { readRoomName, suggestRoomMatches, type ProjectRoom } from "@/lib/plans/room-match";
import { confidenceWord, describeScale, distance, metresText, NEEDS_CHECK_BELOW, parseLength, referenceFactor, scaleTrust, type Point } from "@/lib/plans/scale";
import { cn } from "@/lib/utils";
import { ReadingDone } from "./reading-progress";

type Entry = { planRoomId: string; name: string; widthMm: number; depthMm: number; link: string };
type Measure = { a: Point | null; b: Point | null; real: string; error: string | null };

// Kinds of room worth creating on the Rooms page when the plan has one the project does not.
const worthCreating = new Set(["living", "family", "dining", "kitchen", "main", "bedroom", "ensuite", "bathroom", "powder", "laundry", "study", "rumpus", "nursery", "guest"]);
const shapeOf = (r: PlanGeometry["rooms"][number]) => r.outline ?? ([[r.x, r.y], [r.x + r.width, r.y], [r.x + r.width, r.y + r.depth], [r.x, r.y + r.depth]] as [number, number][]);
const pts = (list: [number, number][]) => list.map(([x, y]) => `${x},${y}`).join(" ");
const trustText = { good: "Reliable", fair: "Check One Length", guess: "Needs Setting" } as const;

function SizeField({ label, value, onCommit }: { label: string; value: number; onCommit: (mm: number) => void }) {
  const id = useId();
  const [text, setText] = useState(String(Number((value / 1000).toFixed(2))));
  const [shown, setShown] = useState(value);
  if (value !== shown) {
    setShown(value);
    setText(String(Number((value / 1000).toFixed(2))));
  }
  const bad = parseLength(text) === null;
  return (
    <span className="grid gap-0.5">
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <span className="relative">
        <Input
          id={id}
          inputMode="decimal"
          value={text}
          aria-invalid={bad ? true : undefined}
          className="h-9 w-[4.6rem] bg-card pr-6 text-sm"
          onChange={(e) => {
            setText(e.target.value);
            const mm = parseLength(e.target.value.includes(".") || Number(e.target.value) < 50 ? `${e.target.value} m` : e.target.value);
            if (mm !== null && mm >= 300) {
              setShown(mm);
              onCommit(mm);
            }
          }}
        />
        <span aria-hidden className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-xs text-muted-foreground">
          m
        </span>
      </span>
    </span>
  );
}

/**
 * Check the Rooms: the original plan beside the redrawn one, or the redrawn one laid over it with an opacity slider.
 * Every room read from the plan is listed with its name, its size (editable), how sure the reading is, and the project
 * room it matches, with suggestions and Create Room for one that is missing. One button fills the Rooms page sizes.
 */
export function RoomCheck({
  projectId,
  planId,
  plan,
  projectRooms,
  imageUrl,
  pdfUrl,
  scaleConfirmed,
  fresh,
  readSeconds,
}: {
  projectId: string;
  planId: string;
  plan: PlanGeometry;
  projectRooms: ProjectRoom[];
  imageUrl: string | null;
  pdfUrl: string | null;
  scaleConfirmed: boolean;
  fresh: boolean;
  readSeconds: number | null;
}) {
  const router = useRouter();
  const id = useId();
  const svgRef = useRef<SVGSVGElement>(null);
  const matches = useMemo(() => suggestRoomMatches(plan.rooms.map((r) => ({ id: r.id, name: r.name, roomId: r.roomId, width: r.width, depth: r.depth })), projectRooms), [plan.rooms, projectRooms]);
  const matchFor = new Map(matches.map((m) => [m.planRoomId, m]));
  const [entries, setEntries] = useState<Entry[]>(() =>
    plan.rooms.map((r) => {
      const m = matches.find((x) => x.planRoomId === r.id);
      const kind = readRoomName(r.name).type;
      return { planRoomId: r.id, name: m?.createName && !m.roomId ? m.createName : r.name, widthMm: r.width, depthMm: r.depth, link: m?.roomId ?? (kind && worthCreating.has(kind) ? "new" : "") };
    }),
  );
  const [view, setView] = useState<"side" | "overlay">(imageUrl && plan.underlay ? "overlay" : "side");
  const [opacity, setOpacity] = useState(0.65);
  const [ratio, setRatio] = useState<number | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [measure, setMeasure] = useState<Measure | null>(null);
  const [reference, setReference] = useState<{ drawnMm: number; realMm: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [done, setDone] = useState<{ sized: number; created: number } | null>(null);

  const trust = reference ? "good" : scaleTrust(plan.scale, scaleConfirmed);
  const scaleLine = reference ? `Set by you from a length of ${metresText(reference.realMm)}.` : describeScale(plan.scale, scaleConfirmed);
  const update = (planRoomId: string, patch: Partial<Entry>) => setEntries((list) => list.map((e) => (e.planRoomId === planRoomId ? { ...e, ...patch } : e)));
  const used = new Map<string, number>();
  for (const e of entries) if (e.link && e.link !== "new") used.set(e.link, (used.get(e.link) ?? 0) + 1);
  const linked = entries.filter((e) => e.link && e.link !== "new").length;
  const creating = entries.filter((e) => e.link === "new").length;
  const toCheck = plan.rooms.filter((r) => r.read && !r.checked && r.read.confidence < NEEDS_CHECK_BELOW).length;

  // ----- Drawing -----
  const b = planBounds(plan);
  const pad = Math.max(400, (b.maxX - b.minX) * 0.05);
  const planBox = { x: b.minX - pad, y: b.minY - pad, w: b.maxX - b.minX + pad * 2, h: b.maxY - b.minY + pad * 2 };
  const overlay = view === "overlay" && imageUrl && plan.underlay && ratio;
  const box = overlay ? { x: plan.underlay!.x, y: plan.underlay!.y, w: plan.underlay!.width, h: plan.underlay!.width * ratio! } : planBox;
  const unit = box.w / 900;
  const snapPoints = useMemo(() => [...plan.walls.flatMap((w) => [{ x: w.x1, y: w.y1 }, { x: w.x2, y: w.y2 }]), ...plan.rooms.flatMap((r) => shapeOf(r).map(([x, y]) => ({ x, y })))], [plan]);
  const toPlan = (e: { clientX: number; clientY: number }): Point => {
    const m = svgRef.current?.getScreenCTM();
    if (!m) return { x: 0, y: 0 };
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    const near = snapPoints.find((s) => Math.hypot(s.x - p.x, s.y - p.y) <= unit * 14);
    return near ?? { x: Math.round(p.x), y: Math.round(p.y) };
  };
  const drawn = measure?.a && measure.b ? distance(measure.a, measure.b) : null;

  function onCanvasClick(e: React.MouseEvent) {
    if (!measure) return;
    const p = toPlan(e);
    if (!measure.a || measure.b) setMeasure({ a: p, b: null, real: "", error: null });
    else setMeasure({ ...measure, b: p });
  }

  function applyLength() {
    if (!measure || !drawn) return;
    const real = parseLength(measure.real);
    const factor = real ? referenceFactor(drawn, real) : null;
    if (!real || !factor) return setMeasure({ ...measure, error: "Enter the real length, such as 4.2 m or 4200" });
    // Sizes are scaled by the change from any length already set.
    const before = reference ? reference.realMm / reference.drawnMm : 1;
    setEntries((list) => list.map((en) => ({ ...en, widthMm: Math.max(300, Math.round((en.widthMm / before) * factor)), depthMm: Math.max(300, Math.round((en.depthMm / before) * factor)) })));
    setReference({ drawnMm: Math.round(drawn), realMm: real });
    setMeasure(null);
    toast.success("Scale set. Every room size is updated.");
  }

  function undoScale() {
    if (!reference) return;
    const factor = reference.realMm / reference.drawnMm;
    setEntries((list) => list.map((en) => ({ ...en, widthMm: Math.max(300, Math.round(en.widthMm / factor)), depthMm: Math.max(300, Math.round(en.depthMm / factor)) })));
    setReference(null);
  }

  async function apply(useSizes: boolean) {
    setFormError(null);
    if (entries.some((e) => !e.name.trim())) return setFormError("Every room needs a name.");
    setBusy(true);
    const result = await applyRoomCheck(projectId, planId, { rooms: entries.map((e) => ({ planRoomId: e.planRoomId, name: e.name.trim(), widthMm: e.widthMm, depthMm: e.depthMm, link: e.link === "" ? null : e.link })), useSizes, reference }).catch(() => null);
    setBusy(false);
    if (!result) return setFormError("That did not save. Check your connection and try again.");
    if (!result.ok) return setFormError(result.formError);
    setDone({ sized: result.sized, created: result.created });
    toast.success(useSizes ? (result.sized === 1 ? "1 room size filled in on the Rooms page" : `${result.sized} room sizes filled in on the Rooms page`) : "Rooms checked and linked");
    router.refresh();
  }

  const drawingClass = fresh ? "plan-draw-line" : undefined;

  return (
    <section aria-labelledby={`${id}-title`} data-guide="plans.check" className="rise mb-6 grid gap-5 rounded-2xl bg-card p-5 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="max-w-2xl">
          <h2 id={`${id}-title`} className="flex items-center gap-2 text-2xl leading-tight">
            Check the Rooms <HelpTip tip="plan.check" />
          </h2>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
            {plan.rooms.length === 1 ? "1 room was found." : `${plan.rooms.length} rooms were found.`} {toCheck ? <span className="font-medium text-clay">{toCheck === 1 ? "1 needs checking." : `${toCheck} need checking.`}</span> : "Each one looks right, but compare it with the original."} Fix any name or size, choose its room, then fill in your room sizes.
          </p>
        </div>
        {fresh ? (
          <details className="rounded-xl bg-background/70 px-4 py-3 text-sm ring-1 ring-foreground/[0.06]">
            <summary className="cursor-pointer font-medium">Read and Redrawn</summary>
            <div className="mt-3">
              <ReadingDone seconds={readSeconds} />
            </div>
          </details>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl bg-background/70 px-4 py-3 ring-1 ring-foreground/[0.06]" data-guide="plans.scale">
        <Ruler aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <p className="min-w-0 flex-1 text-sm">
          <span className="font-medium">Scale: </span>
          {scaleLine} <span className={cn("ml-1 rounded-md px-1.5 py-0.5 text-xs font-medium", trust === "guess" ? "bg-clay/12 text-clay" : trust === "fair" ? "bg-muted text-foreground" : "bg-muted text-muted-foreground")}>{trustText[trust]}</span>
        </p>
        <div className="flex items-center gap-3">
          {reference ? (
            <button type="button" onClick={undoScale} className="inline-flex min-h-9 items-center gap-1 text-sm underline underline-offset-4">
              <Undo2 aria-hidden className="size-3.5" /> Undo Scale
            </button>
          ) : null}
          <Button type="button" variant={measure ? "default" : "outline"} size="sm" className="h-9 pointer-coarse:h-11" aria-pressed={Boolean(measure)} onClick={() => setMeasure(measure ? null : { a: null, b: null, real: "", error: null })}>
            {measure ? "Cancel" : "Set the Scale"}
          </Button>
        </div>
        {measure ? (
          <div className="basis-full text-sm" role="status">
            {!measure.a ? (
              "Click one end of a length you know, such as a wall with a printed size."
            ) : !measure.b ? (
              "Now click the other end."
            ) : (
              <div className="mt-1 flex flex-wrap items-end gap-2">
                <span className="pb-2 text-muted-foreground">Drawn at {metresText(drawn ?? 0)}.</span>
                <span className="grid gap-1">
                  <label htmlFor={`${id}-real`} className="text-sm font-medium">
                    It Is Really
                  </label>
                  <Input
                    id={`${id}-real`}
                    autoFocus
                    value={measure.real}
                    placeholder="4.2 m"
                    className="h-9 w-32 bg-card"
                    aria-invalid={measure.error ? true : undefined}
                    onChange={(e) => setMeasure({ ...measure, real: e.target.value, error: null })}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        applyLength();
                      }
                    }}
                  />
                </span>
                <Button type="button" size="sm" className="h-9" onClick={applyLength}>
                  Use This Length
                </Button>
                {measure.error ? <span className="basis-full text-[13px] font-medium text-destructive">{measure.error}</span> : null}
              </div>
            )}
          </div>
        ) : null}
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <div className="grid content-start gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div role="radiogroup" aria-label="How to compare" className="inline-flex h-9 rounded-md bg-muted p-1 pointer-coarse:h-11">
              {(
                [
                  ["side", "Side by Side"],
                  ["overlay", "Overlay"],
                ] as const
              ).map(([value, label]) => (
                <button key={value} type="button" role="radio" aria-checked={view === value} disabled={value === "overlay" && !(imageUrl && plan.underlay)} onClick={() => setView(value)} className={cn("rounded px-3 text-sm transition-colors disabled:opacity-40", view === value ? "bg-background font-medium shadow-sm" : "text-muted-foreground hover:text-foreground")}>
                  {label}
                </button>
              ))}
            </div>
            {view === "overlay" ? (
              <label className="flex items-center gap-2 text-sm">
                Redrawn Plan
                <input type="range" min={0} max={1} step={0.05} value={opacity} onChange={(e) => setOpacity(Number(e.target.value))} className="w-32 accent-[var(--foreground)]" aria-valuetext={`${Math.round(opacity * 100)}%`} />
              </label>
            ) : null}
          </div>
          <div className={cn("grid gap-3", view === "side" && "sm:grid-cols-2")}>
            {view === "side" ? (
              <figure className="relative grid min-h-56 place-items-center overflow-hidden rounded-xl bg-white ring-1 ring-foreground/10">
                {imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element -- private file served by our own route
                  <img src={imageUrl} alt="The original plan" className="max-h-[28rem] w-full object-contain p-2" />
                ) : pdfUrl ? (
                  <object data={`${pdfUrl}#toolbar=0&view=Fit`} type="application/pdf" aria-label="The original plan" className="h-[28rem] w-full" />
                ) : (
                  <p className="p-6 text-sm text-[#5f574e]">The original is not a picture, so it cannot be shown here.</p>
                )}
                <figcaption className="absolute bottom-2 left-2 rounded-md bg-[#1c1a18]/80 px-2 py-0.5 text-xs text-white">Original</figcaption>
              </figure>
            ) : null}
            <figure className={cn("relative overflow-hidden rounded-xl ring-1 ring-foreground/10", view === "overlay" ? "bg-white" : "bg-[#fbf8f3]")} style={overlay ? { aspectRatio: `${1} / ${ratio}` } : undefined}>
              {view === "overlay" && imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- private file served by our own route
                <img src={imageUrl} alt="The original plan" className="absolute inset-0 h-full w-full" onLoad={(e) => setRatio(e.currentTarget.naturalHeight / Math.max(1, e.currentTarget.naturalWidth))} />
              ) : null}
              <svg
                ref={svgRef}
                viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`}
                preserveAspectRatio={overlay ? "none" : "xMidYMid meet"}
                role="img"
                aria-label="The redrawn plan"
                className={cn("block w-full", overlay ? "absolute inset-0 h-full" : "aspect-[4/3] min-h-56", measure && "cursor-crosshair")}
                onClick={onCanvasClick}
                style={{ opacity: view === "overlay" ? opacity : 1 }}
              >
                {plan.rooms.map((r, i) => {
                  const entry = entries.find((e) => e.planRoomId === r.id);
                  const flagged = r.read && !r.checked && r.read.confidence < NEEDS_CHECK_BELOW;
                  const on = hover === r.id;
                  return (
                    <g key={r.id}>
                      <polygon points={pts(shapeOf(r))} className={cn(on ? "fill-[#c9a66b]/45" : flagged ? "fill-[#b0482b]/12" : "fill-[#6d8a6a]/12", fresh && "plan-draw-fill")} style={fresh ? { animationDelay: `${1.6 + i * 0.05}s` } : undefined} stroke={flagged ? "#b0482b" : "none"} strokeWidth={unit * 2} strokeDasharray={`${unit * 6} ${unit * 4}`} />
                      <text x={r.x + r.width / 2} y={r.y + r.depth / 2} textAnchor="middle" fontSize={unit * 15} fontWeight={600} fill="#1a1714" className={fresh ? "plan-draw-fade" : undefined} style={fresh ? { animationDelay: `${1.9 + i * 0.06}s` } : undefined} pointerEvents="none">
                        {entry?.name ?? r.name}
                      </text>
                      <text x={r.x + r.width / 2} y={r.y + r.depth / 2 + unit * 17} textAnchor="middle" fontSize={unit * 12} fill="#5f574e" className={fresh ? "plan-draw-fade" : undefined} style={fresh ? { animationDelay: `${2.1 + i * 0.06}s` } : undefined} pointerEvents="none">
                        {metresText(entry?.widthMm ?? r.width)} by {metresText(entry?.depthMm ?? r.depth)}
                      </text>
                    </g>
                  );
                })}
                {plan.walls.map((w, i) => (
                  <line key={w.id} x1={w.x1} y1={w.y1} x2={w.x2} y2={w.y2} stroke="#1a1714" strokeWidth={Math.max(w.thickness, unit * 3)} strokeLinecap="square" className={drawingClass} style={fresh ? ({ strokeDasharray: wallLength(w), strokeDashoffset: wallLength(w), animationDelay: `${Math.min(1.2, i * 0.04)}s` } as React.CSSProperties) : undefined} />
                ))}
                {plan.openings.map((o, i) => {
                  const w = plan.walls.find((x) => x.id === o.wallId);
                  if (!w) return null;
                  const length = wallLength(w) || 1;
                  const ux = (w.x2 - w.x1) / length;
                  const uy = (w.y2 - w.y1) / length;
                  return <line key={o.id} x1={w.x1 + ux * o.offset} y1={w.y1 + uy * o.offset} x2={w.x1 + ux * (o.offset + o.width)} y2={w.y1 + uy * (o.offset + o.width)} stroke={o.type === "door" ? "#fffdf9" : "#8fb0c2"} strokeWidth={Math.max(w.thickness, unit * 3) * 1.15} className={fresh ? "plan-draw-fade" : undefined} style={fresh ? { animationDelay: `${1.3 + i * 0.03}s` } : undefined} />;
                })}
                {measure?.a ? <circle cx={measure.a.x} cy={measure.a.y} r={unit * 6} fill="#b0482b" /> : null}
                {measure?.a && measure.b ? (
                  <g>
                    <line x1={measure.a.x} y1={measure.a.y} x2={measure.b.x} y2={measure.b.y} stroke="#b0482b" strokeWidth={unit * 3} />
                    <circle cx={measure.b.x} cy={measure.b.y} r={unit * 6} fill="#b0482b" />
                    <text x={(measure.a.x + measure.b.x) / 2} y={(measure.a.y + measure.b.y) / 2 - unit * 10} textAnchor="middle" fontSize={unit * 15} fontWeight={700} fill="#b0482b" stroke="#ffffff" strokeWidth={unit * 4} paintOrder="stroke">
                      {metresText(drawn ?? 0)}
                    </text>
                  </g>
                ) : null}
              </svg>
              <figcaption className="pointer-events-none absolute bottom-2 left-2 rounded-md bg-[#1c1a18]/80 px-2 py-0.5 text-xs text-white">{view === "overlay" ? "Redrawn Over the Original" : "Redrawn"}</figcaption>
            </figure>
          </div>
        </div>

        <div className="grid content-start gap-3">
          <ul aria-label="Rooms found on the plan" className="grid gap-2">
            {plan.rooms.map((r) => {
              const entry = entries.find((e) => e.planRoomId === r.id)!;
              const match = matchFor.get(r.id);
              const flagged = r.read && !r.checked && r.read.confidence < NEEDS_CHECK_BELOW;
              const suggested = new Set(match?.suggestions.map((s) => s.roomId));
              const twice = entry.link && entry.link !== "new" && (used.get(entry.link) ?? 0) > 1;
              return (
                <li
                  key={r.id}
                  onMouseEnter={() => setHover(r.id)}
                  onMouseLeave={() => setHover(null)}
                  onFocus={() => setHover(r.id)}
                  className={cn("grid gap-2 rounded-xl p-3 ring-1 transition-colors", flagged ? "bg-clay/[0.05] ring-clay/30" : "bg-background/70 ring-foreground/[0.08]", hover === r.id && "ring-foreground/40")}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <label htmlFor={`${id}-${r.id}-name`} className="sr-only">
                      Room name
                    </label>
                    <Input id={`${id}-${r.id}-name`} value={entry.name} maxLength={80} aria-invalid={!entry.name.trim() ? true : undefined} className="h-9 min-w-0 flex-1 basis-36 bg-card text-sm font-medium" onChange={(e) => update(r.id, { name: e.target.value })} />
                    <span className="flex items-center gap-1 text-sm text-muted-foreground">
                      <SizeField label={`${entry.name} width in metres`} value={entry.widthMm} onCommit={(mm) => update(r.id, { widthMm: mm })} />
                      <span aria-hidden>by</span>
                      <SizeField label={`${entry.name} depth in metres`} value={entry.depthMm} onCommit={(mm) => update(r.id, { depthMm: mm })} />
                    </span>
                    {r.read ? <span className={cn("rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap", flagged ? "bg-clay/12 text-clay" : "bg-muted text-muted-foreground")}>{r.checked ? "Checked" : confidenceWord(r.read.confidence)}</span> : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <label htmlFor={`${id}-${r.id}-link`} className="text-[13px] text-muted-foreground">
                      Is the room
                    </label>
                    <select id={`${id}-${r.id}-link`} value={entry.link} onChange={(e) => update(r.id, { link: e.target.value })} aria-invalid={twice ? true : undefined} className="h-9 min-w-0 flex-1 rounded-md border border-input bg-card px-2.5 text-sm aria-invalid:border-destructive pointer-coarse:h-11">
                      {match?.suggestions.length ? (
                        <optgroup label="Suggested">
                          {match.suggestions.map((s) => (
                            <option key={s.roomId} value={s.roomId}>
                              {s.name}
                            </option>
                          ))}
                        </optgroup>
                      ) : null}
                      {projectRooms.some((p) => !suggested.has(p.id)) ? (
                        <optgroup label="Your Rooms">
                          {projectRooms
                            .filter((p) => !suggested.has(p.id))
                            .map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name}
                              </option>
                            ))}
                        </optgroup>
                      ) : null}
                      <optgroup label="Other">
                        <option value="new">Create Room: {entry.name.trim() || r.name}</option>
                        <option value="">Do Not Link</option>
                      </optgroup>
                    </select>
                  </div>
                  {twice ? <p className="text-[13px] font-medium text-destructive">Another plan room is linked to this room too. Only the first keeps the link.</p> : null}
                  {flagged && r.read?.reasons.length ? (
                    <ul className="grid gap-0.5 text-[13px] leading-snug text-clay">
                      {r.read.reasons.map((reason) => (
                        <li key={reason}>{reason}</li>
                      ))}
                    </ul>
                  ) : null}
                </li>
              );
            })}
          </ul>
          <div className="grid gap-2 border-t border-border/70 pt-3">
            <p className="text-sm text-muted-foreground">
              {linked === 1 ? "1 room is matched" : `${linked} rooms are matched`}
              {creating ? `, ${creating === 1 ? "1 will be created" : `${creating} will be created`}` : ""}. Sizes go to the Rooms page as length by width.
            </p>
            <FormError message={formError} />
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <Button type="button" className="h-11 px-5 text-[15px]" disabled={busy} onClick={() => apply(true)} data-guide="plans.use-sizes">
                {busy ? "Saving" : "Use These Sizes for My Rooms"}
              </Button>
              <button type="button" className="min-h-11 text-sm underline underline-offset-4 disabled:text-muted-foreground" disabled={busy} onClick={() => apply(false)}>
                Link Rooms Only
              </button>
              {done ? (
                <Link href={`/projects/${projectId}/rooms`} className="min-h-11 content-center text-sm font-medium underline underline-offset-4">
                  Open Rooms
                </Link>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
