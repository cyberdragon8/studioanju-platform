"use client";

import { Environment, Lightformer } from "@react-three/drei";
import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  BackSide,
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  Float32BufferAttribute,
  InstancedMesh,
  LinearFilter,
  Matrix4,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PCFShadowMap,
  PlaneGeometry,
  Quaternion,
  Shape,
  ShapeGeometry,
  SphereGeometry,
  SRGBColorSpace,
  TextureLoader,
  Vector3,
  type DirectionalLight,
  type Material,
  type PointLight,
  type Texture,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { Part } from "@/lib/plans/furniture-shapes";
import type { SceneFurniture, SceneModel, SceneRoom, ShadowBatch, SurfaceBatch } from "@/lib/plans/scene";
import { averageColour, materialFor, setGlow } from "./scene-materials";

// The 3D scene for a floor plan: daylight, floors, walls, ceilings, frames and furniture, drawn from a scene model
// built by buildSceneModel in lib/plans/scene.ts. It has no camera or controls of its own, so it can sit inside any
// React Three Fiber canvas: the studio's 3D view, the client walkthrough and the photo tour all use it.

export type TimeOfDay = "morning" | "midday" | "evening";
export const timesOfDay: { value: TimeOfDay; label: string }[] = [
  { value: "morning", label: "Morning" },
  { value: "midday", label: "Midday" },
  { value: "evening", label: "Evening" },
];

export type PlanSceneProps = {
  model: SceneModel;
  timeOfDay?: TimeOfDay;
  // Ceilings are drawn when standing inside. From above they would hide the rooms.
  showCeiling?: boolean;
  // Room names and furniture names floating in the scene.
  showLabels?: boolean;
  // Smaller labels close to eye height, for walking through.
  walking?: boolean;
  pickedId?: string | null;
  onPick?: (piece: SceneFurniture) => void;
  // Told which piece the pointer is over, and where on screen, so a card with its picture can show beside it.
  onHover?: (piece: SceneFurniture | null, at?: { x: number; y: number }) => void;
  // Fewer lights and smaller shadows, for tablets and phones.
  lowPower?: boolean;
};

// Settings for the canvas that holds the scene: soft shadows and filmic colour.
export const sceneCanvasProps = { shadows: { type: PCFShadowMap }, dpr: [1, 2] as [number, number], gl: { antialias: true, powerPreference: "high-performance" as const } };

type Light = { sun: [number, number]; sunColour: string; sun_: number; skyTop: string; horizon: string; hemiSky: string; hemiGround: string; hemi: number; env: number; glow: number; lamps: number; exposure: number };
// The sun's direction is given as [compass bearing, height above the horizon] in degrees, with the top of the plan as north.
const daylight: Record<TimeOfDay, Light> = {
  morning: { sun: [72, 24], sunColour: "#ffd9b0", sun_: 3.4, skyTop: "#9fbedf", horizon: "#f4e6d4", hemiSky: "#dfe7f0", hemiGround: "#e6dccd", hemi: 1.0, env: 0.95, glow: 0.12, lamps: 0.12, exposure: 1.12 },
  midday: { sun: [12, 62], sunColour: "#fff7ec", sun_: 4.0, skyTop: "#8db2da", horizon: "#eaf0f3", hemiSky: "#e3ebf3", hemiGround: "#e8e1d6", hemi: 1.1, env: 1.05, glow: 0, lamps: 0, exposure: 1.12 },
  evening: { sun: [-78, 7], sunColour: "#ff9d62", sun_: 1.8, skyTop: "#47547a", horizon: "#eeaa80", hemiSky: "#8f97b4", hemiGround: "#4b3c33", hemi: 0.32, env: 0.3, glow: 1, lamps: 1, exposure: 1.1 },
};

function sunDirection([bearing, height]: [number, number]) {
  const b = (bearing * Math.PI) / 180;
  const h = (height * Math.PI) / 180;
  return new Vector3(Math.sin(b) * Math.cos(h), Math.sin(h), -Math.cos(b) * Math.cos(h));
}

function Exposure({ value }: { value: number }) {
  const get = useThree((s) => s.get);
  useEffect(() => {
    get().gl.toneMappingExposure = value;
  }, [get, value]);
  return null;
}

// A sky that fades from the horizon colour to the colour overhead.
function Sky({ top, horizon }: { top: string; horizon: string }) {
  const geometry = useMemo(() => {
    const made = new SphereGeometry(400, 32, 16);
    const position = made.getAttribute("position");
    const colours: number[] = [];
    const a = new Color(horizon);
    const b = new Color(top);
    const c = new Color();
    for (let i = 0; i < position.count; i++) {
      const t = Math.max(0, position.getY(i) / 400);
      c.copy(a).lerp(b, Math.pow(t, 0.6));
      colours.push(c.r, c.g, c.b);
    }
    made.setAttribute("color", new Float32BufferAttribute(colours, 3));
    return made;
  }, [top, horizon]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <mesh geometry={geometry} renderOrder={-1}>
      <meshBasicMaterial vertexColors side={BackSide} depthWrite={false} fog={false} toneMapped={false} />
    </mesh>
  );
}

function Daylight({ model, time, lowPower }: { model: SceneModel; time: TimeOfDay; lowPower: boolean }) {
  const light = useRef<DirectionalLight>(null);
  const preset = daylight[time];
  const { centre, span } = model;
  const direction = sunDirection(preset.sun);
  const reach = span * 0.8 + 2;
  const position: [number, number, number] = [centre[0] + direction.x * span * 1.5, direction.y * span * 1.5, centre[1] + direction.z * span * 1.5];
  useEffect(() => {
    if (!light.current) return;
    light.current.target.position.set(centre[0], 0, centre[1]);
    light.current.target.updateMatrixWorld();
    light.current.shadow.needsUpdate = true;
  }, [centre, time]);
  return (
    <>
      <Exposure value={preset.exposure} />
      <directionalLight
        ref={light}
        position={position}
        color={preset.sunColour}
        intensity={preset.sun_}
        castShadow
        shadow-mapSize={lowPower ? [1024, 1024] : [2048, 2048]}
        shadow-radius={lowPower ? 2 : 4}
        shadow-blurSamples={lowPower ? 8 : 16}
        shadow-bias={-0.0004}
        shadow-normalBias={0.025}
        shadow-camera-left={-reach}
        shadow-camera-right={reach}
        shadow-camera-top={reach}
        shadow-camera-bottom={-reach}
        shadow-camera-near={0.5}
        shadow-camera-far={span * 4}
      />
      <hemisphereLight args={[preset.hemiSky, preset.hemiGround, preset.hemi]} />
      {/* Soft studio light for reflections and an even fill, drawn here rather than loaded. */}
      <Environment resolution={64} frames={1} environmentIntensity={preset.env}>
        <Lightformer form="rect" intensity={2.2} color={preset.hemiSky} position={[0, 6, 0]} rotation-x={Math.PI / 2} scale={[12, 12, 1]} />
        <Lightformer form="rect" intensity={1.4} color={preset.sunColour} position={[direction.x * 8, 2 + direction.y * 4, direction.z * 8]} target={[0, 0, 0]} scale={[8, 3, 1]} />
        <Lightformer form="rect" intensity={0.6} color={preset.hemiGround} position={[0, -3, 0]} rotation-x={-Math.PI / 2} scale={[12, 12, 1]} />
      </Environment>
      <Sky top={preset.skyTop} horizon={preset.horizon} />
    </>
  );
}

// A few point lights moved to the light fittings nearest the viewer, so lamps and pendants light their rooms
// without the cost of a light for every fitting.
function InteriorLights({ model, time, lowPower }: { model: SceneModel; time: TimeOfDay; lowPower: boolean }) {
  const count = lowPower ? 3 : 5;
  const refs = useRef<(PointLight | null)[]>([]);
  const level = daylight[time].lamps;
  const last = useRef(0);
  useEffect(() => setGlow(daylight[time].glow), [time]);
  useFrame(({ camera, clock }) => {
    if (clock.elapsedTime - last.current < 0.25) return;
    last.current = clock.elapsedTime;
    const ranked = [...model.lights].sort((a, b) => {
      const da = (a.position[0] - camera.position.x) ** 2 + (a.position[2] - camera.position.z) ** 2;
      const db = (b.position[0] - camera.position.x) ** 2 + (b.position[2] - camera.position.z) ** 2;
      return da - db;
    });
    refs.current.forEach((light, i) => {
      if (!light) return;
      const source = ranked[i];
      if (!source || level === 0) {
        light.intensity = 0;
        return;
      }
      light.position.set(...source.position);
      light.color.set(source.colour);
      light.intensity = level * (source.kind === "lamp" ? 4 : source.kind === "fitting" ? 9 : 6);
    });
  });
  return (
    <>
      {Array.from({ length: count }, (_, i) => (
        <pointLight
          key={i}
          ref={(light) => {
            refs.current[i] = light;
          }}
          intensity={0}
          distance={7}
          decay={1.6}
        />
      ))}
    </>
  );
}

function outlineShape(outline: [number, number][], flip: boolean) {
  const made = new Shape();
  outline.forEach(([x, z], i) => (i === 0 ? made.moveTo(x, flip ? -z : z) : made.lineTo(x, flip ? -z : z)));
  made.closePath();
  return made;
}

// A surface with a picture but no recorded colour takes the picture's average colour once it has loaded.
function useSpecColour(spec: { colour: string; image?: string | null }) {
  const [colour, setColour] = useState(spec.colour);
  useEffect(() => {
    if (!spec.image) return;
    let live = true;
    averageColour(spec.image).then((found) => {
      if (live && found) setColour(found);
    });
    return () => {
      live = false;
    };
  }, [spec.image]);
  return spec.image ? colour : spec.colour;
}

function useSurfaceMaterial(spec: SurfaceBatch["spec"]) {
  const colour = useSpecColour(spec);
  return useMemo(() => materialFor({ ...spec, colour }, "surface"), [spec, colour]);
}

function RoomFloor({ room }: { room: SceneRoom }) {
  const geometry = useMemo(() => new ShapeGeometry(outlineShape(room.outline, true)), [room.outline]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const material = useSurfaceMaterial(room.surfaces.floor);
  return <mesh geometry={geometry} material={material} rotation={[-Math.PI / 2, 0, 0]} receiveShadow />;
}

function RoomCeiling({ room, height }: { room: SceneRoom; height: number }) {
  const geometry = useMemo(() => new ShapeGeometry(outlineShape(room.outline, false)), [room.outline]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const material = useSurfaceMaterial(room.surfaces.ceiling);
  return <mesh geometry={geometry} material={material} rotation={[Math.PI / 2, 0, 0]} position={[0, height, 0]} receiveShadow />;
}

function Surface({ batch }: { batch: SurfaceBatch }) {
  const geometry = useMemo(() => {
    const made = new BufferGeometry();
    made.setAttribute("position", new Float32BufferAttribute(batch.positions, 3));
    made.setAttribute("normal", new Float32BufferAttribute(batch.normals, 3));
    made.setAttribute("uv", new Float32BufferAttribute(batch.uvs, 2));
    made.setIndex(batch.indices);
    made.computeBoundingSphere();
    return made;
  }, [batch]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const material = useSurfaceMaterial(batch.spec);
  return <mesh geometry={geometry} material={material} castShadow receiveShadow />;
}

let shadowTexture: Texture | null = null;
let blobTexture: Texture | null = null;
// A soft fade from dark to clear, for the strips where walls meet floors and ceilings.
function fadeTexture() {
  if (shadowTexture) return shadowTexture;
  const canvas = document.createElement("canvas");
  canvas.width = 4;
  canvas.height = 64;
  const ctx = canvas.getContext("2d")!;
  const gradient = ctx.createLinearGradient(0, 0, 0, 64);
  gradient.addColorStop(0, "#ffffff");
  gradient.addColorStop(0.35, "#5a5a5a");
  gradient.addColorStop(1, "#000000");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 4, 64);
  shadowTexture = new CanvasTexture(canvas);
  shadowTexture.flipY = false;
  return shadowTexture;
}
// A soft rounded square, for the shadow under each piece of furniture.
function blob() {
  if (blobTexture) return blobTexture;
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const image = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = Math.abs((x + 0.5) / size - 0.5) * 2;
      const dy = Math.abs((y + 0.5) / size - 0.5) * 2;
      const r = Math.pow(dx ** 4 + dy ** 4, 0.25);
      const t = Math.min(1, Math.max(0, (r - 0.5) / 0.5));
      const v = Math.round(255 * (1 - t * t * (3 - 2 * t)));
      const k = (y * size + x) * 4;
      image.data[k] = v;
      image.data[k + 1] = v;
      image.data[k + 2] = v;
      image.data[k + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  blobTexture = new CanvasTexture(canvas);
  return blobTexture;
}

function ShadowStrips({ batch, strength }: { batch: ShadowBatch; strength: number }) {
  const geometry = useMemo(() => {
    const made = new BufferGeometry();
    made.setAttribute("position", new Float32BufferAttribute(batch.positions, 3));
    made.setAttribute("uv", new Float32BufferAttribute(batch.uvs, 2));
    made.setIndex(batch.indices);
    return made;
  }, [batch]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const material = useMemo(() => new MeshBasicMaterial({ color: "#000000", transparent: true, opacity: strength, alphaMap: fadeTexture(), depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }), [strength]);
  if (!batch.indices.length) return null;
  return <mesh geometry={geometry} material={material} renderOrder={1} />;
}

const unitBox = new BoxGeometry(1, 1, 1);
const unitCylinder = new CylinderGeometry(0.5, 0.5, 1, 32);
const unitSphere = new SphereGeometry(0.5, 28, 18);
// A lamp shade: open at both ends, narrower at the top.
const unitShade = new CylinderGeometry(0.36, 0.5, 1, 32, 1, true);
const unitDisc = new CylinderGeometry(0.5, 0.5, 1, 48);
const softBoxes = new Map<string, BufferGeometry>();
function softBox(size: [number, number, number]) {
  const [w, h, d] = size.map((n) => Math.max(0.005, Math.round(n * 200) / 200));
  const key = `${w}x${h}x${d}`;
  let found = softBoxes.get(key);
  if (!found) {
    found = new RoundedBoxGeometry(w, h, d, 3, Math.min(0.045, Math.min(w, h, d) * 0.35));
    softBoxes.set(key, found);
  }
  return found;
}

function geometryFor(part: Part): { key: string; geometry: BufferGeometry; scaled: boolean } {
  if (part.shape === "soft") {
    const geometry = softBox(part.size);
    return { key: `soft:${geometry.uuid}`, geometry, scaled: false };
  }
  if (part.shape === "cylinder") return { key: "cylinder", geometry: unitCylinder, scaled: true };
  if (part.shape === "sphere") return { key: "sphere", geometry: unitSphere, scaled: true };
  if (part.shape === "cone") return { key: "cone", geometry: unitShade, scaled: true };
  if (part.shape === "disc") return { key: "disc", geometry: unitDisc, scaled: true };
  return { key: "box", geometry: unitBox, scaled: true };
}

const PICKED = "#c4453f";

type Group = { geometry: BufferGeometry; material: Material; matrices: Matrix4[]; colours: string[]; ids: string[]; shadow: boolean };

// Every part of every piece, gathered by shape and material so each gathering is drawn in one go.
function buildInstances(furniture: SceneFurniture[], pickedId: string | null) {
  const groups = new Map<string, Group>();
  const pictures: { id: string; matrix: Matrix4; image: string }[] = [];
  const piece = new Object3D();
  const part = new Object3D();
  const matrix = new Matrix4();
  for (const f of furniture) {
    piece.position.set(f.position[0], f.position[1], f.position[2]);
    piece.rotation.set(0, f.rotationY, 0);
    piece.updateMatrix();
    for (const p of f.parts) {
      const spec = f.materials[p.slot];
      const { key: shapeKey, geometry, scaled } = geometryFor(p);
      part.position.set(p.at[0], p.at[1], p.at[2]);
      part.rotation.set(p.tiltX ?? 0, 0, 0);
      if (scaled) part.scale.set(p.size[0], p.size[1], p.size[2]);
      else part.scale.set(1, 1, 1);
      part.updateMatrix();
      matrix.multiplyMatrices(piece.matrix, part.matrix);
      if (p.slot === "picture" && spec.image) {
        pictures.push({ id: f.id, matrix: matrix.clone(), image: spec.image });
        continue;
      }
      const ghost = !f.sized;
      const key = `${shapeKey}|${spec.kind}|${ghost ? "ghost" : ""}`;
      let group = groups.get(key);
      if (!group) groups.set(key, (group = { geometry, material: materialFor(spec, "furniture", { ghost }), matrices: [], colours: [], ids: [], shadow: spec.kind !== "glass" && p.slot !== "bulb" && f.kind !== "rug" }));
      group.matrices.push(matrix.clone());
      group.colours.push(pickedId === f.id ? PICKED : spec.colour);
      group.ids.push(f.id);
    }
  }
  const meshes = [...groups.values()].map((g) => {
    const mesh = new InstancedMesh(g.geometry, g.material, g.matrices.length);
    const colour = new Color();
    g.matrices.forEach((m, i) => {
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, colour.set(g.colours[i]));
    });
    mesh.castShadow = g.shadow;
    mesh.receiveShadow = true;
    mesh.userData.ids = g.ids;
    mesh.computeBoundingSphere();
    return mesh;
  });
  return { meshes, pictures };
}

function Picture({ matrix, image }: { matrix: Matrix4; image: string }) {
  const texture = useOwnImage(image);
  const parts = useMemo(() => {
    const position = new Vector3();
    const quaternion = new Quaternion();
    const scale = new Vector3();
    matrix.decompose(position, quaternion, scale);
    return { position, quaternion, scale };
  }, [matrix]);
  return (
    <mesh position={parts.position} quaternion={parts.quaternion} scale={parts.scale} castShadow>
      <boxGeometry args={[1, 1, 1]} />
      <meshStandardMaterial color={texture ? "#ffffff" : "#e6dfd2"} map={texture} roughness={0.85} />
    </mesh>
  );
}

function Furniture({ furniture, pickedId, onPick, onHover }: { furniture: SceneFurniture[]; pickedId: string | null; onPick?: (piece: SceneFurniture) => void; onHover?: PlanSceneProps["onHover"] }) {
  const { meshes, pictures } = useMemo(() => buildInstances(furniture, pickedId), [furniture, pickedId]);
  useEffect(() => () => meshes.forEach((m) => m.dispose()), [meshes]);
  const byId = useMemo(() => new Map(furniture.map((f) => [f.id, f])), [furniture]);
  const click = (e: ThreeEvent<MouseEvent>) => {
    if (!onPick || e.instanceId === undefined) return;
    const id = (e.object.userData.ids as string[] | undefined)?.[e.instanceId];
    const found = id ? byId.get(id) : undefined;
    if (!found) return;
    e.stopPropagation();
    onPick(found);
  };
  const hover = (e: ThreeEvent<PointerEvent>) => {
    if (!onHover || e.instanceId === undefined) return;
    const id = (e.object.userData.ids as string[] | undefined)?.[e.instanceId];
    const found = id ? byId.get(id) : undefined;
    e.stopPropagation();
    onHover(found ?? null, { x: e.nativeEvent.clientX, y: e.nativeEvent.clientY });
  };
  return (
    <>
      {meshes.map((mesh) => (
        <primitive key={mesh.uuid} object={mesh} onClick={onPick ? click : undefined} onPointerMove={onHover ? hover : undefined} onPointerOut={onHover ? () => onHover(null) : undefined} />
      ))}
      {pictures.map((p, i) => (
        <Picture key={`${p.id}-${i}`} matrix={p.matrix} image={p.image} />
      ))}
    </>
  );
}

// A soft shadow on the floor under each standing piece, where daylight from the windows would not reach.
function ContactShadows({ furniture }: { furniture: SceneFurniture[] }) {
  const mesh = useMemo(() => {
    const standing = furniture.filter((f) => f.mount === "floor" && f.kind !== "rug" && f.height > 0.1);
    const made = new InstancedMesh(new PlaneGeometry(1, 1), new MeshBasicMaterial({ color: "#000000", transparent: true, opacity: 0.38, alphaMap: blob(), depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }), Math.max(1, standing.length));
    const o = new Object3D();
    standing.forEach((f, i) => {
      o.position.set(f.position[0], 0.024, f.position[2]);
      o.rotation.set(-Math.PI / 2, 0, f.rotationY);
      o.scale.set(f.width * 1.06 + 0.12, f.depth * 1.06 + 0.12, 1);
      o.updateMatrix();
      made.setMatrixAt(i, o.matrix);
    });
    made.count = standing.length;
    made.renderOrder = 2;
    return made;
  }, [furniture]);
  useEffect(
    () => () => {
      mesh.geometry.dispose();
      (mesh.material as Material).dispose();
    },
    [mesh],
  );
  return <primitive object={mesh} />;
}

const frameMaterial = new MeshStandardMaterial({ color: "#3d3c39", roughness: 0.45, metalness: 0.5 });
const trimMaterial = new MeshStandardMaterial({ color: "#f3f1eb", roughness: 0.4 });

// Window frames, glass and door architraves, each kind drawn in one go.
function Fixtures({ model }: { model: SceneModel }) {
  const meshes = useMemo(() => {
    const glass = materialFor({ kind: "glass", colour: "#dfe8ea" }, "surface");
    const o = new Object3D();
    return (["frame", "trim", "glass"] as const).flatMap((slot) => {
      const list = model.fixtures.filter((f) => f.slot === slot);
      if (!list.length) return [];
      const made = new InstancedMesh(unitBox, slot === "frame" ? frameMaterial : slot === "trim" ? trimMaterial : glass, list.length);
      list.forEach((f, i) => {
        o.position.set(...f.position);
        o.rotation.set(0, f.rotationY, 0);
        o.scale.set(...f.size);
        o.updateMatrix();
        made.setMatrixAt(i, o.matrix);
      });
      made.castShadow = slot !== "glass";
      made.receiveShadow = slot !== "glass";
      made.computeBoundingSphere();
      return [made];
    });
  }, [model.fixtures]);
  useEffect(() => () => meshes.forEach((m) => m.dispose()), [meshes]);
  return (
    <>
      {meshes.map((m) => (
        <primitive key={m.uuid} object={m} />
      ))}
    </>
  );
}

// Casts the roof's shadow without being seen, so sunlight reaches the rooms only through doors and windows.
function Roof({ model }: { model: SceneModel }) {
  const { bounds, ceilingHeight } = model;
  const material = useMemo(() => new MeshBasicMaterial({ colorWrite: false, depthWrite: false }), []);
  return (
    <mesh position={[(bounds.minX + bounds.maxX) / 2, ceilingHeight + 0.15, (bounds.minZ + bounds.maxZ) / 2]} material={material} castShadow>
      <boxGeometry args={[bounds.maxX - bounds.minX + 0.6, 0.2, bounds.maxZ - bounds.minZ + 0.6]} />
    </mesh>
  );
}

// A text label that always faces the camera. It is drawn onto a small image inside the 3D scene,
// so nothing is added to the page outside the canvas.
export function Label({ text, position, dark, height }: { text: string; position: [number, number, number]; dark?: boolean; height: number }) {
  const { texture, aspect } = useMemo(() => {
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d")!;
    const font = "600 44px system-ui, sans-serif";
    context.font = font;
    canvas.width = Math.ceil(context.measureText(text).width) + 48;
    canvas.height = 76;
    context.fillStyle = dark ? "#1a1714" : "#fffdf9";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.font = font;
    context.fillStyle = dark ? "#f7f3ed" : "#1a1714";
    context.textBaseline = "middle";
    context.fillText(text, 24, canvas.height / 2 + 2);
    const made = new CanvasTexture(canvas);
    made.minFilter = LinearFilter;
    made.colorSpace = SRGBColorSpace;
    return { texture: made, aspect: canvas.width / canvas.height };
  }, [text, dark]);
  useEffect(() => () => texture.dispose(), [texture]);
  return (
    <sprite position={position} scale={[height * aspect, height, 1]} renderOrder={10}>
      <spriteMaterial map={texture} depthTest={false} transparent toneMapped={false} />
    </sprite>
  );
}

// A picture from our own site, such as a product photo. Only addresses starting with / are loaded, so the view
// can still be captured for a render. A picture that fails to load simply leaves the surface plain.
export function useOwnImage(url: string | null) {
  const [texture, setTexture] = useState<Texture | null>(null);
  useEffect(() => {
    if (!url || !url.startsWith("/")) return;
    let live = true;
    let loaded: Texture | null = null;
    new TextureLoader().load(
      url,
      (t) => {
        t.colorSpace = SRGBColorSpace;
        loaded = t;
        if (live) setTexture(t);
        else t.dispose();
      },
      undefined,
      () => undefined,
    );
    return () => {
      live = false;
      loaded?.dispose();
      setTexture(null);
    };
  }, [url]);
  return url ? texture : null;
}

export function PlanScene({ model, timeOfDay = "midday", showCeiling = false, showLabels = false, walking = false, pickedId = null, onPick, onHover, lowPower = false }: PlanSceneProps) {
  const { centre, span } = model;
  // Labels grow with the plan so they stay readable from above.
  const labelHeight = Math.max(0.3, span * 0.045);
  return (
    <>
      <Daylight model={model} time={timeOfDay} lowPower={lowPower} />
      <InteriorLights model={model} time={timeOfDay} lowPower={lowPower} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[centre[0], -0.02, centre[1]]} receiveShadow>
        <planeGeometry args={[span * 6 + 40, span * 6 + 40]} />
        <meshStandardMaterial color={showCeiling ? "#b9bc9f" : "#e2dccf"} roughness={1} />
      </mesh>
      {model.rooms.map((r) => (
        <group key={r.id}>
          <RoomFloor room={r} />
          {showCeiling ? <RoomCeiling room={r} height={model.ceilingHeight} /> : null}
          {showLabels && !walking ? <Label text={r.name} position={[r.centre[0], 0.4, r.centre[1]]} dark height={labelHeight} /> : null}
        </group>
      ))}
      {model.surfaces.map((batch) => (
        <Surface key={batch.key} batch={batch} />
      ))}
      <ShadowStrips batch={model.floorShadows} strength={0.3} />
      {showCeiling ? <ShadowStrips batch={model.ceilingShadows} strength={0.22} /> : null}
      {showCeiling ? <Roof model={model} /> : null}
      <Fixtures model={model} />
      <Furniture furniture={model.furniture} pickedId={pickedId} onPick={onPick} onHover={onHover} />
      <ContactShadows furniture={model.furniture} />
      {showLabels
        ? model.furniture.map((piece) => <Label key={piece.id} text={piece.name} position={[piece.position[0], piece.position[1] + piece.height + (walking ? 0.2 : labelHeight * 0.8), piece.position[2]]} height={walking ? 0.14 : labelHeight * 0.8} />)
        : null}
    </>
  );
}
