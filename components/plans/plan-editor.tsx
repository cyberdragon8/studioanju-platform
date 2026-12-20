"use client";

import { Box as BoxIcon, DoorOpen, Ruler, Sofa, Sparkles, Undo2, Waypoints } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { savePlacements } from "@/app/(app)/projects/layout-actions";
import { autoPlaceFurniture, savePlan } from "@/app/(app)/projects/plan-actions";
import { FormError } from "@/components/form/field";
import { HelpTip } from "@/components/help-tip";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { newId, planBounds, rescalePlan, roomAreaM2, snap, tidyPlan, wallLength, type Opening, type PlanGeometry, type PlanRoom, type Wall } from "@/lib/plans/geometry";
import { confidenceWord, describeScale, distance, metresText, NEEDS_CHECK_BELOW, parseLength, referenceFactor, scaleTrust, type Point } from "@/lib/plans/scale";
import { corners, layoutWarnings, normaliseRotation, pieceBox, pieceFromTray, quarterTurn, scalePlacements, toPlacementInput, walkwayBlocked, walkwayBox, type Piece, type TrayItem } from "@/lib/plans/layout";
import type { TipKey } from "@/lib/help/tips";
import { cn } from "@/lib/utils";

type Selection = { kind: "wall" | "room" | "opening" | "piece"; id: string } | null;
type Mode = "walls" | "openings" | "measure" | "furniture";
const modes: { id: Mode; label: string; icon: typeof Ruler }[] = [
  { id: "walls", label: "Edit Walls", icon: Waypoints },
  { id: "openings", label: "Doors and Windows", icon: DoorOpen },
  { id: "measure", label: "Measure", icon: Ruler },
  { id: "furniture", label: "Furniture", icon: Sofa },
];
const trustText = { good: "Reliable", fair: "Check One Length", guess: "Needs Setting" } as const;
type Drag =
  | { kind: "wall-end"; id: string; end: 1 | 2 }
  | { kind: "room-move"; id: string; dx: number; dy: number }
  | { kind: "room-size"; id: string }
  | { kind: "piece"; id: string; dx: number; dy: number }
  | null;

// A wall or opening drawn as a four cornered shape of real thickness, so it has a proper area to click and focus.
function band(x1: number, y1: number, x2: number, y2: number, width: number) {
  const length = Math.hypot(x2 - x1, y2 - y1) || 1;
  const nx = (-(y2 - y1) / length) * (width / 2);
  const ny = ((x2 - x1) / length) * (width / 2);
  return `${x1 + nx},${y1 + ny} ${x2 + nx},${y2 + ny} ${x2 - nx},${y2 - ny} ${x1 - nx},${y1 - ny}`;
}

// Moves or resizes a room, taking its outline along when it has one.
function reshapeRoom(room: PlanRoom, patch: Partial<PlanRoom>): PlanRoom {
  const next = { ...room, ...patch };
  if (!room.outline) return next;
  const sx = next.width / room.width;
  const sy = next.depth / room.depth;
  return { ...next, outline: room.outline.map(([x, y]) => [Math.round(next.x + (x - room.x) * sx), Math.round(next.y + (y - room.y) * sy)] as [number, number]) };
}

const metres = (mm: number) => `${Number((mm / 1000).toFixed(2))} m`;
const points = (list: [number, number][]) => list.map(([x, y]) => `${x},${y}`).join(" ");
const TRAY_TYPE = "application/x-studio-anju-piece";
type LayoutSave = "idle" | "waiting" | "saving" | "saved" | "error";
const link = "text-sm underline underline-offset-4 disabled:text-muted-foreground disabled:no-underline";

// A whole number field in millimetres that only commits values inside its range and says why otherwise.
function MmField({ label, value, min, max, tip, onCommit }: { label: string; value: number; min: number; max: number; tip?: TipKey; onCommit: (value: number) => void }) {
  const id = useId();
  const [text, setText] = useState(String(value));
  const [shown, setShown] = useState(value);
  if (value !== shown) {
    // The value changed from outside this field, for example by dragging on the plan.
    setShown(value);
    setText(String(value));
  }
  const parsed = /^-?\d+$/.test(text.trim()) ? Number(text) : null;
  const error = parsed === null ? "Enter a whole number of millimetres" : parsed < min || parsed > max ? `Enter between ${min.toLocaleString("en-AU")} and ${max.toLocaleString("en-AU")}` : null;
  return (
    <div className="grid gap-1">
      <div className="flex min-h-6 items-center gap-1.5">
        <label htmlFor={id} className="text-sm font-medium">
          {label}
        </label>
        {tip ? <HelpTip tip={tip} /> : null}
      </div>
      <Input
        id={id}
        inputMode="numeric"
        value={text}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        className="bg-card"
        onChange={(e) => {
          setText(e.target.value);
          const next = /^-?\d+$/.test(e.target.value.trim()) ? Number(e.target.value) : null;
          if (next !== null && next >= min && next <= max) {
            setShown(next);
            onCommit(next);
          }
        }}
      />
      <div className="min-h-5">
        {error ? (
          <p id={`${id}-error`} role="alert" className="text-sm font-medium text-destructive">
            {error}
          </p>
        ) : null}
      </div>
    </div>
  );
}

export function PlanEditor({
  projectId,
  planId,
  initialName,
  initialGeometry,
  projectRooms,
  scaleConfirmed,
  sourceImageUrl,
  tray,
  initialPieces,
  viewHref = null,
}: {
  projectId: string;
  planId: string;
  initialName: string;
  initialGeometry: PlanGeometry;
  projectRooms: { id: string; name: string }[];
  scaleConfirmed: boolean;
  // The uploaded plan, when it is an image, so it can be shown underneath for tracing.
  sourceImageUrl: string | null;
  // The selected products that can be placed, and the pieces already on the plan.
  tray: TrayItem[];
  initialPieces: Piece[];
  // The 3D view of this plan, once it has walls.
  viewHref?: string | null;
}) {
  const router = useRouter();
  const svg = useRef<SVGSVGElement>(null);
  const nameId = useId();
  const [plan, setPlan] = useState(initialGeometry);
  const [name, setName] = useState(initialName);
  const [selection, setSelection] = useState<Selection>(null);
  const [drawing, setDrawing] = useState<{ x: number; y: number } | null | "armed">(null);
  const [drag, setDrag] = useState<Drag>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [scaleSet, setScaleSet] = useState(scaleConfirmed);
  const [trueLength, setTrueLength] = useState("");
  const [underlayOn, setUnderlayOn] = useState(Boolean(sourceImageUrl && initialGeometry.underlay));
  // Height over width of the uploaded image, known once the browser has loaded it.
  const [underlayRatio, setUnderlayRatio] = useState<number | null>(null);
  // Editing the drawing, or laying out furniture on it.
  const [mode, setMode] = useState<Mode>("walls");
  // Doors and Windows: the kind of opening the next click on a wall adds.
  const [adding, setAdding] = useState<"door" | "window" | null>(null);
  // Measure: the two ends of the length being measured.
  const [measure, setMeasure] = useState<{ a: Point | null; b: Point | null }>({ a: null, b: null });
  const [realLength, setRealLength] = useState("");
  // Place Furniture Automatically: the layout before, for Undo.
  const [undoPieces, setUndoPieces] = useState<Piece[] | null>(null);
  const [placing, setPlacing] = useState(false);
  const [pieces, setPieces] = useState(initialPieces);
  const [layoutVersion, setLayoutVersion] = useState(0);
  const [layoutSave, setLayoutSave] = useState<LayoutSave>("idle");
  const [walkways, setWalkways] = useState(true);
  const warnings = useMemo(() => layoutWarnings(pieces.map(pieceBox), plan.walls), [pieces, plan.walls]);
  // The view is fixed while dragging so the plan does not jump around under the pointer.
  const [frozenView, setFrozenView] = useState<ReturnType<typeof planBounds> | null>(null);

  const bounds = frozenView ?? planBounds(plan);
  const pad = Math.max(600, (bounds.maxX - bounds.minX) * 0.06);
  const view = { x: bounds.minX - pad, y: bounds.minY - pad, w: bounds.maxX - bounds.minX + pad * 2, h: bounds.maxY - bounds.minY + pad * 2 };
  // How many plan millimetres one screen pixel covers. Labels, handles and line weights are sized with it,
  // so they stay readable and easy to grab whether the drawing is 350 pixels wide on a phone or 1,000 on a desk.
  const [pixels, setPixels] = useState(1000);
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const measure = () => setPixels(Math.max(280, el.clientWidth));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  // Narrow screens get slightly larger marks, since they are worked with a finger.
  const unit = (view.w / pixels) * (pixels < 600 ? 1.15 : 1);

  const change = (next: PlanGeometry) => {
    setPlan(next);
    setDirty(true);
  };
  const updateWall = (id: string, patch: Partial<Wall>) => change({ ...plan, walls: plan.walls.map((w) => (w.id === id ? { ...w, ...patch } : w)) });
  const updateRoom = (id: string, patch: Partial<PlanRoom>) => change({ ...plan, rooms: plan.rooms.map((r) => (r.id === id ? reshapeRoom(r, patch) : r)) });
  // Furniture saves by itself a moment after each change, separately from the drawing.
  // The layout waiting to be sent, so it is still sent if the editor closes before the moment has passed.
  const pending = useRef<Piece[] | null>(null);
  const changePieces = (next: Piece[]) => {
    setPieces(next);
    setLayoutVersion((v) => v + 1);
    setLayoutSave("waiting");
  };
  const updatePiece = (id: string, patch: Partial<Pick<Piece, "x" | "y" | "rotation">>) => changePieces(pieces.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  useEffect(() => {
    if (layoutVersion === 0) return;
    pending.current = pieces;
    const timer = setTimeout(async () => {
      pending.current = null;
      setLayoutSave("saving");
      const result = await savePlacements(projectId, planId, pieces.map(toPlacementInput)).catch(() => null);
      setLayoutSave(result?.ok ? "saved" : "error");
    }, 700);
    return () => clearTimeout(timer);
  }, [layoutVersion, pieces, projectId, planId]);
  useEffect(
    () => () => {
      if (pending.current) void savePlacements(projectId, planId, pending.current.map(toPlacementInput)).catch(() => null);
    },
    [projectId, planId],
  );
  const updateOpening = (id: string, patch: Partial<Opening>) => change({ ...plan, openings: plan.openings.map((o) => (o.id === id ? { ...o, ...patch } : o)) });

  const point = (event: { clientX: number; clientY: number }, grid = 50) => {
    const matrix = svg.current?.getScreenCTM();
    if (!matrix) return { x: 0, y: 0 };
    const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    return { x: snap(p.x, grid), y: snap(p.y, grid) };
  };

  // Puts a selected product on the plan: where it was dropped, or in the middle of its room.
  function placeFromTray(item: TrayItem, at?: { x: number; y: number }) {
    const room = plan.rooms.find((r) => r.id === item.planRoomId);
    const already = pieces.filter((p) => p.slotOptionId === item.slotOptionId).length;
    const centre = at ?? (room ? { x: room.x + room.width / 2, y: room.y + room.depth / 2 } : { x: view.x + view.w / 2, y: view.y + view.h / 2 });
    // A second copy of the same piece lands a little to the side, so it does not hide the first.
    const nudge = at ? 0 : already * 300;
    const piece = pieceFromTray(item, crypto.randomUUID(), { x: snap(centre.x + nudge, 10), y: snap(centre.y + nudge, 10) });
    changePieces([...pieces, piece]);
    setSelection({ kind: "piece", id: piece.id });
  }

  // Pulls a point onto a nearby wall end, so walls join up cleanly.
  const magnet = (p: { x: number; y: number }, ignoreWall?: string) => {
    for (const w of plan.walls) {
      if (w.id === ignoreWall) continue;
      for (const end of [{ x: w.x1, y: w.y1 }, { x: w.x2, y: w.y2 }]) if (Math.hypot(end.x - p.x, end.y - p.y) <= 200) return end;
    }
    return p;
  };
  // Keeps a wall square to the page when it is nearly horizontal or vertical.
  const square = (p: { x: number; y: number }, anchor: { x: number; y: number }) => ({ x: Math.abs(p.x - anchor.x) <= 150 ? anchor.x : p.x, y: Math.abs(p.y - anchor.y) <= 150 ? anchor.y : p.y });

  function onPointerMove(event: React.PointerEvent) {
    if (!drag) return;
    const p = point(event);
    if (drag.kind === "wall-end") {
      const wall = plan.walls.find((w) => w.id === drag.id);
      if (!wall) return;
      const anchor = drag.end === 1 ? { x: wall.x2, y: wall.y2 } : { x: wall.x1, y: wall.y1 };
      const target = magnet(square(p, anchor), wall.id);
      updateWall(wall.id, drag.end === 1 ? { x1: target.x, y1: target.y } : { x2: target.x, y2: target.y });
    } else if (drag.kind === "piece") {
      const fine = point(event, 10);
      updatePiece(drag.id, { x: fine.x - drag.dx, y: fine.y - drag.dy });
    }
    else if (drag.kind === "room-move") updateRoom(drag.id, { x: p.x - drag.dx, y: p.y - drag.dy });
    else {
      const room = plan.rooms.find((r) => r.id === drag.id);
      if (room) updateRoom(room.id, { width: Math.max(300, p.x - room.x), depth: Math.max(300, p.y - room.y) });
    }
  }

  const startDrag = (event: React.PointerEvent, next: NonNullable<Drag>) => {
    event.stopPropagation();
    (event.target as Element).setPointerCapture?.(event.pointerId);
    setFrozenView(planBounds(plan));
    setDrag(next);
  };
  const endDrag = () => {
    setDrag(null);
    setFrozenView(null);
  };

  function onCanvasClick(event: React.MouseEvent) {
    if (mode === "measure") {
      const p = magnet(point(event, 10));
      setMeasure((m) => (!m.a || m.b ? { a: p, b: null } : { a: m.a, b: p }));
      return;
    }
    if (drawing === null) return setSelection(null);
    const p = magnet(point(event));
    if (drawing === "armed") return setDrawing(p);
    const end = magnet(square(p, drawing));
    if (Math.hypot(end.x - drawing.x, end.y - drawing.y) >= 100) {
      const wall: Wall = { id: newId("w"), x1: drawing.x, y1: drawing.y, x2: end.x, y2: end.y, thickness: 90, external: false };
      change({ ...plan, walls: [...plan.walls, wall] });
      setSelection({ kind: "wall", id: wall.id });
    }
    setDrawing(null);
  }

  const selectedWall = selection?.kind === "wall" ? plan.walls.find((w) => w.id === selection.id) : undefined;
  const selectedRoom = selection?.kind === "room" ? plan.rooms.find((r) => r.id === selection.id) : undefined;
  const selectedOpening = selection?.kind === "opening" ? plan.openings.find((o) => o.id === selection.id) : undefined;
  const selectedPiece = selection?.kind === "piece" ? pieces.find((p) => p.id === selection.id) : undefined;
  const pieceWarning = selectedPiece ? warnings.get(selectedPiece.id) : undefined;
  const needsLook = pieces.filter((p) => {
    const w = warnings.get(p.id);
    return w && (w.hitsWall || w.overlaps.length);
  });
  const nameOf = (id: string) => pieces.find((p) => p.id === id)?.name ?? "another piece";
  const trayRooms = [...new Set(tray.map((t) => t.roomName))];
  const openingWall = selectedOpening ? plan.walls.find((w) => w.id === selectedOpening.wallId) : undefined;

  const problems = useMemo(() => {
    const list: string[] = [];
    if (name.trim().length < 2) list.push("Give the plan a name.");
    if (!plan.walls.length) list.push("Draw at least one wall before saving.");
    if (plan.walls.length > 400 || plan.openings.length > 400 || plan.rooms.length > 80) list.push("This plan has too many parts to save. Remove some walls, openings or rooms.");
    if (plan.rooms.some((r) => !r.name.trim())) list.push("Every room needs a name.");
    return list;
  }, [name, plan]);

  async function save() {
    setFormError(null);
    if (problems.length) return setFormError(problems[0]);
    setSaving(true);
    const result = await savePlan(projectId, planId, { name: name.trim(), geometry: tidyPlan(plan), scaleConfirmed: scaleSet }).catch(() => null);
    setSaving(false);
    if (!result) return setFormError("That did not save. Check your connection and try again.");
    if (!result.ok) return setFormError(result.formError);
    setPlan(tidyPlan(plan));
    setDirty(false);
    toast.success("Plan saved");
    router.refresh();
  }

  function addOpening(wall: Wall, type: "door" | "window") {
    const length = wallLength(wall);
    const width = Math.min(type === "door" ? 820 : 1500, Math.max(200, length - 200));
    const opening: Opening = { id: newId("o"), wallId: wall.id, type, offset: Math.max(0, snap((length - width) / 2, 10)), width, head: type === "door" ? 2040 : 2100, sill: type === "door" ? 0 : 900 };
    change({ ...plan, openings: [...plan.openings, opening] });
    setSelection({ kind: "opening", id: opening.id });
  }

  function applyTrueLength(wall: Wall) {
    const real = Number(trueLength);
    const drawn = wallLength(wall);
    if (!/^\d+$/.test(trueLength.trim()) || real < 300 || real > 100_000 || !drawn) return setFormError("Enter the wall's real length in whole millimetres, between 300 and 100,000.");
    setFormError(null);
    change({ ...rescalePlan(plan, real / drawn), scale: { source: "reference", samples: 0, spread: 0, referenceMm: real } });
    if (pieces.length) changePieces(scalePlacements(pieces, real / drawn));
    setScaleSet(true);
    setTrueLength("");
    toast.success("Whole plan rescaled");
  }

  const measured = measure.a && measure.b ? distance(measure.a, measure.b) : null;
  // Sets the scale from a length measured on the plan.
  function applyMeasured() {
    const real = parseLength(realLength);
    const factor = real && measured ? referenceFactor(measured, real) : null;
    if (!real || !factor) return setFormError("Enter the real length, such as 4.2 m or 4200.");
    setFormError(null);
    change({ ...rescalePlan(plan, factor), scale: { source: "reference", samples: 0, spread: 0, referenceMm: real } });
    if (pieces.length) changePieces(scalePlacements(pieces, factor));
    setMeasure({ a: measure.a ? { x: Math.round(measure.a.x * factor), y: Math.round(measure.a.y * factor) } : null, b: measure.b ? { x: Math.round(measure.b.x * factor), y: Math.round(measure.b.y * factor) } : null });
    setScaleSet(true);
    setRealLength("");
    toast.success("Whole plan rescaled. Save the plan to keep it.");
  }

  // Adds a door or window where the wall was clicked.
  function addOpeningAt(wall: Wall, event: React.MouseEvent, type: "door" | "window") {
    const p = point(event, 10);
    const length = wallLength(wall);
    const width = Math.min(type === "door" ? 820 : 1500, Math.max(200, length - 200));
    const t = Math.max(0, Math.min(1, ((p.x - wall.x1) * (wall.x2 - wall.x1) + (p.y - wall.y1) * (wall.y2 - wall.y1)) / Math.max(1, length * length)));
    const offset = Math.max(0, Math.min(length - width, snap(t * length - width / 2, 10)));
    const opening: Opening = { id: newId("o"), wallId: wall.id, type, offset, width, head: type === "door" ? 2040 : 2100, sill: type === "door" ? 0 : 900 };
    change({ ...plan, openings: [...plan.openings, opening] });
    setSelection({ kind: "opening", id: opening.id });
  }

  // Place Furniture Automatically: anything waiting to save is saved first, so the placing starts from the plan as shown.
  async function placeAutomatically(roomId?: string) {
    setFormError(null);
    if (dirty) {
      if (problems.length) return setFormError(problems[0]);
      const saved = await savePlan(projectId, planId, { name: name.trim(), geometry: tidyPlan(plan), scaleConfirmed: scaleSet }).catch(() => null);
      if (!saved?.ok) return setFormError(saved && !saved.ok ? saved.formError : "Save the plan first, then try again.");
      setDirty(false);
    }
    setPlacing(true);
    if (pending.current) {
      const waiting = pending.current;
      pending.current = null;
      await savePlacements(projectId, planId, waiting.map(toPlacementInput)).catch(() => null);
    }
    const result = await autoPlaceFurniture(projectId, planId, roomId).catch(() => null);
    setPlacing(false);
    if (!result) return setFormError("That did not work. Check your connection and try again.");
    if (!result.ok) return setFormError(result.formError);
    setUndoPieces(pieces);
    setPieces(result.pieces);
    setSelection(null);
    setLayoutSave("saved");
    const look = result.rooms.flatMap((r) => r.needsLook);
    toast.success(result.placed === 1 ? "1 piece placed" : `${result.placed} pieces placed`, { description: look.length ? `Have a look at: ${look.join(", ")}.` : "Drag any piece to move it." });
  }

  function undoAutoPlace() {
    if (!undoPieces) return;
    changePieces(undoPieces);
    setUndoPieces(null);
    toast.success("Furniture put back where it was");
  }

  const switchMode = (next: Mode) => {
    setMode(next);
    setSelection(null);
    setDrawing(null);
    setAdding(null);
    if (next !== "measure") setMeasure({ a: null, b: null });
  };

  const keySelect = (next: NonNullable<Selection>) => (event: React.KeyboardEvent) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      setSelection(next);
    }
  };

  return (
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="min-w-0">
        <div className="mb-3 grid gap-2.5" data-guide="plans.toolbar">
          <div className="flex flex-wrap items-center gap-2">
            <div role="group" aria-label="Editing mode" className="flex flex-wrap gap-1 rounded-lg bg-muted/70 p-1">
              {modes.map((m) => {
                const Icon = m.icon;
                return (
                  <Button key={m.id} type="button" className="gap-1.5 pointer-coarse:h-11" variant={mode === m.id ? "default" : "ghost"} aria-pressed={mode === m.id} onClick={() => switchMode(m.id)}>
                    <Icon aria-hidden className="size-4" strokeWidth={1.8} />
                    {m.label}
                  </Button>
                );
              })}
            </div>
            {viewHref ? (
              <Link href={viewHref} className="inline-flex h-9 items-center gap-1.5 rounded-md px-3.5 text-sm font-medium ring-1 ring-inset ring-foreground/15 transition-colors hover:ring-foreground/35 pointer-coarse:h-11">
                <BoxIcon aria-hidden className="size-4" strokeWidth={1.8} />
                3D View
              </Link>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            {mode === "walls" ? (
              <div className="flex flex-wrap gap-1.5">
                <Button type="button" variant={drawing !== null ? "default" : "outline"} onClick={() => setDrawing(drawing === null ? "armed" : null)}>
                  {drawing !== null ? "Cancel Drawing" : "Draw a Wall"}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    const room: PlanRoom = { id: newId("r"), name: "New Room", roomId: null, x: snap(bounds.minX), y: snap(bounds.maxY + 600), width: 4000, depth: 3500 };
                    change({ ...plan, rooms: [...plan.rooms, room] });
                    setSelection({ kind: "room", id: room.id });
                  }}
                >
                  Add a Room Label
                </Button>
              </div>
            ) : null}
            {mode === "openings" ? (
              <div role="group" aria-label="Add an opening" className="flex flex-wrap gap-1.5">
                <Button type="button" variant={adding === "door" ? "default" : "outline"} aria-pressed={adding === "door"} onClick={() => setAdding(adding === "door" ? null : "door")}>
                  Add a Door
                </Button>
                <Button type="button" variant={adding === "window" ? "default" : "outline"} aria-pressed={adding === "window"} onClick={() => setAdding(adding === "window" ? null : "window")}>
                  Add a Window
                </Button>
              </div>
            ) : null}
            {mode === "furniture" ? (
              <div className="flex flex-wrap items-center gap-1.5" data-guide="plans.auto-place">
                <Button type="button" className="gap-1.5" disabled={placing || !tray.length} onClick={() => placeAutomatically()}>
                  <Sparkles aria-hidden className="size-4" strokeWidth={1.8} />
                  {placing ? "Placing" : "Place Furniture Automatically"}
                </Button>
                <HelpTip tip="plan.autoPlace" />
                {undoPieces ? (
                  <Button type="button" variant="outline" className="gap-1.5" onClick={undoAutoPlace}>
                    <Undo2 aria-hidden className="size-4" />
                    Undo
                  </Button>
                ) : null}
              </div>
            ) : null}
            <p role="status" className="text-sm text-muted-foreground">
              {mode === "furniture"
                ? "Drag a piece from the list onto the plan, or choose Place. Drag pieces to move them."
                : mode === "measure"
                  ? !measure.a
                    ? "Click where the length starts. Points snap to wall ends and corners."
                    : !measure.b
                      ? "Click where the length ends."
                      : `${metresText(measured ?? 0)}. Click again to measure another length.`
                  : mode === "openings"
                    ? adding
                      ? `Click a wall where the ${adding} goes.`
                      : "Click a door or window to change it, or choose Add a Door or Add a Window."
                    : drawing === "armed"
                      ? "Click where the wall starts."
                      : drawing
                        ? "Click where the wall ends."
                        : "Click a wall, room, door or window to edit it. Drag the round handles to reshape."}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm" data-guide="plans.scale">
            <Ruler aria-hidden className="size-3.5 text-muted-foreground" />
            <span>
              <span className="font-medium">Scale: </span>
              <span className="text-muted-foreground">{describeScale(plan.scale, scaleSet)}</span>
            </span>
            <span className={cn("rounded-md px-1.5 py-0.5 text-xs font-medium", scaleTrust(plan.scale, scaleSet) === "guess" ? "bg-clay/12 text-clay" : "bg-muted text-muted-foreground")}>{trustText[scaleTrust(plan.scale, scaleSet)]}</span>
            {mode !== "measure" ? (
              <button type="button" className={link} onClick={() => switchMode("measure")}>
                Set the Scale
              </button>
            ) : null}
          </div>
        </div>
        <svg
          ref={svg}
          role="group"
          aria-label="Floor plan drawing"
          viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
          className={cn("aspect-[4/3] w-full touch-none rounded-xl border border-border bg-card", (drawing !== null || mode === "measure") && "cursor-crosshair")}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onClick={onCanvasClick}
          onDragOver={(e) => {
            if (mode === "furniture" && e.dataTransfer.types.includes(TRAY_TYPE)) e.preventDefault();
          }}
          onDrop={(e) => {
            const item = tray.find((t) => t.slotOptionId === e.dataTransfer.getData(TRAY_TYPE));
            if (!item) return;
            e.preventDefault();
            placeFromTray(item, point(e, 10));
          }}
        >
          {underlayOn && sourceImageUrl && plan.underlay && underlayRatio ? (
            <image href={sourceImageUrl} x={plan.underlay.x} y={plan.underlay.y} width={plan.underlay.width} height={plan.underlay.width * underlayRatio} opacity={0.45} preserveAspectRatio="none" pointerEvents="none" aria-hidden />
          ) : null}
          {plan.rooms.map((room) => {
            const on = selection?.kind === "room" && selection.id === room.id;
            // A room with its own outline is drawn in that shape. Otherwise it is its rectangle.
            const shape = room.outline ?? [[room.x, room.y], [room.x + room.width, room.y], [room.x + room.width, room.y + room.depth], [room.x, room.y + room.depth]];
            return (
              <g key={room.id}>
                <polygon
                  points={shape.map(([x, y]) => `${x},${y}`).join(" ")}
                  role="button"
                  tabIndex={mode === "walls" ? 0 : -1}
                  pointerEvents={mode === "walls" ? undefined : "none"}
                  aria-label={`Room ${room.name}, ${metres(room.width)} by ${metres(room.depth)}`}
                  aria-pressed={on}
                  fill={on ? "#e6dfd3" : "#f1ebe2"}
                  fillOpacity={underlayOn ? 0.35 : 1}
                  stroke={on ? "#1a1714" : "none"}
                  strokeWidth={unit * 1.5}
                  strokeDasharray={`${unit * 6} ${unit * 4}`}
                  className="cursor-move outline-none focus-visible:stroke-[#1a1714]"
                  onClick={(e) => {
                    if (drawing !== null) return;
                    e.stopPropagation();
                    setSelection({ kind: "room", id: room.id });
                  }}
                  onKeyDown={keySelect({ kind: "room", id: room.id })}
                  onPointerDown={(e) => {
                    if (drawing !== null) return;
                    const p = point(e);
                    setSelection({ kind: "room", id: room.id });
                    startDrag(e, { kind: "room-move", id: room.id, dx: p.x - room.x, dy: p.y - room.y });
                  }}
                />
                <text x={room.x + room.width / 2} y={room.y + room.depth / 2} textAnchor="middle" fontSize={unit * 17} fontWeight={600} fill="#1a1714" pointerEvents="none">
                  {room.name}
                </text>
                <text x={room.x + room.width / 2} y={room.y + room.depth / 2 + unit * 20} textAnchor="middle" fontSize={unit * 13} fill="#5f574e" pointerEvents="none">
                  {metres(room.width)} by {metres(room.depth)}, {roomAreaM2(room)} m²
                </text>
                {on ? <circle cx={room.x + room.width} cy={room.y + room.depth} r={unit * 9} fill="#1a1714" className="cursor-nwse-resize" aria-hidden onPointerDown={(e) => startDrag(e, { kind: "room-size", id: room.id })} /> : null}
              </g>
            );
          })}

          {plan.walls.map((wall) => {
            const on = selection?.kind === "wall" && selection.id === wall.id;
            return (
              <polygon
                key={wall.id}
                points={band(wall.x1, wall.y1, wall.x2, wall.y2, Math.max(wall.thickness, unit * 5))}
                role="button"
                tabIndex={mode === "walls" || mode === "openings" ? 0 : -1}
                pointerEvents={mode === "walls" || mode === "openings" ? undefined : "none"}
                aria-label={`${wall.external ? "Outside" : "Inside"} wall, ${metres(wallLength(wall))} long`}
                aria-pressed={on}
                fill={on ? "#c4453f" : "#1a1714"}
                className={cn("cursor-pointer outline-none focus-visible:fill-[#c4453f]", adding && "cursor-copy")}
                onClick={(e) => {
                  if (drawing !== null) return;
                  e.stopPropagation();
                  if (mode === "openings" && adding) return addOpeningAt(wall, e, adding);
                  setSelection({ kind: "wall", id: wall.id });
                }}
                onKeyDown={keySelect({ kind: "wall", id: wall.id })}
              />
            );
          })}

          {plan.openings.map((o) => {
            const wall = plan.walls.find((w) => w.id === o.wallId);
            if (!wall) return null;
            const length = wallLength(wall) || 1;
            const ux = (wall.x2 - wall.x1) / length;
            const uy = (wall.y2 - wall.y1) / length;
            const on = selection?.kind === "opening" && selection.id === o.id;
            return (
              <polygon
                key={o.id}
                points={band(wall.x1 + ux * o.offset, wall.y1 + uy * o.offset, wall.x1 + ux * (o.offset + o.width), wall.y1 + uy * (o.offset + o.width), Math.max(wall.thickness, unit * 5) * (o.type === "door" ? 1.2 : 0.6))}
                role="button"
                tabIndex={mode === "walls" || mode === "openings" ? 0 : -1}
                pointerEvents={mode === "walls" || mode === "openings" ? undefined : "none"}
                aria-label={`${o.type === "door" ? "Door" : "Window"}, ${metres(o.width)} wide`}
                aria-pressed={on}
                fill={on ? "#c4453f" : o.type === "door" ? "#fffdf9" : "#9fb8c4"}
                stroke={o.type === "door" ? "#1a1714" : "none"}
                strokeWidth={unit}
                className="cursor-pointer outline-none focus-visible:fill-[#c4453f]"
                onClick={(e) => {
                  if (drawing !== null) return;
                  e.stopPropagation();
                  setSelection({ kind: "opening", id: o.id });
                }}
                onKeyDown={keySelect({ kind: "opening", id: o.id })}
              />
            );
          })}

          {pieces.map((piece) => {
            const on = selection?.kind === "piece" && selection.id === piece.id;
            const warn = warnings.get(piece.id);
            const bad = Boolean(warn && (warn.hitsWall || warn.overlaps.length));
            const w = piece.size.widthMm;
            const d = piece.size.depthMm;
            const live = mode === "furniture";
            const blocked = walkways && piece.walkway ? walkwayBlocked(piece, pieces, plan.walls) : false;
            return (
              <g key={piece.id} opacity={live ? 1 : 0.55} pointerEvents={live ? undefined : "none"}>
                {walkways && piece.walkway ? <polygon points={points(corners(walkwayBox(pieceBox(piece))))} fill={blocked ? "#c4453f" : "#6d8a6a"} fillOpacity={0.18} stroke={blocked ? "#c4453f" : "#6d8a6a"} strokeWidth={unit} strokeDasharray={`${unit * 4} ${unit * 3}`} pointerEvents="none" aria-hidden /> : null}
                <g transform={`translate(${piece.x} ${piece.y}) rotate(${piece.rotation})`}>
                  <rect
                    x={-w / 2}
                    y={-d / 2}
                    width={w}
                    height={d}
                    role="button"
                    tabIndex={live ? 0 : -1}
                    aria-label={`Piece ${piece.name}, ${piece.size.sized ? `${metres(w)} by ${metres(d)}` : "no size on file"}${bad ? ", needs a look" : ""}`}
                    aria-pressed={on}
                    fill={piece.colour}
                    fillOpacity={piece.flat ? 0.35 : 0.8}
                    stroke={bad ? "#c4453f" : on ? "#1a1714" : "#3b342d"}
                    strokeWidth={unit * (on || bad ? 3 : 1.5)}
                    strokeDasharray={piece.size.sized ? undefined : `${unit * 6} ${unit * 4}`}
                    className="cursor-move outline-none focus-visible:stroke-[#c4453f]"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelection({ kind: "piece", id: piece.id });
                    }}
                    onKeyDown={(e) => {
                      const step = e.shiftKey ? 10 : 50;
                      const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
                      if (moves[e.key]) {
                        e.preventDefault();
                        updatePiece(piece.id, { x: piece.x + moves[e.key][0], y: piece.y + moves[e.key][1] });
                      } else if (e.key === "r" || e.key === "R") {
                        e.preventDefault();
                        updatePiece(piece.id, { rotation: quarterTurn(piece.rotation) });
                      } else keySelect({ kind: "piece", id: piece.id })(e);
                    }}
                    onPointerDown={(e) => {
                      const p = point(e, 10);
                      setSelection({ kind: "piece", id: piece.id });
                      startDrag(e, { kind: "piece", id: piece.id, dx: p.x - piece.x, dy: p.y - piece.y });
                    }}
                  />
                  {/* The front edge, so it is clear which way the piece faces. */}
                  {!piece.flat ? <line x1={-w / 2} y1={d / 2} x2={w / 2} y2={d / 2} stroke="#1a1714" strokeWidth={unit * 3} pointerEvents="none" aria-hidden /> : null}
                </g>
                <text x={piece.x} y={piece.y} textAnchor="middle" fontSize={unit * 11} fontWeight={600} fill="#1a1714" pointerEvents="none">
                  {piece.name}
                </text>
                <text x={piece.x} y={piece.y + unit * 14} textAnchor="middle" fontSize={unit * 10} fill="#3b342d" pointerEvents="none">
                  {piece.size.sized ? `${metres(w)} by ${metres(d)}` : "No size on file"}
                </text>
              </g>
            );
          })}

          {selectedWall
            ? ([1, 2] as const).map((end) => (
                <circle
                  key={end}
                  cx={end === 1 ? selectedWall.x1 : selectedWall.x2}
                  cy={end === 1 ? selectedWall.y1 : selectedWall.y2}
                  r={unit * 9}
                  fill="#fffdf9"
                  stroke="#c4453f"
                  strokeWidth={unit * 3}
                  className="cursor-grab"
                  aria-hidden
                  onPointerDown={(e) => startDrag(e, { kind: "wall-end", id: selectedWall.id, end })}
                  onClick={(e) => e.stopPropagation()}
                />
              ))
            : null}
          {drawing && drawing !== "armed" ? <circle cx={drawing.x} cy={drawing.y} r={unit * 7} fill="#c4453f" aria-hidden /> : null}
          {mode === "measure" && measure.a ? (
            <g aria-hidden pointerEvents="none">
              <circle cx={measure.a.x} cy={measure.a.y} r={unit * 6} fill="#b0482b" />
              {measure.b ? (
                <>
                  <line x1={measure.a.x} y1={measure.a.y} x2={measure.b.x} y2={measure.b.y} stroke="#b0482b" strokeWidth={unit * 3} />
                  <circle cx={measure.b.x} cy={measure.b.y} r={unit * 6} fill="#b0482b" />
                  <text x={(measure.a.x + measure.b.x) / 2} y={(measure.a.y + measure.b.y) / 2 - unit * 10} textAnchor="middle" fontSize={unit * 16} fontWeight={700} fill="#b0482b" stroke="#fffdf9" strokeWidth={unit * 4} paintOrder="stroke">
                    {metresText(measured ?? 0)}
                  </text>
                </>
              ) : null}
            </g>
          ) : null}
        </svg>
        <p className="mt-3 text-sm text-muted-foreground">
          {plan.walls.length === 1 ? "1 wall" : `${plan.walls.length} walls`}, {plan.openings.length === 1 ? "1 door or window" : `${plan.openings.length} doors and windows`}, {plan.rooms.length === 1 ? "1 room" : `${plan.rooms.length} rooms`}
          {pieces.length ? `, ${pieces.length === 1 ? "1 piece of furniture" : `${pieces.length} pieces of furniture`}` : ""}. Positions snap to 50 mm.
        </p>
        {layoutSave !== "idle" ? (
          <p role="status" className={cn("mt-1 text-sm", layoutSave === "error" ? "font-medium text-destructive" : "text-muted-foreground")}>
            {layoutSave === "saved" ? "Layout saved." : layoutSave === "error" ? "The furniture layout did not save. Check your connection, then move a piece to try again." : "Saving the layout."}
          </p>
        ) : null}
        {sourceImageUrl && plan.underlay ? (
          <label className="mt-2 inline-flex min-h-11 items-center gap-2 text-sm pointer-fine:min-h-0">
            <input type="checkbox" className="size-4 accent-[var(--foreground)]" checked={underlayOn} onChange={(e) => setUnderlayOn(e.target.checked)} />
            Show the Original Plan Underneath
            <HelpTip tip="plan.underlay" />
            {/* Loaded once, out of sight, only to learn the image's proportions. */}
            {/* eslint-disable-next-line @next/next/no-img-element -- private file served by our own route */}
            <img src={sourceImageUrl} alt="" className="hidden" onLoad={(e) => setUnderlayRatio(e.currentTarget.naturalHeight / Math.max(1, e.currentTarget.naturalWidth))} />
          </label>
        ) : null}
      </div>

      <aside aria-label="Plan details" className="grid content-start gap-4 rounded-xl bg-card p-4 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] sm:p-5">
        {!selection && mode === "furniture" ? (
          <section aria-label="Furniture to place" className="grid gap-4">
            <div>
              <h2 className="text-xl leading-tight">Furniture</h2>
              <p className="mt-1 text-sm leading-relaxed text-muted-foreground">The products selected for each room, at their real size. Drag one onto the plan, or choose Place.</p>
            </div>
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input type="checkbox" className="size-4 accent-[var(--foreground)]" checked={walkways} onChange={(e) => setWalkways(e.target.checked)} />
              Show 600 mm Walkways in Front of Sofas and Beds
            </label>
            {needsLook.length ? (
              <p role="alert" className="rounded-xl bg-destructive/10 p-3.5 text-sm leading-relaxed text-destructive">
                {needsLook.length === 1 ? "1 piece runs into a wall or another piece" : `${needsLook.length} pieces run into walls or other pieces`}: {needsLook.map((p) => p.name).join(", ")}.
              </p>
            ) : null}
            {tray.length === 0 ? (
              <p className="text-sm leading-relaxed text-muted-foreground">No products are selected for this project yet. Choose them on the Selections page, then come back to place them.</p>
            ) : (
              trayRooms.map((roomName) => {
                const items = tray.filter((t) => t.roomName === roomName);
                return (
                  <div key={roomName} className="grid gap-2">
                    <h3 className="font-sans text-sm font-semibold leading-tight">{roomName}</h3>
                    {!items[0].planRoomId ? <p className="text-xs text-muted-foreground">Not linked to a space on this plan yet, so pieces are placed in the middle.</p> : null}
                    <ul aria-label={`${roomName} furniture`} className="grid gap-2">
                      {items.map((item) => {
                        const placed = pieces.filter((p) => p.slotOptionId === item.slotOptionId).length;
                        return (
                          <li
                            key={item.slotOptionId}
                            draggable
                            onDragStart={(e) => {
                              e.dataTransfer.setData(TRAY_TYPE, item.slotOptionId);
                              e.dataTransfer.effectAllowed = "copy";
                            }}
                            className="flex items-center gap-3 rounded-xl bg-background/70 p-2.5 ring-1 ring-foreground/[0.06] pointer-fine:cursor-grab"
                          >
                            <span aria-hidden className={cn("size-9 shrink-0 rounded-lg ring-1 ring-inset ring-foreground/10", !item.size.sized && "border border-dashed border-foreground/40")} style={{ backgroundColor: item.colour }} />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-medium">{item.name}</span>
                              <span className="block truncate text-xs text-muted-foreground">
                                {item.size.sized ? `${metres(item.size.widthMm)} by ${metres(item.size.depthMm)}` : "No size on file"}, placed {placed} of {item.quantity}
                              </span>
                            </span>
                            <Button type="button" size="sm" variant="outline" className="pointer-coarse:h-11" aria-label={`Place ${item.name} on the plan`} onClick={() => placeFromTray(item)}>
                              Place
                            </Button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                );
              })
            )}
          </section>
        ) : null}

        {!selection && mode === "measure" ? (
          <section aria-label="Measure" className="grid gap-3">
            <div>
              <h2 className="text-xl leading-tight">Measure</h2>
              <p className="mt-1 text-sm leading-relaxed text-muted-foreground">Click two points on the plan. To set the scale, measure a length you know, such as a wall with a printed size.</p>
            </div>
            {measured ? (
              <>
                <p className="font-heading text-3xl leading-none">{metresText(measured)}</p>
                <div className="grid gap-1">
                  <label htmlFor={`${nameId}-real`} className="text-sm font-medium">
                    This Length Is Really
                  </label>
                  <div className="flex gap-2">
                    <Input id={`${nameId}-real`} value={realLength} placeholder="4.2 m" className="bg-card" onChange={(e) => setRealLength(e.target.value)} onKeyDown={(e) => e.key === "Enter" && applyMeasured()} />
                    <Button type="button" variant="outline" onClick={applyMeasured}>
                      Set Scale
                    </Button>
                  </div>
                  <p className="text-xs text-muted-foreground">The whole plan is resized to match. Doors, windows and furniture keep their real sizes.</p>
                </div>
              </>
            ) : null}
          </section>
        ) : null}

        {!selection && (mode === "walls" || mode === "openings") ? (
          <section className="grid gap-2">
            <h2 className="text-xl leading-tight">Plan</h2>
            <div className="grid gap-1">
              <label htmlFor={nameId} className="text-sm font-medium">
                Plan Name
              </label>
              <Input
                id={nameId}
                value={name}
                maxLength={80}
                className="bg-card"
                onChange={(e) => {
                  setName(e.target.value);
                  setDirty(true);
                }}
              />
            </div>
            <div className="mt-2">
              <MmField label="Ceiling Height (mm)" tip="plan.ceiling" value={plan.ceilingHeight} min={1800} max={8000} onCommit={(v) => change({ ...plan, ceilingHeight: v })} />
            </div>
          </section>
        ) : null}

        {!selection && mode !== "measure" && plan.rooms.length ? (
          <section aria-label="Rooms on this plan" className="grid gap-2" data-guide="plans.rooms">
            <h2 className="text-xl leading-tight">Rooms</h2>
            <ul className="grid gap-1.5">
              {plan.rooms.map((room) => {
                const placed = room.roomId ? pieces.filter((p) => p.roomId === room.roomId).length : 0;
                const flagged = room.read && !room.checked && room.read.confidence < NEEDS_CHECK_BELOW;
                const linkedName = projectRooms.find((r) => r.id === room.roomId)?.name;
                return (
                  <li key={room.id}>
                    <button
                      type="button"
                      onClick={() => {
                        if (mode !== "walls" && mode !== "furniture") switchMode("walls");
                        if (mode === "furniture") placeAutomatically(room.roomId ?? undefined);
                        else setSelection({ kind: "room", id: room.id });
                      }}
                      disabled={mode === "furniture" && (!room.roomId || placing)}
                      aria-label={mode === "furniture" ? `Place furniture in ${room.name} automatically` : `Edit room ${room.name}`}
                      className={cn("grid w-full gap-0.5 rounded-lg px-3 py-2 text-left ring-1 transition-colors disabled:opacity-60", flagged ? "bg-clay/[0.05] ring-clay/30" : "bg-background/70 ring-foreground/[0.06] hover:ring-foreground/25")}
                    >
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="truncate text-sm font-medium">{room.name}</span>
                        <span className="shrink-0 text-xs text-muted-foreground">{roomAreaM2(room)} m²</span>
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {metres(room.width)} by {metres(room.depth)}
                        {linkedName ? `, ${linkedName}` : ", not linked"}
                        {room.roomId ? `, ${placed === 1 ? "1 piece" : `${placed} pieces`} placed` : ""}
                      </span>
                      {flagged ? <span className="text-xs font-medium text-clay">{confidenceWord(room.read!.confidence)}</span> : null}
                    </button>
                  </li>
                );
              })}
            </ul>
            {mode === "furniture" ? <p className="text-xs text-muted-foreground">Choose a room to place just its furniture.</p> : null}
          </section>
        ) : null}

        {selectedWall ? (
          <section aria-label="Selected wall" className="grid gap-2">
            <h2 className="text-xl leading-tight">Wall, {metres(wallLength(selectedWall))}</h2>
            <MmField label="Thickness (mm)" value={selectedWall.thickness} min={40} max={600} onCommit={(v) => updateWall(selectedWall.id, { thickness: v })} />
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="size-4 accent-[var(--foreground)]" checked={selectedWall.external} onChange={(e) => updateWall(selectedWall.id, { external: e.target.checked, thickness: e.target.checked ? Math.max(selectedWall.thickness, 230) : selectedWall.thickness })} />
              Outside Wall
              <HelpTip tip="plan.external" />
            </label>
            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2">
              <button type="button" className={link} onClick={() => addOpening(selectedWall, "door")}>
                Add a Door
              </button>
              <button type="button" className={link} onClick={() => addOpening(selectedWall, "window")}>
                Add a Window
              </button>
              <button
                type="button"
                className={cn(link, "text-destructive")}
                onClick={() => {
                  change({ ...plan, walls: plan.walls.filter((w) => w.id !== selectedWall.id), openings: plan.openings.filter((o) => o.wallId !== selectedWall.id) });
                  setSelection(null);
                }}
              >
                Delete Wall
              </button>
            </div>
            <div className="mt-5 border-t border-border pt-4">
              <div className="flex min-h-6 items-center gap-1.5">
                <label htmlFor={`${nameId}-scale`} className="text-sm font-medium">
                  This Wall Is Really (mm)
                </label>
                <HelpTip tip="plan.scale" />
              </div>
              <div className="mt-1 flex gap-2">
                <Input id={`${nameId}-scale`} inputMode="numeric" value={trueLength} onChange={(e) => setTrueLength(e.target.value)} placeholder={String(wallLength(selectedWall))} className="bg-card" />
                <Button type="button" variant="outline" onClick={() => applyTrueLength(selectedWall)}>
                  Rescale Plan
                </Button>
              </div>
            </div>
          </section>
        ) : null}

        {selectedOpening && openingWall ? (
          <section aria-label="Selected door or window" className="grid gap-2">
            <h2 className="text-xl leading-tight">{selectedOpening.type === "door" ? "Door" : "Window"}</h2>
            <MmField label="Width (mm)" value={selectedOpening.width} min={200} max={Math.min(10_000, Math.max(200, wallLength(openingWall)))} onCommit={(v) => updateOpening(selectedOpening.id, { width: v })} />
            <MmField label="Distance From Wall Start (mm)" tip="plan.offset" value={selectedOpening.offset} min={0} max={Math.max(0, wallLength(openingWall) - selectedOpening.width)} onCommit={(v) => updateOpening(selectedOpening.id, { offset: v })} />
            <MmField label="Top of Opening Above Floor (mm)" value={selectedOpening.head} min={300} max={6000} onCommit={(v) => updateOpening(selectedOpening.id, { head: v })} />
            {selectedOpening.type === "window" ? <MmField label="Sill Height (mm)" value={selectedOpening.sill} min={0} max={Math.max(0, selectedOpening.head - 100)} onCommit={(v) => updateOpening(selectedOpening.id, { sill: v })} /> : null}
            <div>
              <button
                type="button"
                className={cn(link, "text-destructive")}
                onClick={() => {
                  change({ ...plan, openings: plan.openings.filter((o) => o.id !== selectedOpening.id) });
                  setSelection(null);
                }}
              >
                Delete {selectedOpening.type === "door" ? "Door" : "Window"}
              </button>
            </div>
          </section>
        ) : null}

        {selectedRoom ? (
          <section aria-label="Selected room" className="grid gap-2">
            <h2 className="text-xl leading-tight">Room</h2>
            <div className="grid gap-1">
              <label htmlFor={`${nameId}-room`} className="text-sm font-medium">
                Room Name
              </label>
              <Input id={`${nameId}-room`} value={selectedRoom.name} maxLength={80} aria-invalid={!selectedRoom.name.trim() ? true : undefined} className="bg-card" onChange={(e) => updateRoom(selectedRoom.id, { name: e.target.value })} />
              <div className="min-h-5">
                {!selectedRoom.name.trim() ? (
                  <p role="alert" className="text-sm font-medium text-destructive">
                    Enter a room name
                  </p>
                ) : null}
              </div>
            </div>
            <div className="grid gap-1">
              <div className="flex min-h-6 items-center gap-1.5">
                <label htmlFor={`${nameId}-link`} className="text-sm font-medium">
                  Project Room
                </label>
                <HelpTip tip="plan.roomLink" />
              </div>
              <select id={`${nameId}-link`} value={selectedRoom.roomId ?? ""} className="h-11 w-full rounded-md border border-input bg-card px-3.5 text-sm" onChange={(e) => updateRoom(selectedRoom.id, { roomId: e.target.value || null })}>
                <option value="">Not Linked</option>
                {projectRooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
              <div className="min-h-5" />
            </div>
            <MmField label="Width (mm)" value={selectedRoom.width} min={300} max={100_000} onCommit={(v) => updateRoom(selectedRoom.id, { width: v })} />
            <MmField label="Depth (mm)" value={selectedRoom.depth} min={300} max={100_000} onCommit={(v) => updateRoom(selectedRoom.id, { depth: v })} />
            <div>
              <button
                type="button"
                className={cn(link, "text-destructive")}
                onClick={() => {
                  change({ ...plan, rooms: plan.rooms.filter((r) => r.id !== selectedRoom.id) });
                  setSelection(null);
                }}
              >
                Delete Room Label
              </button>
            </div>
          </section>
        ) : null}

        {selectedPiece ? (
          <section aria-label="Selected furniture" className="grid gap-3">
            <h2 className="text-xl leading-tight">{selectedPiece.name}</h2>
            <p className="text-sm leading-relaxed text-muted-foreground">
              {selectedPiece.productName}.{" "}
              {selectedPiece.size.sized
                ? `${metres(selectedPiece.size.widthMm)} wide, ${metres(selectedPiece.size.depthMm)} deep, ${metres(selectedPiece.size.heightMm)} high.`
                : `No size on file, so it is shown ${metres(selectedPiece.size.widthMm)} by ${metres(selectedPiece.size.depthMm)} as a stand in. Add the size to the product in the catalogue.`}
            </p>
            {pieceWarning && (pieceWarning.hitsWall || pieceWarning.overlaps.length) ? (
              <ul role="alert" className="grid gap-1 rounded-xl bg-destructive/10 p-3.5 text-sm text-destructive">
                {pieceWarning.hitsWall ? <li>It runs into a wall.</li> : null}
                {pieceWarning.overlaps.length ? <li>It overlaps {[...new Set(pieceWarning.overlaps.map(nameOf))].join(", ")}.</li> : null}
              </ul>
            ) : null}
            {walkways && selectedPiece.walkway && walkwayBlocked(selectedPiece, pieces, plan.walls) ? <p className="text-sm text-muted-foreground">Something sits in the 600 mm walkway in front of it.</p> : null}
            <div className="grid gap-1">
              <label htmlFor={`${nameId}-turn`} className="text-sm font-medium">
                Rotation, {selectedPiece.rotation} degrees
              </label>
              <input id={`${nameId}-turn`} type="range" min={0} max={359} step={1} value={selectedPiece.rotation} className="h-11 w-full accent-[var(--foreground)]" onChange={(e) => updatePiece(selectedPiece.id, { rotation: normaliseRotation(Number(e.target.value)) })} />
            </div>
            <div className="flex flex-wrap gap-x-5 gap-y-2">
              <button type="button" className={cn(link, "pointer-coarse:min-h-11")} onClick={() => updatePiece(selectedPiece.id, { rotation: quarterTurn(selectedPiece.rotation) })}>
                Turn a Quarter
              </button>
              <button
                type="button"
                className={cn(link, "text-destructive pointer-coarse:min-h-11")}
                onClick={() => {
                  changePieces(pieces.filter((p) => p.id !== selectedPiece.id));
                  setSelection(null);
                }}
              >
                Remove From Plan
              </button>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">Arrow keys move a selected piece 50 mm, or 10 mm with Shift. R turns it a quarter.</p>
          </section>
        ) : null}

        {selection ? (
          <div>
            <button type="button" className={link} onClick={() => setSelection(null)}>
              {mode === "furniture" ? "Back to Furniture List" : mode === "openings" ? "Back to Doors and Windows" : "Back to Plan Settings"}
            </button>
          </div>
        ) : null}

        <div className="grid gap-2 border-t border-border/70 pt-4">
          {!scaleSet ? <p className="rounded-xl bg-brand/10 px-3 py-2.5 text-sm leading-relaxed">The size of this plan is a guess. Select a wall you know the real length of and use Rescale Plan.</p> : null}
          <FormError message={formError} />
          <Button type="button" onClick={save} disabled={saving || !dirty}>
            {saving ? "Saving" : "Save Plan"}
          </Button>
          {dirty ? <p className="text-sm text-muted-foreground">You have unsaved changes.</p> : null}
        </div>
      </aside>
    </div>
  );
}
