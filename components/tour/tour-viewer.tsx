"use client";

import { Expand, Minimize, Smartphone } from "lucide-react";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { LinearFilter, Mesh, PerspectiveCamera, Scene, ShaderMaterial, SphereGeometry, SRGBColorSpace, Texture, TextureLoader, Vector3, WebGLRenderer, BackSide } from "three";
import { directionFromYawPitch, wrapAngle, type Hotspot } from "@/lib/tour/geometry";
import type { TourView } from "@/lib/tour/view";
import { cn } from "@/lib/utils";
import { TourMiniPlan } from "./tour-mini-plan";

// A 360 degree photo tour: look around each room by dragging (or by moving an iPad), and step through a doorway
// marker to the next room. The pictures are equirectangular, unwrapped onto the inside of a sphere with the same
// direction formula they were captured with (lib/tour/geometry.ts). Two pictures are blended while moving between
// rooms, so the change is a soft walk through rather than a cut.

const vertex = /* glsl */ `
  varying vec3 vDir;
  void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
const fragment = /* glsl */ `
  uniform sampler2D from;
  uniform sampler2D to;
  uniform float mixAmount;
  varying vec3 vDir;
  const float PI = 3.141592653589793;
  vec2 uvOf(vec3 d) {
    d = normalize(d);
    return vec2(0.5 + atan(d.x, -d.z) / (2.0 * PI), 0.5 + asin(clamp(d.y, -1.0, 1.0)) / PI);
  }
  void main() {
    vec2 uv = uvOf(vDir);
    vec4 a = texture2D(from, uv);
    vec4 b = texture2D(to, uv);
    gl_FragColor = mix(a, b, mixAmount);
    #include <colorspace_fragment>
  }
`;

const MIN_FOV = 40;
const MAX_FOV = 95;
const PITCH_LIMIT = (85 * Math.PI) / 180;
const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

type Orientation = { alpha: number; beta: number; gamma: number };

// The direction the back of an iPad or phone faces, from its motion sensors, as a compass turn (clockwise from
// north, like ours) and a tilt. The sensors report a turn about z (alpha), then x (beta), then y (gamma).
function lookFromOrientation({ alpha, beta, gamma }: Orientation) {
  const r = Math.PI / 180;
  const [a, b, g] = [alpha * r, beta * r, gamma * r];
  const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), cg = Math.cos(g), sg = Math.sin(g);
  // The third column of Rz(alpha) Rx(beta) Ry(gamma), negated: where the device's back (0, 0, -1) points, with
  // x east, y north and z up. The screen's own rotation does not change where the back points.
  const ex = -(ca * sg + cg * sa * sb);
  const ey = -(sa * sg - ca * cg * sb);
  const ez = -(cb * cg);
  return { yaw: Math.atan2(ex, ey), pitch: Math.asin(Math.max(-1, Math.min(1, ez))) };
}

export type TourViewerProps = { view: TourView; caption?: string; className?: string; height?: "fill" | "panel" };

export default function TourViewer({ view, caption, className, height = "panel" }: TourViewerProps) {
  const holder = useRef<HTMLDivElement>(null);
  const canvasHolder = useRef<HTMLDivElement>(null);
  const markerLayer = useRef<HTMLDivElement>(null);
  const listId = useId();
  const [roomId, setRoomId] = useState(view.startId);
  const [loading, setLoading] = useState(true);
  const [moving, setMoving] = useState(false);
  const [full, setFull] = useState(false);
  const [motion, setMotion] = useState(false);
  // Only loaded in the browser (see tour-viewer-loader), so the window can be read straight away.
  const [canMotion] = useState(() => typeof window !== "undefined" && "DeviceOrientationEvent" in window && navigator.maxTouchPoints > 0);
  const [heading, setHeading] = useState(0);
  const room = view.rooms.find((r) => r.id === roomId) ?? view.rooms[0];

  // Live camera state, kept out of React so dragging never re-renders the page.
  const state = useRef({ yaw: 0, pitch: -0.05, fov: 75, mix: 0, motionOffset: 0, motionPitch: 0 });
  const three = useRef<{ renderer: WebGLRenderer; camera: PerspectiveCamera; material: ShaderMaterial; textures: Map<string, Texture>; loader: TextureLoader } | null>(null);
  const hotspots = useRef<Hotspot[]>(room.hotspots);
  useEffect(() => {
    hotspots.current = room.hotspots;
  }, [room]);

  const loadTexture = useCallback((src: string) => {
    const t = three.current;
    if (!t) return Promise.reject(new Error("Viewer not ready"));
    const cached = t.textures.get(src);
    if (cached) return Promise.resolve(cached);
    return new Promise<Texture>((resolve, reject) =>
      t.loader.load(
        src,
        (texture) => {
          texture.colorSpace = SRGBColorSpace;
          texture.generateMipmaps = false;
          texture.minFilter = LinearFilter;
          texture.magFilter = LinearFilter;
          t.textures.set(src, texture);
          resolve(texture);
        },
        undefined,
        reject,
      ),
    );
  }, []);

  // Set up the renderer once.
  useEffect(() => {
    const host = canvasHolder.current;
    if (!host) return;
    const renderer = new WebGLRenderer({ antialias: false, alpha: false, powerPreference: "high-performance" });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = SRGBColorSpace;
    host.appendChild(renderer.domElement);
    renderer.domElement.style.display = "block";
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    const camera = new PerspectiveCamera(75, 1, 0.1, 100);
    const blank = new Texture();
    const material = new ShaderMaterial({ uniforms: { from: { value: blank }, to: { value: blank }, mixAmount: { value: 0 } }, vertexShader: vertex, fragmentShader: fragment, side: BackSide, depthWrite: false });
    const sphere = new Mesh(new SphereGeometry(10, 96, 64), material);
    const scene = new Scene();
    scene.add(sphere);
    const loader = new TextureLoader();
    three.current = { renderer, camera, material, textures: new Map(), loader };

    const resize = () => {
      const { clientWidth, clientHeight } = host;
      renderer.setSize(clientWidth, clientHeight, false);
      camera.aspect = clientWidth / Math.max(1, clientHeight);
      camera.updateProjectionMatrix();
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(host);

    let frame = 0;
    const target = new Vector3();
    const point = new Vector3();
    let lastHeading = 0;
    const draw = () => {
      frame = requestAnimationFrame(draw);
      const s = state.current;
      const yaw = s.yaw;
      const pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, s.pitch));
      const [x, y, z] = directionFromYawPitch(yaw, pitch);
      camera.position.set(0, 0, 0);
      target.set(x, y, z);
      camera.lookAt(target);
      if (camera.fov !== s.fov) {
        camera.fov = s.fov;
        camera.updateProjectionMatrix();
      }
      material.uniforms.mixAmount.value = s.mix;
      renderer.render(scene, camera);
      // Doorway markers follow the picture: each is placed where its direction lands on screen.
      const layer = markerLayer.current;
      if (layer) {
        const width = host.clientWidth;
        const heightPx = host.clientHeight;
        for (const element of Array.from(layer.children) as HTMLElement[]) {
          const spot = hotspots.current.find((h) => h.key === element.dataset.key);
          if (!spot) continue;
          const [hx, hy, hz] = directionFromYawPitch(spot.yaw, spot.pitch);
          point.set(hx * 5, hy * 5, hz * 5);
          const facing = point.clone().normalize().dot(target) > 0.15;
          point.project(camera);
          const visible = facing && Math.abs(point.x) < 1.1 && Math.abs(point.y) < 1.1 && s.mix === 0;
          element.style.opacity = visible ? "1" : "0";
          element.style.pointerEvents = visible ? "auto" : "none";
          element.style.transform = `translate(-50%, -50%) translate(${((point.x + 1) / 2) * width}px, ${((1 - point.y) / 2) * heightPx}px)`;
        }
      }
      const degrees = Math.round((wrapAngle(yaw) * 180) / Math.PI);
      if (degrees !== lastHeading) {
        lastHeading = degrees;
        setHeading(degrees);
      }
    };
    draw();

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      for (const t of three.current?.textures.values() ?? []) t.dispose();
      material.dispose();
      sphere.geometry.dispose();
      renderer.dispose();
      renderer.domElement.remove();
      three.current = null;
    };
  }, []);

  // Show the opening room, then quietly fetch the rooms next door so stepping through is quick.
  useEffect(() => {
    let live = true;
    const first = view.rooms.find((r) => r.id === view.startId) ?? view.rooms[0];
    loadTexture(first.src)
      .then((texture) => {
        if (!live || !three.current) return;
        three.current.material.uniforms.from.value = texture;
        three.current.material.uniforms.to.value = texture;
        setLoading(false);
      })
      .catch(() => setLoading(false));
    return () => {
      live = false;
    };
  }, [view, loadTexture]);
  useEffect(() => {
    if (loading) return;
    for (const spot of room.hotspots) {
      const next = view.rooms.find((r) => r.id === spot.toRoom);
      if (next) loadTexture(next.src).catch(() => undefined);
    }
  }, [room, view, loading, loadTexture]);

  // Animates a value of the camera state over a time.
  const animate = (ms: number, step: (t: number) => void) =>
    new Promise<void>((resolve) => {
      const start = performance.now();
      const tick = (now: number) => {
        const t = Math.min(1, (now - start) / ms);
        step(ease(t));
        if (t < 1) requestAnimationFrame(tick);
        else resolve();
      };
      requestAnimationFrame(tick);
    });

  // Turns to face the doorway, then walks through: the view narrows a little as the next room fades in.
  const goTo = async (toRoom: string, through?: Hotspot) => {
    const t = three.current;
    const next = view.rooms.find((r) => r.id === toRoom);
    if (!t || !next || moving || next.id === room.id) return;
    setMoving(true);
    try {
      const s = state.current;
      const texturePromise = loadTexture(next.src);
      if (through && !motion) {
        const fromYaw = s.yaw;
        const turn = wrapAngle(through.yaw - fromYaw);
        const fromPitch = s.pitch;
        await animate(Math.min(700, 250 + Math.abs(turn) * 250), (k) => {
          s.yaw = fromYaw + turn * k;
          s.pitch = fromPitch + (through.pitch * 0.4 - fromPitch) * k;
        });
      }
      const texture = await texturePromise;
      t.material.uniforms.to.value = texture;
      const fov = s.fov;
      await animate(650, (k) => {
        s.mix = k;
        s.fov = fov - 18 * Math.sin(k * Math.PI);
      });
      t.material.uniforms.from.value = texture;
      s.mix = 0;
      s.fov = fov;
      setRoomId(next.id);
    } catch {
      // A picture that will not load leaves the visitor where they are.
    } finally {
      setMoving(false);
    }
  };

  // Looking around by dragging, with a pinch or the scroll wheel to zoom.
  useEffect(() => {
    const host = canvasHolder.current;
    if (!host) return;
    const pointers = new Map<number, { x: number; y: number }>();
    let pinch = 0;
    const down = (e: PointerEvent) => {
      host.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    };
    const move = (e: PointerEvent) => {
      const last = pointers.get(e.pointerId);
      if (!last) return;
      const s = state.current;
      if (pointers.size === 2) {
        pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const [a, b] = [...pointers.values()];
        const distance = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch) s.fov = Math.max(MIN_FOV, Math.min(MAX_FOV, s.fov * (pinch / distance)));
        pinch = distance;
        return;
      }
      const perPixel = ((s.fov * Math.PI) / 180) / Math.max(1, host.clientHeight);
      if (!motion) s.yaw -= (e.clientX - last.x) * perPixel;
      s.pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, s.pitch + (e.clientY - last.y) * perPixel));
      if (motion) s.motionPitch += (e.clientY - last.y) * perPixel;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    };
    const up = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      pinch = 0;
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const s = state.current;
      s.fov = Math.max(MIN_FOV, Math.min(MAX_FOV, s.fov + e.deltaY * 0.04));
    };
    host.addEventListener("pointerdown", down);
    host.addEventListener("pointermove", move);
    host.addEventListener("pointerup", up);
    host.addEventListener("pointercancel", up);
    host.addEventListener("wheel", wheel, { passive: false });
    return () => {
      host.removeEventListener("pointerdown", down);
      host.removeEventListener("pointermove", move);
      host.removeEventListener("pointerup", up);
      host.removeEventListener("pointercancel", up);
      host.removeEventListener("wheel", wheel);
    };
  }, [motion]);

  // Looking around by moving an iPad or phone. The first reading sets which way is ahead, so the view does not jump.
  useEffect(() => {
    if (!motion) return;
    let calibrated = false;
    const onOrientation = (e: DeviceOrientationEvent) => {
      if (e.alpha == null || e.beta == null || e.gamma == null) return;
      const look = lookFromOrientation({ alpha: e.alpha, beta: e.beta, gamma: e.gamma });
      const s = state.current;
      if (!calibrated) {
        s.motionOffset = s.yaw - look.yaw;
        s.motionPitch = 0;
        calibrated = true;
      }
      s.yaw = s.motionOffset + look.yaw;
      s.pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, look.pitch + s.motionPitch));
    };
    window.addEventListener("deviceorientation", onOrientation);
    return () => window.removeEventListener("deviceorientation", onOrientation);
  }, [motion]);

  const toggleMotion = async () => {
    if (motion) return setMotion(false);
    const request = (DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> }).requestPermission;
    if (request) {
      const answer = await request().catch(() => "denied");
      if (answer !== "granted") return;
    }
    setMotion(true);
  };

  // Full screen where the browser allows it, otherwise the viewer fills the window (iPhone has no full screen).
  useEffect(() => {
    const onChange = () => setFull(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);
  const toggleFull = async () => {
    const el = holder.current as (HTMLDivElement & { webkitRequestFullscreen?: () => Promise<void> }) | null;
    if (!el) return;
    if (full) {
      if (document.fullscreenElement) await document.exitFullscreen().catch(() => undefined);
      setFull(false);
      return;
    }
    const enter = el.requestFullscreen?.bind(el) ?? el.webkitRequestFullscreen?.bind(el);
    if (enter) await enter().catch(() => setFull(true));
    setFull(true);
  };
  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.fullscreenElement) setFull(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [full]);

  // Arrow keys look around when the viewer has focus.
  const onKeyDown = (e: React.KeyboardEvent) => {
    const s = state.current;
    const step = Math.PI / 18;
    if (e.key === "ArrowLeft") s.yaw -= step;
    else if (e.key === "ArrowRight") s.yaw += step;
    else if (e.key === "ArrowUp") s.pitch = Math.min(PITCH_LIMIT, s.pitch + step);
    else if (e.key === "ArrowDown") s.pitch = Math.max(-PITCH_LIMIT, s.pitch - step);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  const linked = useMemo(() => new Set(view.rooms.map((r) => r.id)), [view.rooms]);
  const button = "inline-flex h-11 items-center gap-2 rounded-full bg-black/55 px-4 text-sm font-medium text-white backdrop-blur-md transition-colors hover:bg-black/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white";

  return (
    <div
      ref={holder}
      className={cn(
        "relative isolate overflow-hidden bg-[#e9e4dc] text-white",
        full ? "fixed inset-0 z-[100] h-dvh w-screen" : cn("w-full rounded-2xl ring-1 ring-foreground/[0.06]", height === "fill" ? "h-full" : "aspect-[4/3] sm:aspect-[16/9]"),
        className,
      )}
    >
      <div
        ref={canvasHolder}
        tabIndex={0}
        onKeyDown={onKeyDown}
        role="img"
        aria-label={`360 degree view of the ${room.name}. Drag to look around, or use the arrow keys.`}
        className="absolute inset-0 cursor-grab touch-none outline-none active:cursor-grabbing"
      />

      <div ref={markerLayer} className="pointer-events-none absolute inset-0">
        {room.hotspots.map((spot) => (
          <button
            key={spot.key}
            data-key={spot.key}
            type="button"
            onClick={() => goTo(spot.toRoom, spot)}
            className="absolute left-0 top-0 flex flex-col items-center gap-1.5 opacity-0 transition-opacity duration-200 focus-visible:outline-none"
            aria-label={`Go to the ${spot.label}`}
          >
            <span aria-hidden className="flex size-12 items-center justify-center rounded-full border-2 border-white/90 bg-white/20 shadow-[0_2px_12px_rgb(0_0_0/0.35)] backdrop-blur-sm transition-transform hover:scale-110">
              <span className="size-3 rounded-full bg-white" />
            </span>
            <span className="rounded-full bg-black/60 px-3 py-1 text-[13px] font-medium whitespace-nowrap backdrop-blur-md">{spot.label}</span>
          </button>
        ))}
      </div>

      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-3 p-3 sm:p-4">
        <div className="pointer-events-auto">
          <label htmlFor={listId} className="sr-only">
            Room
          </label>
          <select
            id={listId}
            value={room.id}
            onChange={(e) => goTo(e.target.value)}
            className="h-11 max-w-[60vw] rounded-full border-0 bg-black/55 pl-4 pr-9 font-medium text-base text-white backdrop-blur-md focus-visible:outline-2 focus-visible:outline-white"
          >
            {view.rooms.map((r) => (
              <option key={r.id} value={r.id} className="text-black">
                {r.name}
              </option>
            ))}
          </select>
        </div>
        <div className="pointer-events-auto flex gap-2">
          {canMotion ? (
            <button type="button" onClick={toggleMotion} className={button} aria-pressed={motion}>
              <Smartphone aria-hidden className="size-4" strokeWidth={1.8} />
              <span className="hidden sm:inline">{motion ? "Stop Moving to Look" : "Move to Look"}</span>
            </button>
          ) : null}
          <button type="button" onClick={toggleFull} className={button} aria-pressed={full}>
            {full ? <Minimize aria-hidden className="size-4" strokeWidth={1.8} /> : <Expand aria-hidden className="size-4" strokeWidth={1.8} />}
            <span className="hidden sm:inline">{full ? "Exit Full Screen" : "Full Screen"}</span>
          </button>
        </div>
      </div>

      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 p-3 sm:p-4">
        <p className="max-w-md rounded-xl bg-black/45 px-3 py-2 text-[12px] leading-snug text-white/90 backdrop-blur-md">{caption ?? "Drag to look around. Tap a circle in a doorway to walk through."}</p>
        <div className="pointer-events-auto">
          <TourMiniPlan map={view.map} current={room.id} at={room.at} heading={heading} linked={linked} onPick={(id) => goTo(id)} />
        </div>
      </div>

      {loading ? (
        <div role="status" className="absolute inset-0 flex items-center justify-center bg-[#e9e4dc] text-sm font-medium text-[#3b352e]">
          Opening the {room.name}
        </div>
      ) : null}
    </div>
  );
}
