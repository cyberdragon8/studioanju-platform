"use client";

import { Download, Eye, Link2, Maximize2, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { addTourToPresentation, remakeRooms, setStandingPoint, setStartRoom } from "@/app/(app)/projects/tour-actions";
import { FormError } from "@/components/form/field";
import { ShopThisPhoto, UseAsInspiration } from "@/components/pictures/shop-this-photo";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Pill } from "@/components/ui/panel";
import { Textarea } from "@/components/ui/textarea";
import type { PlanGeometry } from "@/lib/plans/geometry";
import { defaultStandingPoint, distanceToEdge, insidePolygon, roomPolygon, WALL_CLEARANCE_MM, type Point } from "@/lib/tour/geometry";
import type { OverviewRoom } from "@/lib/tour/page-data";
import { stateLabel, type PanoramaState } from "@/lib/tour/status";
import type { TourMap, TourView } from "@/lib/tour/view";
import { cn } from "@/lib/utils";
import { TourViewerLoader } from "./tour-viewer-loader";

const failure = "That did not work. Check your connection and try again.";
const tone: Record<PanoramaState, "neutral" | "brand" | "good" | "warn" | "ink"> = { not_started: "neutral", creating: "ink", ready: "good", out_of_date: "brand", failed: "warn" };
const stamp = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Australia/Brisbane" });
const linkButton = "inline-flex h-10 items-center gap-2 rounded-lg px-4 text-sm font-medium ring-1 ring-foreground/12 hover:ring-foreground/30";

type Deck = { id: string; title: string; published: boolean; hasTour: boolean };

export function TourOverview({
  projectId,
  view,
  map,
  rooms,
  presentations,
  plan,
  planId,
  startKey,
  spentUsd,
  busy,
}: {
  projectId: string;
  view: TourView | null;
  map: TourMap | null;
  rooms: OverviewRoom[];
  presentations: Deck[];
  plan: PlanGeometry | null;
  planId: string | null;
  startKey: string | null;
  spentUsd: number;
  busy: boolean;
}) {
  const router = useRouter();
  const viewer = useRef<HTMLDivElement>(null);
  const control = useRef<((roomId: string) => void) | null>(null);
  const [current, setCurrent] = useState<string | null>(view?.startId ?? null);
  const [error, setError] = useState<string | null>(null);
  const made = rooms.filter((r) => r.imageSrc);
  const shared = presentations.find((p) => p.hasTour);

  const open = (key: string) => {
    if (!view?.rooms.some((r) => r.id === key)) return;
    control.current?.(key);
    setCurrent(key);
    viewer.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    viewer.current?.querySelector<HTMLElement>("[role=img]")?.focus({ preventScroll: true });
  };

  return (
    <section aria-labelledby="tour-overview" data-guide="tour.overview" className="rise grid gap-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 id="tour-overview" className="text-2xl leading-tight">
            Your Tour
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {made.length} of {rooms.length} rooms made{spentUsd > 0 ? `. Pictures so far cost US$${spentUsd.toFixed(2)}, about US$0.25 a room.` : "."}
          </p>
        </div>
        <div className="flex flex-wrap gap-2" data-guide="tour.actions">
          {view ? (
            <Link href={`/projects/${projectId}/tour/preview`} className={cn(linkButton, "bg-foreground text-background ring-foreground hover:opacity-90")}>
              <Eye aria-hidden className="size-4" strokeWidth={1.8} />
              Preview as Client
            </Link>
          ) : null}
          {view ? (
            shared ? (
              <Link href={`/projects/${projectId}/presentations/${shared.id}`} className={linkButton}>
                <Link2 aria-hidden className="size-4" strokeWidth={1.8} />
                Share Link
              </Link>
            ) : (
              <AddToPresentation projectId={projectId} roomKey={null} presentations={presentations} label="Share Link" onDone={(id) => router.push(`/projects/${projectId}/presentations/${id}`)} />
            )
          ) : null}
          {view ? (
            <a href={`/api/tour/download/${projectId}`} className={linkButton} download>
              <Download aria-hidden className="size-4" strokeWidth={1.8} />
              Download
            </a>
          ) : null}
        </div>
      </div>
      <FormError message={error} />

      {view ? (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,2.2fr)_minmax(16rem,1fr)]">
          <div ref={viewer}>
            <TourViewerLoader view={view} controlRef={control} onRoomChange={setCurrent} />
          </div>
          <div className="grid content-start gap-3 rounded-2xl bg-card p-4 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]" data-guide="tour.map">
            <h3 className="font-sans text-[15px] font-semibold tracking-normal">Rooms on the Plan</h3>
            {map ? <PlanHotspots map={map} rooms={rooms} current={current} onOpen={open} /> : null}
            <ul className="flex flex-wrap gap-1.5" aria-label="Open a room">
              {rooms.map((room) => (
                <li key={room.key}>
                  <button
                    type="button"
                    disabled={!room.imageSrc}
                    onClick={() => open(room.key)}
                    aria-pressed={current === room.key}
                    className={cn("rounded-full px-3 py-1 text-[13px] font-medium ring-1 transition-colors", current === room.key ? "bg-foreground text-background ring-foreground" : room.imageSrc ? "ring-foreground/15 hover:ring-foreground/40" : "text-muted-foreground ring-foreground/10")}
                  >
                    {room.name}
                  </button>
                </li>
              ))}
            </ul>
            <p className="text-[13px] leading-snug text-muted-foreground">Choose a room to open its 360 view. Rooms not made yet are greyed out.</p>
          </div>
        </div>
      ) : null}

      <ul aria-label="Rooms in the tour" className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3" data-guide="tour.rooms">
        {rooms.map((room) => (
          <RoomCard
            key={room.key}
            projectId={projectId}
            room={room}
            presentations={presentations}
            plan={plan}
            planId={planId}
            isStart={startKey === room.key}
            busy={busy}
            onOpen={() => open(room.key)}
            onError={setError}
            onChanged={() => router.refresh()}
          />
        ))}
      </ul>
    </section>
  );
}

// The plan with a labelled pill on each room. A made room opens in the viewer.
function PlanHotspots({ map, rooms, current, onOpen }: { map: TourMap; rooms: OverviewRoom[]; current: string | null; onOpen: (key: string) => void }) {
  const { minX, minY, maxX, maxY } = map.bounds;
  const pad = 300;
  const width = maxX - minX + pad * 2;
  const height = maxY - minY + pad * 2;
  return (
    <div className="relative">
      <svg viewBox={`${minX - pad} ${minY - pad} ${width} ${height}`} className="h-auto w-full rounded-xl bg-background/70" aria-hidden>
        {map.rooms.map((r) => (
          <polygon key={r.id} points={r.points.map((p) => `${p.x},${p.y}`).join(" ")} className={cn(r.id === current ? "fill-foreground/15" : rooms.find((x) => x.key === r.id)?.imageSrc ? "fill-foreground/[0.06]" : "fill-transparent")} />
        ))}
        {map.walls.map(([x1, y1, x2, y2, t], i) => (
          <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} className="stroke-foreground/70" strokeWidth={Math.max(t, width / 160)} strokeLinecap="square" />
        ))}
      </svg>
      {map.rooms.map((r) => {
        const room = rooms.find((x) => x.key === r.id);
        const cx = r.points.reduce((s, p) => s + p.x, 0) / r.points.length;
        const cy = r.points.reduce((s, p) => s + p.y, 0) / r.points.length;
        return (
          <button
            key={r.id}
            type="button"
            disabled={!room?.imageSrc}
            onClick={() => onOpen(r.id)}
            style={{ left: `${((cx - minX + pad) / width) * 100}%`, top: `${((cy - minY + pad) / height) * 100}%` }}
            className={cn(
              "absolute max-w-[45%] -translate-x-1/2 -translate-y-1/2 truncate rounded-full px-2 py-0.5 text-[11.5px] font-medium shadow-sm ring-1",
              r.id === current ? "bg-foreground text-background ring-foreground" : room?.imageSrc ? "bg-card ring-foreground/20 hover:ring-foreground/50" : "bg-card/70 text-muted-foreground ring-foreground/10",
            )}
            aria-label={room?.imageSrc ? `Open the ${r.name} in 360` : `${r.name}, not made yet`}
          >
            {r.name}
          </button>
        );
      })}
    </div>
  );
}

function RoomCard({
  projectId,
  room,
  presentations,
  plan,
  planId,
  isStart,
  busy,
  onOpen,
  onError,
  onChanged,
}: {
  projectId: string;
  room: OverviewRoom;
  presentations: Deck[];
  plan: PlanGeometry | null;
  planId: string | null;
  isStart: boolean;
  busy: boolean;
  onOpen: () => void;
  onError: (message: string | null) => void;
  onChanged: () => void;
}) {
  const [pending, start] = useTransition();
  const [panel, setPanel] = useState<"notes" | "stand" | null>(null);
  const [notes, setNotes] = useState(room.notes);
  const notesId = useId();
  const creating = room.state === "creating";
  const fromPhotos = room.source === "photos" || (!plan && room.sitePhotos > 0);
  const canMake = room.linked || Boolean(plan);

  const remake = (withNotes: boolean) =>
    start(async () => {
      onError(null);
      const result = await remakeRooms(projectId, { keys: [room.key], ...(withNotes ? { notes } : {}) }).catch(() => null);
      if (!result?.ok) return onError(result?.formError ?? failure);
      toast.success(`The ${room.name} is being made. It takes about a minute.`);
      setPanel(null);
      onChanged();
    });

  const products = room.productNames;
  return (
    <li className="flex flex-col overflow-hidden rounded-2xl bg-card shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
      <div className="relative aspect-[2/1] bg-muted">
        {room.imageSrc ? (
          <button type="button" onClick={onOpen} className="group block size-full" aria-label={`Open the ${room.name} in 360`}>
            {/* eslint-disable-next-line @next/next/no-img-element -- private file served by our own route */}
            <img src={room.imageSrc} alt="" loading="lazy" className="size-full object-cover transition-transform duration-500 group-hover:scale-[1.03] motion-reduce:transition-none" />
            <span className="absolute right-3 bottom-3 inline-flex items-center gap-1.5 rounded-full bg-black/55 px-3 py-1 text-[12px] font-medium text-white backdrop-blur-md">
              <Maximize2 aria-hidden className="size-3.5" />
              360
            </span>
          </button>
        ) : (
          <span className="flex size-full items-center justify-center px-6 text-center text-sm text-muted-foreground">
            {creating ? "Being made. This page updates by itself." : fromPhotos ? `Made from ${room.sitePhotos === 1 ? "1 site photo" : `${room.sitePhotos} site photos`}.` : "No picture yet."}
          </span>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-3 px-5 py-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-sans text-base font-semibold tracking-normal">{room.name}</h3>
          <div className="flex items-center gap-1.5">
            {isStart ? <Pill tone="neutral">Tour Starts Here</Pill> : null}
            <Pill tone={tone[room.state]}>{stateLabel[room.state]}</Pill>
          </div>
        </div>
        <p className="text-[13px] leading-relaxed text-muted-foreground">
          {!room.linked
            ? "Not linked to a project room, so it is shown finished but empty."
            : products.length === 0
              ? "No products chosen yet, so it is shown finished but empty."
              : `${products.length === 1 ? "1 product" : `${products.length} products`}: ${products.slice(0, 3).join(", ")}${products.length > 3 ? ` and ${products.length - 3} more` : ""}.`}
          {room.state === "out_of_date" ? " The selections or finishes have changed since this was made." : ""}
          {room.state === "failed" && room.error ? ` ${room.error}` : ""}
        </p>
        <p className="text-[12.5px] text-muted-foreground">
          {room.generatedAt ? `Last made ${stamp.format(new Date(room.generatedAt))}` : "Not made yet"}
          {room.source === "photos" ? ", from site photos" : room.source === "plan" ? ", from the plan" : ""}
          {room.costUsd != null && room.costUsd > 0 ? `, US$${room.costUsd.toFixed(2)}` : ""}
        </p>

        <div className="mt-auto flex flex-wrap items-center gap-2" data-guide="tour.room-actions">
          {room.imageSrc ? (
            <Button type="button" size="sm" onClick={onOpen}>
              Open 360
            </Button>
          ) : null}
          {!creating && canMake ? (
            <Button type="button" size="sm" variant={room.imageSrc ? "outline" : "default"} onClick={() => remake(false)} disabled={pending || busy}>
              <RefreshCw aria-hidden />
              {room.state === "failed" ? "Try Again" : room.imageSrc ? "Remake" : "Make This Room"}
            </Button>
          ) : null}
          {!creating && canMake ? (
            <Button type="button" size="sm" variant="outline" onClick={() => setPanel(panel === "notes" ? null : "notes")} aria-expanded={panel === "notes"} disabled={pending}>
              Refine With Notes
            </Button>
          ) : null}
          {room.pictureId ? <ShopThisPhoto projectId={projectId} source="tour_room" id={room.pictureId} guide={false} className="self-center">Shop This View</ShopThisPhoto> : null}
          {room.imageSrc ? <AddToPresentation projectId={projectId} roomKey={room.key} presentations={presentations} label="Add to Presentation" /> : null}
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]">
          {plan && planId && room.stand ? (
            <button type="button" className="font-medium underline-offset-4 hover:underline" onClick={() => setPanel(panel === "stand" ? null : "stand")} aria-expanded={panel === "stand"}>
              Choose Standing Point
            </button>
          ) : null}
          {room.imageSrc && !isStart ? (
            <button
              type="button"
              className="font-medium underline-offset-4 hover:underline"
              onClick={() =>
                start(async () => {
                  const result = await setStartRoom(projectId, { planRoomId: room.key }).catch(() => null);
                  if (!result?.ok) return onError(result?.formError ?? failure);
                  onChanged();
                })
              }
            >
              Start the Tour Here
            </button>
          ) : null}
          {room.pictureId ? <UseAsInspiration projectId={projectId} source="tour_room" id={room.pictureId} /> : null}
        </div>

        {panel === "notes" ? (
          <div className="grid gap-2 rounded-xl bg-background/60 p-3 ring-1 ring-foreground/[0.06]">
            <Label htmlFor={notesId}>Notes for This Room</Label>
            <Textarea id={notesId} rows={2} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="For example: warmer evening light, sofa facing the window" />
            <div>
              <Button type="button" size="sm" onClick={() => remake(true)} disabled={pending || busy}>
                Remake With These Notes
              </Button>
            </div>
          </div>
        ) : null}
        {panel === "stand" && plan && planId && room.stand ? (
          <StandingPointPicker
            plan={plan}
            roomId={room.key}
            initial={room.stand}
            onCancel={() => setPanel(null)}
            onSave={async (point) => {
              const result = await setStandingPoint(projectId, { planId, planRoomId: room.key, point }).catch(() => null);
              if (!result?.ok) return result?.formError ?? failure;
              setPanel(null);
              toast.success(room.state === "not_started" ? "Standing point saved" : "Standing point saved. Remake the room to see the new view.");
              onChanged();
              return null;
            }}
          />
        ) : null}
      </div>
    </li>
  );
}

// Adds the tour to a presentation, opening at this room when given one. With no presentations yet, it links to
// Presentations to make one.
function AddToPresentation({ projectId, roomKey, presentations, label, onDone }: { projectId: string; roomKey: string | null; presentations: Deck[]; label: string; onDone?: (presentationId: string) => void }) {
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState(presentations[0]?.id ?? "");
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const field = useId();
  if (!presentations.length) {
    return (
      <Link href={`/projects/${projectId}/presentations`} className="inline-flex h-8 items-center rounded-lg px-3 text-[0.8rem] font-medium ring-1 ring-foreground/12 hover:ring-foreground/30">
        {label}
      </Link>
    );
  }
  return (
    <div className="relative">
      <Button type="button" size={roomKey ? "sm" : "default"} variant="outline" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        {roomKey ? null : <Link2 aria-hidden />}
        {label}
      </Button>
      {open ? (
        <div className="absolute right-0 z-20 mt-2 grid w-72 gap-2 rounded-xl bg-popover p-3 text-popover-foreground shadow-lg ring-1 ring-foreground/10">
          <label htmlFor={field} className="text-sm font-medium">
            {roomKey ? "Add the tour, opening in this room, to" : "Add the tour to a presentation, then share its link"}
          </label>
          <select id={field} value={choice} onChange={(e) => setChoice(e.target.value)} className="h-10 rounded-md border border-input bg-card px-3 text-sm">
            {presentations.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
                {p.published ? "" : " (draft)"}
              </option>
            ))}
          </select>
          <FormError message={error} />
          <Button
            type="button"
            size="sm"
            disabled={pending || !choice}
            onClick={() =>
              start(async () => {
                setError(null);
                const result = await addTourToPresentation(projectId, { presentationId: choice, key: roomKey }).catch(() => null);
                if (!result?.ok) return setError(result?.formError ?? failure);
                toast.success("Added to the presentation");
                setOpen(false);
                onDone?.(choice);
              })
            }
          >
            Add to Presentation
          </Button>
        </div>
      ) : null}
    </div>
  );
}

// The plan with one room picked out. Tap or drag inside the room to choose where the camera stands.
function StandingPointPicker({ plan, roomId, initial, onSave, onCancel }: { plan: PlanGeometry; roomId: string; initial: Point; onSave: (point: Point | null) => Promise<string | null>; onCancel: () => void }) {
  const svg = useRef<SVGSVGElement>(null);
  const [point, setPoint] = useState<Point>(initial);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const dragging = useRef(false);
  const room = plan.rooms.find((r) => r.id === roomId)!;
  const polygon = roomPolygon(room);
  const xs = polygon.map((p) => p.x);
  const ys = polygon.map((p) => p.y);
  const pad = 600;
  const box = { x: Math.min(...xs) - pad, y: Math.min(...ys) - pad, w: Math.max(...xs) - Math.min(...xs) + pad * 2, h: Math.max(...ys) - Math.min(...ys) + pad * 2 };
  const unit = Math.max(box.w, box.h) / 100;

  const place = (clientX: number, clientY: number) => {
    const el = svg.current;
    const matrix = el?.getScreenCTM();
    if (!matrix) return;
    const p = new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse());
    const next = { x: Math.round(p.x / 50) * 50, y: Math.round(p.y / 50) * 50 };
    if (insidePolygon(next, polygon) && distanceToEdge(next, polygon) >= WALL_CLEARANCE_MM) {
      setPoint(next);
      setError(null);
    }
  };

  const save = async (value: Point | null) => {
    setSaving(true);
    const problem = await onSave(value);
    setSaving(false);
    if (problem) setError(problem);
  };

  return (
    <div className="grid gap-3 rounded-xl bg-background/60 p-3 ring-1 ring-foreground/[0.06]">
      <p className="text-[13px] text-muted-foreground">Tap or drag inside the room to choose where the camera stands. The view is taken at eye height.</p>
      <svg
        ref={svg}
        viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`}
        className="aspect-[4/3] w-full touch-none rounded-lg bg-card ring-1 ring-foreground/10"
        role="application"
        aria-label={`Plan of the ${room.name}. Tap to choose where the camera stands.`}
        onPointerDown={(e) => {
          dragging.current = true;
          (e.currentTarget as Element).setPointerCapture(e.pointerId);
          place(e.clientX, e.clientY);
        }}
        onPointerMove={(e) => dragging.current && place(e.clientX, e.clientY)}
        onPointerUp={() => (dragging.current = false)}
      >
        {plan.rooms.map((r) => (
          <polygon key={r.id} points={roomPolygon(r).map((p) => `${p.x},${p.y}`).join(" ")} className={cn(r.id === roomId ? "fill-foreground/[0.08]" : "fill-transparent")} />
        ))}
        {plan.walls.map((w) => (
          <line key={w.id} x1={w.x1} y1={w.y1} x2={w.x2} y2={w.y2} className="stroke-foreground/70" strokeWidth={w.thickness} strokeLinecap="square" />
        ))}
        <circle cx={point.x} cy={point.y} r={unit * 2.4} className="fill-foreground stroke-background" strokeWidth={unit * 0.8} />
      </svg>
      <FormError message={error} />
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" onClick={() => save(point)} disabled={saving}>
          Save Standing Point
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => {
            setPoint(defaultStandingPoint(room));
            save(null);
          }}
          disabled={saving}
        >
          Use the Middle of the Room
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel} disabled={saving}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
