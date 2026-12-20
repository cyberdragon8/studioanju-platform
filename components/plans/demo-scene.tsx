"use client";

import { OrbitControls } from "@react-three/drei";
import { Canvas, useFrame } from "@react-three/fiber";
import { useMemo, useRef, useState } from "react";
import { demoHome } from "@/lib/plans/demo-plan";
import { buildSceneModel } from "@/lib/plans/scene";
import { cn } from "@/lib/utils";
import { PlanScene, sceneCanvasProps } from "./plan-scene";

function Ready({ onReady }: { onReady: () => void }) {
  const done = useRef(false);
  useFrame(() => {
    if (done.current) return;
    done.current = true;
    onReady();
  });
  return null;
}

/**
 * The sample home in 3D, turning slowly. Drag to look around it. It does not zoom with the scroll wheel, so the page
 * still scrolls past it. Loaded only in the browser.
 */
export default function DemoScene({ className }: { className?: string }) {
  const model = useMemo(() => {
    const { plan, pieces } = demoHome();
    return buildSceneModel(plan, pieces);
  }, []);
  const [ready, setReady] = useState(false);
  const [still] = useState(() => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [lowPower] = useState(() => typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches);
  const { centre, span } = model;
  return (
    <div className={cn("relative h-full w-full", className)}>
      <Canvas {...sceneCanvasProps} dpr={lowPower ? [1, 1.5] : [1, 2]} camera={{ fov: 34, near: 0.1, far: 500, position: [centre[0] + span * 0.55, span * 0.78, centre[1] + span * 0.85] }}>
        <Ready onReady={() => setReady(true)} />
        <PlanScene model={model} timeOfDay="midday" lowPower={lowPower} />
        <OrbitControls target={[centre[0], 0, centre[1]]} autoRotate={!still} autoRotateSpeed={0.45} enableZoom={false} enablePan={false} enableDamping dampingFactor={0.1} minPolarAngle={0.35} maxPolarAngle={1.15} />
      </Canvas>
      <div aria-hidden className={cn("pointer-events-none absolute inset-0 bg-[#ece6dc] transition-opacity duration-700", ready ? "opacity-0" : "opacity-100")} />
    </div>
  );
}
