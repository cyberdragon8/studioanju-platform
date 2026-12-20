"use client";

import { OrbitControls } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef, useState } from "react";
import { Euler, Matrix4, Quaternion, Vector3, type PerspectiveCamera } from "three";
import type { SceneModel } from "@/lib/plans/scene";
import { EYE_HEIGHT, forwardOf, rightOf, step, type Collider } from "@/lib/plans/walk";

// The camera for walking through a plan: smooth first person movement that slides along walls and furniture,
// an orbiting overview from above, and gentle moves between the two and from room to room.

export type Pose = { x: number; z: number; yaw: number; pitch: number };
export type Goal = { x: number; z: number; yaw: number; nonce: number };
// A saved view from above: where the camera is and the point it looks at, in metres.
export type OrbitView = { position: [number, number, number]; target: [number, number, number]; nonce: number };
export type CameraMode = "overview" | "walk" | "plan";
// Held by the page and filled by the keyboard, the drag to look and the touch stick. Read every frame.
export type WalkInput = {
  press: (key: string) => void;
  release: (key: string) => void;
  clear: () => void;
  stick: (x: number, y: number) => void;
  look: (dx: number, dy: number) => void;
  // What has happened since the last frame. The look so far is used up.
  take: () => { keys: Set<string>; stick: { x: number; y: number }; look: { dx: number; dy: number } };
};
export function createInput(): WalkInput {
  const keys = new Set<string>();
  let stick = { x: 0, y: 0 };
  let look = { dx: 0, dy: 0 };
  return {
    press: (key) => void keys.add(key),
    release: (key) => void keys.delete(key),
    clear: () => keys.clear(),
    stick: (x, y) => void (stick = { x, y }),
    look: (dx, dy) => void (look = { dx: look.dx + dx, dy: look.dy + dy }),
    take: () => {
      const taken = { keys, stick, look };
      look = { dx: 0, dy: 0 };
      return taken;
    },
  };
}

// Where the viewer stands, shared with the mini map and room label without redrawing the 3D view.
export type PoseStore = { get: () => Pose | null; set: (pose: Pose | null) => void; subscribe: (listener: () => void) => () => void };
export function createPoseStore(): PoseStore {
  let pose: Pose | null = null;
  const listeners = new Set<() => void>();
  return {
    get: () => pose,
    set: (next) => {
      pose = next;
      listeners.forEach((l) => l());
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

const WALK_SPEED = 1.5;
const RUN_SPEED = 2.8;
const TURN_SPEED = 1.9;
const LOOK = 0.0042;
const MOVE_TIME = 0.9;
const WALK_FOV = 68;
const OVERVIEW_FOV = 42;

const forwardKeys = ["w", "arrowup"];
const backKeys = ["s", "arrowdown"];
const leftKeys = ["a"];
const rightKeys = ["d"];
const turnLeftKeys = ["arrowleft", "q"];
const turnRightKeys = ["arrowright", "e"];
export const walkKeys = new Set([...forwardKeys, ...backKeys, ...leftKeys, ...rightKeys, ...turnLeftKeys, ...turnRightKeys, "shift"]);

export function overviewPose(model: SceneModel) {
  const { centre, span } = model;
  return { position: new Vector3(centre[0] + span * 0.42, span * 1.0, centre[1] + span * 0.92), target: new Vector3(centre[0], 0.2, centre[1]) };
}

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const any = (keys: Set<string>, list: string[]) => list.some((k) => keys.has(k));

type Move = { key: string; fromPosition: Vector3; fromQuaternion: Quaternion; fromFov: number; toPosition: Vector3; toQuaternion: Quaternion; toFov: number; t: number; then: Pose | null };

// Straight down over the plan, with the top of the plan at the top of the screen.
export function planPose(model: SceneModel) {
  const { centre, span } = model;
  return { position: new Vector3(centre[0], span * 1.35 + 2, centre[1] + 0.01), target: new Vector3(centre[0], 0, centre[1]) };
}

export function WalkCamera({ mode, model, colliders, goal, input, store, view = null }: { mode: CameraMode; model: SceneModel; colliders: Collider[]; goal: Goal | null; input: WalkInput; store: PoseStore; view?: OrbitView | null }) {
  const get = useThree((s) => s.get);
  const move = useRef<Move | null>(null);
  const pose = useRef<Pose | null>(null);
  const velocity = useRef<[number, number]>([0, 0]);
  const lastShared = useRef(0);
  const overview = mode === "plan" ? planPose(model) : view ? { position: new Vector3(...view.position), target: new Vector3(...view.target) } : overviewPose(model);
  // Start a move whenever the mode changes or a new place to stand is asked for. The orbit controls take over
  // once a move to the overview has finished.
  const goalKey = mode === "walk" ? (goal?.nonce ?? 0) : mode === "overview" ? -1 - (view?.nonce ?? 0) : -1;
  const moveKey = `${mode}|${goalKey}|${model.centre.join(",")}|${model.span}`;
  const [settled, setSettled] = useState("");
  const orbiting = mode !== "walk" && settled === moveKey;
  useEffect(() => {
    const camera = get().camera as PerspectiveCamera;
    const toQuaternion = new Quaternion();
    let toPosition: Vector3;
    let then: Pose | null = null;
    if (mode === "walk" && goal) {
      then = { x: goal.x, z: goal.z, yaw: goal.yaw, pitch: -0.06 };
      toPosition = new Vector3(goal.x, EYE_HEIGHT, goal.z);
      toQuaternion.setFromEuler(new Euler(then.pitch, then.yaw, 0, "YXZ"));
    } else {
      toPosition = overview.position.clone();
      toQuaternion.setFromRotationMatrix(new Matrix4().lookAt(toPosition, overview.target, new Vector3(0, 1, 0)));
    }
    move.current = { key: moveKey, fromPosition: camera.position.clone(), fromQuaternion: camera.quaternion.clone(), fromFov: camera.fov, toPosition, toQuaternion, toFov: mode === "walk" ? WALK_FOV : OVERVIEW_FOV, t: 0, then };
    if (mode !== "walk") {
      pose.current = null;
      store.set(null);
    }
    // overview only changes with the model, which also changes goalKey's meaning; reading it here is enough.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moveKey]);

  useFrame((state, rawDelta) => {
    const camera = state.camera as PerspectiveCamera;
    const delta = Math.min(rawDelta, 0.05);
    const m = move.current;
    if (m) {
      m.t = Math.min(1, m.t + delta / MOVE_TIME);
      const k = ease(m.t);
      camera.position.lerpVectors(m.fromPosition, m.toPosition, k);
      camera.quaternion.slerpQuaternions(m.fromQuaternion, m.toQuaternion, k);
      camera.fov = m.fromFov + (m.toFov - m.fromFov) * k;
      camera.updateProjectionMatrix();
      if (m.t >= 1) {
        move.current = null;
        if (m.then) {
          pose.current = { ...m.then };
          velocity.current = [0, 0];
          store.set({ ...m.then });
        }
        setSettled(m.key);
      }
      return;
    }
    const p = pose.current;
    if (mode !== "walk" || !p) return;
    const i = input.take();

    // Looking: drag on the view, or the arrow keys to turn.
    p.yaw -= i.look.dx * LOOK;
    p.pitch = Math.max(-1.1, Math.min(0.9, p.pitch - i.look.dy * LOOK));
    p.yaw += ((any(i.keys, turnLeftKeys) ? 1 : 0) - (any(i.keys, turnRightKeys) ? 1 : 0)) * TURN_SPEED * delta;

    // Walking: keys or the touch stick, easing in and out so it feels like walking rather than sliding.
    const ahead = (any(i.keys, forwardKeys) ? 1 : 0) - (any(i.keys, backKeys) ? 1 : 0) - i.stick.y;
    const across = (any(i.keys, rightKeys) ? 1 : 0) - (any(i.keys, leftKeys) ? 1 : 0) + i.stick.x;
    const length = Math.hypot(ahead, across);
    const scale = length > 1 ? 1 / length : 1;
    const speed = i.keys.has("shift") ? RUN_SPEED : WALK_SPEED;
    const [fx, fz] = forwardOf(p.yaw);
    const [rx, rz] = rightOf(p.yaw);
    const want: [number, number] = [(fx * ahead + rx * across) * scale * speed, (fz * ahead + rz * across) * scale * speed];
    const blend = 1 - Math.exp(-delta * 9);
    velocity.current = [velocity.current[0] + (want[0] - velocity.current[0]) * blend, velocity.current[1] + (want[1] - velocity.current[1]) * blend];
    const [vx, vz] = velocity.current;
    if (Math.abs(vx) > 1e-4 || Math.abs(vz) > 1e-4) [p.x, p.z] = step(p.x, p.z, vx * delta, vz * delta, colliders);

    camera.position.set(p.x, EYE_HEIGHT, p.z);
    camera.quaternion.setFromEuler(new Euler(p.pitch, p.yaw, 0, "YXZ"));
    const now = performance.now();
    if (now - lastShared.current > 80) {
      lastShared.current = now;
      store.set({ ...p });
    }
  });

  if (!orbiting) return null;
  // From above, the plan can be moved and zoomed but not tipped, so it stays a plan.
  if (mode === "plan") return <OrbitControls key={moveKey} makeDefault target={overview.target} enableRotate={false} screenSpacePanning enableDamping dampingFactor={0.12} minDistance={2} maxDistance={model.span * 3} />;
  return <OrbitControls key={moveKey} makeDefault target={overview.target} enableDamping dampingFactor={0.12} maxPolarAngle={Math.PI / 2.08} minDistance={2} maxDistance={model.span * 3} />;
}
