"use client";

import { upload } from "@vercel/blob/client";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";
import { getUploadPrefix } from "@/app/(app)/projects/actions";
import { choosePlan, setStandingPoint, setStartRoom, startPanoramas } from "@/app/(app)/projects/tour-actions";
import { FormError } from "@/components/form/field";
import { UseAsInspiration } from "@/components/pictures/shop-this-photo";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Pill } from "@/components/ui/panel";
import { Textarea } from "@/components/ui/textarea";
import type { PlanGeometry } from "@/lib/plans/geometry";
import type { Piece } from "@/lib/plans/layout";
import type { SceneFinish } from "@/lib/plans/scene";
import { defaultStandingPoint, distanceToEdge, insidePolygon, roomPolygon, WALL_CLEARANCE_MM, type Point } from "@/lib/tour/geometry";
import { stateLabel, type PanoramaState } from "@/lib/tour/status";
import { cn } from "@/lib/utils";
import type { PanoramaCaptureHandle } from "./panorama-capture";

const CaptureStage = dynamic(() => import("./capture-stage"), { ssr: false });

export type StudioTourRoom = {
  planRoomId: string;
  name: string;
  linked: boolean;
  products: number;
  state: PanoramaState;
  imageSrc: string | null;
  /** The finished picture's id, for Use as Inspiration. */
  pictureId: string | null;
  error: string | null;
  notes: string;
  chosen: Point | null;
  stand: Point;
  costUsd: number | null;
};

const failure = "That did not work. Check your connection and try again.";
const tone: Record<PanoramaState, "neutral" | "brand" | "good" | "warn" | "ink"> = { not_started: "neutral", creating: "ink", ready: "good", out_of_date: "brand", failed: "warn" };

// Refreshes the page every few seconds while rooms are being made.
export function TourWatcher() {
  const router = useRouter();
  useEffect(() => {
    const timer = setInterval(() => router.refresh(), 5000);
    return () => clearInterval(timer);
  }, [router]);
  return null;
}

export function TourStudio({ projectId, planId, plans, plan, pieces, finishes, rooms, startPlanRoomId }: { projectId: string; planId: string; plans: { id: string; name: string }[]; plan: PlanGeometry; pieces: Piece[]; finishes: SceneFinish[]; rooms: StudioTourRoom[]; startPlanRoomId: string | null }) {
  const router = useRouter();
  const planField = useId();
  const [capture, setCapture] = useState<PanoramaCaptureHandle | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [placing, setPlacing] = useState<string | null>(null);
  const [notesOpen, setNotesOpen] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>(() => Object.fromEntries(rooms.map((r) => [r.planRoomId, r.notes])));
  const onReady = useCallback((handle: PanoramaCaptureHandle | null) => setCapture(handle), []);
  const busy = progress !== null;

  // Captures each room's plain 360 degree view from the 3D model in this browser, uploads it, then starts the job
  // that makes the finished pictures.
  async function create(targets: StudioTourRoom[], withNotes: boolean) {
    setError(null);
    if (!capture) return setError("The 3D model is still loading. Try again in a moment.");
    if (!targets.length) return setError("Every room is already up to date or being made.");
    try {
      const prefix = await getUploadPrefix(projectId);
      if (!prefix.ok) return setError(prefix.formError);
      const sent: { planRoomId: string; basePathname: string; notes?: string }[] = [];
      for (const [i, room] of targets.entries()) {
        setProgress(targets.length > 1 ? `Capturing ${room.name}, ${i + 1} of ${targets.length}` : `Capturing ${room.name}`);
        const picture = await capture.capture(room.stand, { width: 2048 });
        const blob = await upload(`${prefix.uploadPrefix}tour/base.jpg`, picture, { access: "private", handleUploadUrl: "/api/uploads", clientPayload: `${projectId}|image`, contentType: "image/jpeg" });
        sent.push({ planRoomId: room.planRoomId, basePathname: blob.pathname, ...(withNotes ? { notes: notes[room.planRoomId] ?? "" } : {}) });
      }
      setProgress("Starting");
      const result = await startPanoramas(projectId, { planId, rooms: sent });
      if (!result.ok) return setError(result.formError);
      toast.success(result.started === 1 ? "1 room is being made. It takes about a minute." : `${result.started} rooms are being made. Each takes about a minute.`);
      setNotesOpen(null);
      router.refresh();
    } catch {
      setError(failure);
    } finally {
      setProgress(null);
    }
  }

  const waiting = rooms.filter((r) => r.state !== "creating" && r.state !== "ready");
  const ready = rooms.filter((r) => r.state === "ready" || r.state === "out_of_date").length;
  const spent = rooms.reduce((sum, r) => sum + (r.costUsd ?? 0), 0);

  return (
    <div className="grid gap-4">
      <CaptureStage plan={plan} pieces={pieces} finishes={finishes} onReady={onReady} />

      <div className="flex flex-wrap items-end justify-between gap-4 rounded-2xl bg-card px-5 py-4 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
        <div className="grid gap-1">
          {plans.length > 1 ? (
            <>
              <label htmlFor={planField} className="text-sm font-medium">
                Floor Plan
              </label>
              <select
                id={planField}
                value={planId}
                disabled={busy}
                onChange={async (e) => {
                  if (!confirm("Build the tour from this plan instead? Pictures made from the current plan will be removed.")) return;
                  const result = await choosePlan(projectId, e.target.value).catch(() => null);
                  if (!result?.ok) return setError(result?.formError ?? failure);
                  router.refresh();
                }}
                className="h-10 min-w-48 rounded-md border border-input bg-card px-3 text-sm"
              >
                {plans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">Built from the plan {plans[0]?.name}.</p>
          )}
          <p className="text-sm text-muted-foreground">
            {ready} of {rooms.length} rooms ready{spent > 0 ? `. Pictures so far cost US$${spent.toFixed(2)}.` : "."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {ready ? (
            <Link href={`/projects/${projectId}/tour/preview`} className="inline-flex h-10 items-center rounded-md px-4 text-sm font-medium ring-1 ring-foreground/12 hover:ring-foreground/30">
              Preview Full Screen
            </Link>
          ) : null}
          <Button type="button" onClick={() => create(waiting, false)} disabled={busy || !capture || !waiting.length}>
            {progress ?? (rooms.some((r) => r.state !== "not_started") ? "Create Remaining Rooms" : "Create Tour for All Rooms")}
          </Button>
        </div>
      </div>
      <FormError message={error} />

      <ul aria-label="Rooms in the tour" className="grid gap-3 md:grid-cols-2">
        {rooms.map((room) => (
          <li key={room.planRoomId} className="overflow-hidden rounded-2xl bg-card shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
            <div className="relative aspect-[2/1] bg-muted">
              {room.imageSrc ? (
                // eslint-disable-next-line @next/next/no-img-element -- private file served by our own route
                <img src={room.imageSrc} alt={`360 degree picture of the ${room.name}, unwrapped`} loading="lazy" className="size-full object-cover" />
              ) : (
                <span className="flex size-full items-center justify-center px-6 text-center text-sm text-muted-foreground">{room.state === "creating" ? "Being made. This page updates by itself." : "No picture yet."}</span>
              )}
            </div>
            <div className="grid gap-3 px-5 py-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-sans text-base font-semibold tracking-normal">{room.name}</h3>
                <Pill tone={tone[room.state]}>{stateLabel[room.state]}</Pill>
              </div>
              <p className="text-[13px] leading-relaxed text-muted-foreground">
                {!room.linked ? "Not linked to a project room on the plan, so it is shown finished but empty." : room.products === 0 ? "No products chosen yet, so it is shown finished but empty." : room.products === 1 ? "Shows 1 chosen product." : `Shows ${room.products} chosen products.`}
                {room.state === "out_of_date" ? " The selections or finishes have changed since this picture was made." : ""}
                {room.state === "failed" && room.error ? ` ${room.error}` : ""}
              </p>
              <div className="flex flex-wrap gap-2">
                {room.state === "out_of_date" ? (
                  <Button type="button" size="sm" onClick={() => create([room], false)} disabled={busy || !capture}>
                    Update Room
                  </Button>
                ) : room.state !== "creating" ? (
                  <Button type="button" size="sm" variant={room.state === "ready" ? "outline" : "default"} onClick={() => (room.state === "ready" ? setNotesOpen(notesOpen === room.planRoomId ? null : room.planRoomId) : create([room], false))} disabled={busy || !capture} aria-expanded={room.state === "ready" ? notesOpen === room.planRoomId : undefined}>
                    {room.state === "ready" ? "Make Again With Notes" : room.state === "failed" ? "Try Again" : "Create Room"}
                  </Button>
                ) : null}
                <Button type="button" size="sm" variant="outline" onClick={() => setPlacing(placing === room.planRoomId ? null : room.planRoomId)} aria-expanded={placing === room.planRoomId} disabled={busy}>
                  Choose Standing Point
                </Button>
                {room.pictureId ? <UseAsInspiration projectId={projectId} source="tour_room" id={room.pictureId} className="self-center" /> : null}
                {room.state === "ready" || room.state === "out_of_date" ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    aria-pressed={startPlanRoomId === room.planRoomId}
                    disabled={busy || startPlanRoomId === room.planRoomId}
                    onClick={async () => {
                      const result = await setStartRoom(projectId, { planRoomId: room.planRoomId }).catch(() => null);
                      if (!result?.ok) return setError(result?.formError ?? failure);
                      router.refresh();
                    }}
                  >
                    {startPlanRoomId === room.planRoomId ? "Tour Starts Here" : "Start the Tour Here"}
                  </Button>
                ) : null}
              </div>
              {notesOpen === room.planRoomId ? (
                <div className="grid gap-2 rounded-xl bg-background/60 p-3 ring-1 ring-foreground/[0.06]">
                  <Label htmlFor={`notes-${room.planRoomId}`}>Notes for This Room</Label>
                  <Textarea id={`notes-${room.planRoomId}`} rows={2} maxLength={1000} value={notes[room.planRoomId] ?? ""} onChange={(e) => setNotes((n) => ({ ...n, [room.planRoomId]: e.target.value }))} placeholder="For example: warmer evening light, sofa facing the window" />
                  <div>
                    <Button type="button" size="sm" onClick={() => create([room], true)} disabled={busy || !capture}>
                      Make This Room Again
                    </Button>
                  </div>
                </div>
              ) : null}
              {placing === room.planRoomId ? (
                <StandingPointPicker
                  plan={plan}
                  roomId={room.planRoomId}
                  initial={room.stand}
                  onCancel={() => setPlacing(null)}
                  onSave={async (point) => {
                    const result = await setStandingPoint(projectId, { planId, planRoomId: room.planRoomId, point }).catch(() => null);
                    if (!result?.ok) return result?.formError ?? failure;
                    setPlacing(null);
                    toast.success(room.state === "not_started" ? "Standing point saved" : "Standing point saved. Make the room again to see the new view.");
                    router.refresh();
                    return null;
                  }}
                />
              ) : null}
            </div>
          </li>
        ))}
      </ul>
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
    if (!el) return;
    const matrix = el.getScreenCTM();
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
