"use client";

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Bookmark, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { Vector3 } from "three";
import { setStandingPoint } from "@/app/(app)/projects/tour-actions";
import type { FurnitureItem, PlanGeometry } from "@/lib/plans/geometry";
import type { Piece } from "@/lib/plans/layout";
import { buildSceneModel, roomAt, type SceneFinish, type SceneFurniture, type SceneModel } from "@/lib/plans/scene";
import { entryPose, walkColliders } from "@/lib/plans/walk";
import { cn } from "@/lib/utils";
import { CaptureHandle } from "./capture-context";
import { PlanScene, sceneCanvasProps, timesOfDay, type TimeOfDay } from "./plan-scene";
import { createInput, createPoseStore, walkKeys, WalkCamera, type CameraMode, type Goal, type OrbitView, type PoseStore, type WalkInput } from "./walk-camera";

// A real time walkthrough of a home: an overview from above, then walking room to room at eye height with the
// keyboard, a drag to look and a touch stick on an iPad. A home with several plans shows them as levels.
// Used by the studio's 3D view and, read only, by the client's presentation.

export type WalkLevel = { id: string; name: string; plan: PlanGeometry; pieces: Piece[]; furniture: FurnitureItem[] };

type Props = {
  levels: WalkLevel[];
  initialLevelId?: string;
  finishes?: SceneFinish[];
  // Lets the studio capture the view for a render.
  capture?: boolean;
  // Studio only: lets labels be shown over the model.
  labels?: boolean;
  // Opens straight into full screen, for the client.
  startFullScreen?: boolean;
  onClose?: () => void;
  onPick?: (piece: SceneFurniture | null) => void;
  className?: string;
  // Studio only: camera bookmarks kept in this browser, and pictures of products when pointing at them.
  bookmarks?: boolean;
  // Studio only: Use for Photo Tour, which sets where the tour's picture of the room is taken from.
  tour?: { projectId: string; tourPlanId: string | null } | null;
};

type SavedView = { id: string; name: string; mode: "overview" | "walk"; position: [number, number, number]; target: [number, number, number]; pose: { x: number; z: number; yaw: number } | null };
const viewsKey = (levelId: string) => `sa-plan-views:${levelId}`;
const MAX_VIEWS = 8;

function readViews(levelId: string): SavedView[] {
  try {
    const list = JSON.parse(localStorage.getItem(viewsKey(levelId)) ?? "[]") as SavedView[];
    return Array.isArray(list) ? list.slice(0, MAX_VIEWS) : [];
  } catch {
    return [];
  }
}

// Inside the canvas: lets the page read where the camera is and what it looks at, to save a view.
type CameraRead = () => { position: [number, number, number]; target: [number, number, number] };
function CameraTap({ onReady }: { onReady: (read: CameraRead) => void }) {
  const get = useThree((s) => s.get);
  useEffect(() => {
    onReady(() => {
      const { camera, controls } = get();
      const target = (controls as unknown as { target?: Vector3 } | null)?.target ?? camera.getWorldDirection(new Vector3()).multiplyScalar(5).add(camera.position);
      const r = (n: number) => Math.round(n * 1000) / 1000;
      return { position: [r(camera.position.x), r(camera.position.y), r(camera.position.z)], target: [r(target.x), r(target.y), r(target.z)] };
    });
  }, [get, onReady]);
  return null;
}

const coarse = () => typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;

// Tells the page once the first frame has been drawn, so the loading cover can lift.
function FirstFrame({ onReady }: { onReady: () => void }) {
  const done = useRef(false);
  useFrame(() => {
    if (done.current) return;
    done.current = true;
    onReady();
  });
  return null;
}

function usePose(store: PoseStore) {
  return useSyncExternalStore(store.subscribe, store.get, () => null);
}

// The plan from above, with where the viewer stands and which way they face. Choosing a room goes there.
function MiniMap({ model, store, onRoom }: { model: SceneModel; store: PoseStore; onRoom: (roomId: string) => void }) {
  const pose = usePose(store);
  const { bounds } = model;
  const pad = 0.6;
  const width = bounds.maxX - bounds.minX + pad * 2;
  const height = bounds.maxZ - bounds.minZ + pad * 2;
  const here = pose ? roomAt(model.rooms, pose.x, pose.z) : null;
  return (
    <svg viewBox={`${bounds.minX - pad} ${bounds.minZ - pad} ${width} ${height}`} className="block h-auto w-full" role="group" aria-label="Plan. Choose a room to go there.">
      {model.rooms.map((r) => (
        <polygon
          key={r.id}
          points={r.outline.map((p) => p.join(",")).join(" ")}
          role="button"
          tabIndex={0}
          aria-label={`Go to ${r.name}`}
          onClick={() => onRoom(r.id)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              onRoom(r.id);
            }
          }}
          className={cn("cursor-pointer outline-none transition-colors hover:fill-foreground/15 focus-visible:fill-foreground/20", here?.id === r.id ? "fill-foreground/15" : "fill-foreground/[0.05]")}
        >
          <title>{r.name}</title>
        </polygon>
      ))}
      {model.walls.map((w) => {
        const half = w.size[0] / 2;
        const c = Math.cos(w.rotationY);
        const s = Math.sin(w.rotationY);
        if (w.position[1] - w.size[1] / 2 > 1) return null;
        return <line key={w.key} x1={w.position[0] - half * c} y1={w.position[2] + half * s} x2={w.position[0] + half * c} y2={w.position[2] - half * s} strokeWidth={Math.max(0.08, w.size[2])} className="stroke-foreground/70" strokeLinecap="square" />;
      })}
      {pose ? (
        <g transform={`translate(${pose.x} ${pose.z}) rotate(${(-pose.yaw * 180) / Math.PI})`} className="pointer-events-none">
          <path d="M0 0 L-1.1 -2.2 A2.45 2.45 0 0 1 1.1 -2.2 Z" className="fill-foreground/15" />
          <path d="M0 -0.42 L0.3 0.3 L0 0.14 L-0.3 0.3 Z" className="fill-foreground stroke-background" strokeWidth={0.06} />
        </g>
      ) : null}
    </svg>
  );
}

// The room's name, shown for a moment on walking into it.
function RoomName({ model, store }: { model: SceneModel; store: PoseStore }) {
  const pose = usePose(store);
  const room = pose ? roomAt(model.rooms, pose.x, pose.z) : null;
  return (
    <div aria-live="polite" className="pointer-events-none absolute inset-x-0 top-4 flex justify-center">
      {room ? <RoomFlash key={room.id} name={room.name} /> : null}
    </div>
  );
}

function RoomFlash({ name }: { name: string }) {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const timer = window.setTimeout(() => setVisible(false), 2200);
    return () => window.clearTimeout(timer);
  }, []);
  return <p className={cn("rounded-full bg-background/90 px-5 py-2 font-heading text-lg text-foreground shadow-[var(--shadow-soft)] ring-1 ring-foreground/10 transition-opacity duration-700 motion-reduce:transition-none", visible ? "opacity-100" : "opacity-0")}>{name}</p>;
}

// A thumb stick for walking on a touch screen. Push up to walk forward, sideways to step sideways.
function Stick({ input }: { input: WalkInput }) {
  const base = useRef<HTMLDivElement>(null);
  const [knob, setKnob] = useState<[number, number]>([0, 0]);
  const active = useRef<number | null>(null);
  const reach = 44;
  const update = (clientX: number, clientY: number) => {
    const box = base.current?.getBoundingClientRect();
    if (!box) return;
    let dx = clientX - (box.left + box.width / 2);
    let dy = clientY - (box.top + box.height / 2);
    const d = Math.hypot(dx, dy);
    if (d > reach) {
      dx = (dx / d) * reach;
      dy = (dy / d) * reach;
    }
    setKnob([dx, dy]);
    input.stick(dx / reach, dy / reach);
  };
  const release = () => {
    active.current = null;
    setKnob([0, 0]);
    input.stick(0, 0);
  };
  return (
    <div
      ref={base}
      aria-hidden
      className="absolute bottom-5 left-5 hidden size-32 touch-none select-none items-center justify-center rounded-full bg-background/45 ring-1 ring-foreground/15 backdrop-blur-sm pointer-coarse:flex"
      onPointerDown={(e) => {
        e.stopPropagation();
        active.current = e.pointerId;
        e.currentTarget.setPointerCapture(e.pointerId);
        update(e.clientX, e.clientY);
      }}
      onPointerMove={(e) => {
        e.stopPropagation();
        if (active.current === e.pointerId) update(e.clientX, e.clientY);
      }}
      onPointerUp={(e) => {
        e.stopPropagation();
        release();
      }}
      onPointerCancel={release}
    >
      <span className="size-14 rounded-full bg-background shadow-md ring-1 ring-foreground/15" style={{ transform: `translate(${knob[0]}px, ${knob[1]}px)` }} />
    </div>
  );
}

const segment = (on: boolean) => cn("rounded px-3 text-sm transition-colors pointer-coarse:min-h-10", on ? "bg-background font-medium shadow-sm" : "text-muted-foreground hover:text-foreground");

export function Walkthrough(props: Props) {
  if (!props.levels.length) return <p className="text-sm text-muted-foreground">There is no plan to show yet.</p>;
  return <WalkthroughView {...props} />;
}

function WalkthroughView({ levels, initialLevelId, finishes = [], capture = false, labels: allowLabels = false, startFullScreen = false, onClose, onPick, className, bookmarks = false, tour = null }: Props) {
  const id = useId();
  const [levelId, setLevelId] = useState(initialLevelId && levels.some((l) => l.id === initialLevelId) ? initialLevelId : levels[0]?.id);
  const level = levels.find((l) => l.id === levelId) ?? levels[0];
  const model = useMemo(() => buildSceneModel(level.plan, level.pieces, finishes, { furniture: level.furniture }), [level, finishes]);
  const colliders = useMemo(() => walkColliders(model), [model]);
  const [mode, setMode] = useState<CameraMode>("overview");
  const [orbitView, setOrbitView] = useState<OrbitView | null>(null);
  const [views, setViews] = useState<SavedView[]>([]);
  const [hovered, setHovered] = useState<{ piece: SceneFurniture; x: number; y: number; width: number } | null>(null);
  const router = useRouter();
  const [tourBusy, setTourBusy] = useState(false);
  const [tourConfirm, setTourConfirm] = useState(false);
  const cameraRead = useRef<CameraRead | null>(null);
  const keepRead = useCallback((read: CameraRead) => (cameraRead.current = read), []);
  const [goal, setGoal] = useState<Goal | null>(null);
  const [time, setTime] = useState<TimeOfDay>("midday");
  const [labels, setLabels] = useState(false);
  const [full, setFull] = useState(startFullScreen);
  const [ready, setReady] = useState(false);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [store] = useState(createPoseStore);
  const [input] = useState(createInput);
  const holder = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);
  const [lowPower] = useState(coarse);
  const pose = usePose(store);
  const inRoom = pose ? roomAt(model.rooms, pose.x, pose.z) : null;

  const goTo = useCallback(
    (roomId: string) => {
      const target = entryPose(model, roomId, colliders);
      if (!target) return;
      setMode("walk");
      setGoal((g) => ({ ...target, nonce: (g?.nonce ?? 0) + 1 }));
    },
    [model, colliders],
  );
  const toOverview = () => {
    setOrbitView(null);
    setMode("overview");
  };
  const toPlan = () => setMode("plan");
  const toWalk = () => {
    const first = inRoom?.id ?? model.rooms.find((r) => r.roomId)?.id ?? model.rooms[0]?.id;
    if (first) goTo(first);
  };

  // Saved views belong to this level, in this browser.
  useEffect(() => {
    if (!bookmarks) return;
    queueMicrotask(() => setViews(readViews(level.id)));
  }, [bookmarks, level.id]);
  const storeViews = (next: SavedView[]) => {
    setViews(next);
    try {
      localStorage.setItem(viewsKey(level.id), JSON.stringify(next));
    } catch {
      // Private browsing can refuse storage. The views still work until the page closes.
    }
  };
  function saveView() {
    const read = cameraRead.current?.();
    if (!read) return;
    const walking = mode === "walk" && pose;
    const name = walking && inRoom ? `${inRoom.name}` : mode === "plan" ? "From Above" : "Overview";
    const count = views.filter((v) => v.name.startsWith(name)).length;
    const view: SavedView = { id: crypto.randomUUID(), name: count ? `${name} ${count + 1}` : name, mode: walking ? "walk" : "overview", ...read, pose: walking ? { x: pose.x, z: pose.z, yaw: pose.yaw } : null };
    storeViews([...views, view].slice(-MAX_VIEWS));
    toast.success("View saved");
  }
  function openView(view: SavedView) {
    if (view.mode === "walk" && view.pose) {
      setMode("walk");
      setGoal((g) => ({ ...view.pose!, nonce: (g?.nonce ?? 0) + 1 }));
    } else {
      setMode("overview");
      setOrbitView((v) => ({ position: view.position, target: view.target, nonce: (v?.nonce ?? 0) + 1 }));
    }
  }

  // Use for Photo Tour: the tour's picture of this room is taken from where the viewer stands now.
  async function useForTour() {
    if (!tour || !pose || !inRoom) return;
    if (tour.tourPlanId && tour.tourPlanId !== level.id && !tourConfirm) return setTourConfirm(true);
    setTourConfirm(false);
    setTourBusy(true);
    const result = await setStandingPoint(tour.projectId, { planId: level.id, planRoomId: inRoom.id, point: { x: Math.round(pose.x * 1000), y: Math.round(pose.z * 1000) } }).catch(() => null);
    setTourBusy(false);
    if (!result) return void toast.error("That did not work. Check your connection and try again.");
    if (!result.ok) return void toast.error(result.formError);
    toast.success(`The Photo Tour picture of ${inRoom.name} will be taken from here`, { action: { label: "Open Photo Tour", onClick: () => router.push(`/projects/${tour.projectId}/tour`) } });
  }
  const pick = (piece: SceneFurniture | null) => {
    setPickedId(piece?.id ?? null);
    onPick?.(piece);
  };

  // Keys walk only while the walkthrough is in use: nothing else on the page has focus.
  useEffect(() => {
    if (mode !== "walk") return;
    const mine = () => {
      const active = document.activeElement;
      return !active || active === document.body || Boolean(holder.current?.contains(active));
    };
    const down = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if (!walkKeys.has(key) || !mine() || (e.target as HTMLElement).closest("input, select, textarea, [role=radio]")) return;
      e.preventDefault();
      input.press(key);
    };
    const up = (e: KeyboardEvent) => input.release(e.key.toLowerCase());
    const clear = () => input.clear();
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", clear);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", clear);
      input.clear();
    };
  }, [mode, input]);

  // Full screen covers the page. Escape leaves it.
  useEffect(() => {
    if (!full) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (startFullScreen && onClose) onClose();
      else setFull(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
    };
  }, [full, startFullScreen, onClose]);

  const changeLevel = (next: string) => {
    if (next === levelId) return;
    setLevelId(next);
    setMode("overview");
    setOrbitView(null);
    setGoal(null);
    setPickedId(null);
  };

  const viewValue = mode === "walk" ? (inRoom?.id ?? "") : "";
  const tool = "grid gap-1";
  const picked = model.furniture.find((f) => f.id === pickedId) ?? null;

  return (
    <div ref={holder} className={cn(full ? "fixed inset-0 z-50 flex flex-col bg-background" : "", className)}>
      <div className={cn("flex flex-wrap items-end gap-x-5 gap-y-3 bg-card px-5 py-4", full ? "border-b border-border" : "mb-4 rounded-2xl shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]")}>
        <div className={tool}>
          <label htmlFor={`${id}-view`} className="text-sm font-medium">
            View
          </label>
          <select
            id={`${id}-view`}
            value={viewValue}
            onChange={(e) => (e.target.value ? goTo(e.target.value) : toOverview())}
            className="h-10 rounded-md border border-input bg-background px-3 text-sm pointer-coarse:h-11"
          >
            <option value="">Whole Home From Above</option>
            {model.rooms.map((r) => (
              <option key={r.id} value={r.id}>
                Standing in {r.name}
              </option>
            ))}
          </select>
        </div>
        {bookmarks ? (
          <div className={tool}>
            <span className="text-sm font-medium" id={`${id}-camera`}>
              Camera
            </span>
            <div role="radiogroup" aria-labelledby={`${id}-camera`} className="inline-flex h-10 rounded-md bg-muted p-1 pointer-coarse:h-11" data-guide="plans.camera">
              {(
                [
                  ["overview", "Orbit", toOverview],
                  ["walk", "Walk", toWalk],
                  ["plan", "Top Down", toPlan],
                ] as const
              ).map(([value, label, act]) => (
                <button key={value} type="button" role="radio" aria-checked={mode === value} onClick={act} className={segment(mode === value)}>
                  {label}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        {levels.length > 1 ? (
          <div className={tool}>
            <span className="text-sm font-medium" id={`${id}-level`}>
              Level
            </span>
            <div role="radiogroup" aria-labelledby={`${id}-level`} className="inline-flex h-10 rounded-md bg-muted p-1 pointer-coarse:h-11">
              {levels.map((l) => (
                <button key={l.id} type="button" role="radio" aria-checked={l.id === level.id} onClick={() => changeLevel(l.id)} className={segment(l.id === level.id)}>
                  {l.name}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        <div className={tool}>
          <span className="text-sm font-medium" id={`${id}-time`}>
            Light
          </span>
          <div role="radiogroup" aria-labelledby={`${id}-time`} className="inline-flex h-10 rounded-md bg-muted p-1 pointer-coarse:h-11">
            {timesOfDay.map((t) => (
              <button key={t.value} type="button" role="radio" aria-checked={time === t.value} onClick={() => setTime(t.value)} className={segment(time === t.value)}>
                {t.label}
              </button>
            ))}
          </div>
        </div>
        {allowLabels ? (
          <label className="flex h-10 items-center gap-2 text-sm">
            <input type="checkbox" className="size-4 accent-[var(--foreground)]" checked={labels} onChange={(e) => setLabels(e.target.checked)} />
            Show Labels
          </label>
        ) : null}
        <div className="ml-auto flex gap-2">
          {mode === "walk" && !bookmarks ? (
            <button type="button" onClick={toOverview} className="h-10 rounded-md px-4 text-sm font-medium ring-1 ring-border transition-colors hover:bg-muted pointer-coarse:h-11">
              Back to Overview
            </button>
          ) : null}
          {tour && mode === "walk" && inRoom ? (
            <button type="button" onClick={useForTour} disabled={tourBusy} className="h-10 rounded-md px-4 text-sm font-medium ring-1 ring-border transition-colors hover:bg-muted disabled:opacity-60 pointer-coarse:h-11" data-guide="plans.use-tour">
              {tourBusy ? "Saving" : tourConfirm ? "Start the Tour Again From Here" : "Use for Photo Tour"}
            </button>
          ) : null}
          {startFullScreen && onClose ? (
            <button type="button" onClick={onClose} className="h-10 rounded-md bg-foreground px-4 text-sm font-medium text-background transition-opacity hover:opacity-90 pointer-coarse:h-11">
              Close
            </button>
          ) : (
            <button type="button" onClick={() => setFull((f) => !f)} aria-pressed={full} className="h-10 rounded-md px-4 text-sm font-medium ring-1 ring-border transition-colors hover:bg-muted pointer-coarse:h-11">
              {full ? "Exit Full Screen" : "Full Screen"}
            </button>
          )}
        </div>
      </div>
      {bookmarks ? (
        <div className={cn("flex flex-wrap items-center gap-2", full ? "px-5 py-2" : "mb-3")} data-guide="plans.bookmarks">
          <button type="button" onClick={saveView} className="inline-flex h-9 items-center gap-1.5 rounded-full bg-foreground px-3.5 text-sm font-medium text-background transition-opacity hover:opacity-90 pointer-coarse:h-11">
            <Bookmark aria-hidden className="size-3.5" />
            Save This View
          </button>
          {views.length ? (
            <ul aria-label="Saved views" className="flex flex-wrap gap-1.5">
              {views.map((v) => (
                <li key={v.id} className="inline-flex h-9 items-center rounded-full bg-muted text-sm pointer-coarse:h-11">
                  <button type="button" onClick={() => openView(v)} className="h-full rounded-l-full pr-1.5 pl-3.5 hover:text-foreground">
                    {v.name}
                  </button>
                  <button type="button" aria-label={`Remove ${v.name}`} onClick={() => storeViews(views.filter((x) => x.id !== v.id))} className="grid h-full place-items-center rounded-r-full pr-2.5 pl-1 text-muted-foreground hover:text-foreground">
                    <X className="size-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <span className="text-[13px] text-muted-foreground">Save views you like, then come back to them in one click.</span>
          )}
          {tourConfirm ? <span className="basis-full text-[13px] text-clay">The Photo Tour uses another level. Choosing Start the Tour Again From Here starts it again from this level.</span> : null}
        </div>
      ) : null}
      <div
        className={cn("relative w-full touch-none overflow-hidden bg-[#ece6dc] select-none", full ? "min-h-0 flex-1" : "aspect-[4/3] rounded-2xl shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] sm:aspect-[16/9]")}
        role="application"
        aria-roledescription="3D walkthrough"
        aria-label={mode === "walk" ? `Standing in ${inRoom?.name ?? "the home"}. Use W, A, S and D or the arrow keys to walk, and drag to look around.` : mode === "plan" ? "The plan from straight above. Drag to move it, scroll or pinch to zoom." : "The whole home from above. Drag to turn, scroll or pinch to zoom. Choose a room to walk through it."}
        tabIndex={0}
        onPointerDown={(e) => {
          if (mode !== "walk") return;
          drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (mode !== "walk" || !d || d.id !== e.pointerId) return;
          input.look(e.clientX - d.x, e.clientY - d.y);
          d.x = e.clientX;
          d.y = e.clientY;
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
        onPointerLeave={() => {
          drag.current = null;
          setHovered(null);
        }}
      >
        <Canvas {...sceneCanvasProps} dpr={lowPower ? [1, 1.5] : [1, 2]} camera={{ fov: 42, near: 0.05, far: 1000, position: [model.centre[0] + model.span * 0.42, model.span, model.centre[1] + model.span * 0.92] }} onPointerMissed={() => pick(null)}>
          <FirstFrame onReady={() => setReady(true)} />
          {capture ? <CaptureHandle /> : null}
          {bookmarks ? <CameraTap onReady={keepRead} /> : null}
          <PlanScene
            model={model}
            timeOfDay={time}
            showCeiling={mode === "walk"}
            showLabels={labels}
            walking={mode === "walk"}
            pickedId={pickedId}
            onPick={(p) => pick(p.id === pickedId ? null : p)}
            onHover={
              bookmarks
                ? (piece, at) => {
                    const box = holder.current?.querySelector("canvas")?.getBoundingClientRect();
                    setHovered(piece && at && box ? { piece, x: at.x - box.left, y: at.y - box.top, width: box.width } : null);
                  }
                : undefined
            }
            lowPower={lowPower}
          />
          <WalkCamera mode={mode} model={model} colliders={colliders} goal={goal} input={input} store={store} view={orbitView} />
        </Canvas>
        <div className={cn("pointer-events-none absolute inset-0 flex items-center justify-center bg-muted text-muted-foreground transition-opacity duration-500", ready ? "opacity-0" : "opacity-100")} role="status">
          {ready ? "" : "Preparing the 3D View"}
        </div>
        {mode === "walk" ? <RoomName model={model} store={store} /> : null}
        {hovered ? (
          <div className="pointer-events-none absolute z-10 flex w-56 items-center gap-3 rounded-xl bg-background/95 p-2.5 shadow-[var(--shadow-soft)] ring-1 ring-foreground/10" style={{ left: Math.max(8, Math.min(hovered.x + 16, hovered.width - 232)), top: Math.max(8, hovered.y - 40) }}>
            {hovered.piece.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element -- product picture served by our own route
              <img src={hovered.piece.imageUrl} alt="" className="size-12 shrink-0 rounded-lg bg-white object-contain ring-1 ring-foreground/10" />
            ) : (
              <span aria-hidden className="size-12 shrink-0 rounded-lg ring-1 ring-foreground/10" style={{ backgroundColor: hovered.piece.colour }} />
            )}
            <span className="min-w-0">
              <span className="block truncate text-sm font-medium">{hovered.piece.name}</span>
              {hovered.piece.productName ? <span className="block truncate text-xs text-muted-foreground">{hovered.piece.productName}</span> : null}
              <span className="block text-xs text-muted-foreground">{hovered.piece.sized ? `${Math.round(hovered.piece.width * 1000)} by ${Math.round(hovered.piece.depth * 1000)} mm` : "No size on file"}</span>
            </span>
          </div>
        ) : null}
        <div className="absolute right-3 top-3 w-36 rounded-xl bg-background/85 p-2 shadow-[var(--shadow-soft)] ring-1 ring-foreground/10 backdrop-blur-sm sm:w-48">
          <MiniMap model={model} store={store} onRoom={goTo} />
        </div>
        {mode === "walk" ? <Stick input={input} /> : null}
      </div>
      <div className={cn("flex min-h-6 flex-wrap items-baseline gap-x-6 gap-y-1 text-sm", full ? "px-5 py-3" : "mt-3")}>
        <p className="text-muted-foreground">
          {mode === "walk" ? (
            <>
              <span className="pointer-coarse:hidden">Walk with W, A, S and D or the arrow keys. Drag to look around. Hold Shift to walk faster.</span>
              <span className="hidden pointer-coarse:inline">Push the round stick to walk. Drag anywhere else to look around.</span>
            </>
          ) : mode === "plan" ? (
            "The plan from straight above. Drag to move it, pinch or scroll to zoom."
          ) : (
            "Drag to turn, pinch or scroll to zoom. Choose a room on the plan to walk through it."
          )}
        </p>
        <p role="status" className="min-h-5">
          {picked ? (
            <>
              <span className="font-medium">{picked.name}</span>
              {picked.productName ? `: ${picked.productName}` : ""}
              {picked.sized ? `, ${Math.round(picked.width * 1000)} by ${Math.round(picked.depth * 1000)} mm, ${Math.round(picked.height * 1000)} mm high` : ", no size on file"}
            </>
          ) : null}
        </p>
      </div>
    </div>
  );
}
