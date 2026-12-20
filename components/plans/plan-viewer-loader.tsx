"use client";

import dynamic from "next/dynamic";
import type { SceneFinish } from "@/lib/plans/scene";
import type { ViewerTour } from "./plan-viewer";
import type { WalkLevel } from "./walkthrough";

// The 3D engine only runs in the browser, so it is loaded after the page.
const Viewer = dynamic(() => import("./plan-viewer"), {
  ssr: false,
  loading: () => (
    <div role="status" className="flex aspect-[16/9] w-full animate-pulse items-center motion-reduce:animate-none justify-center rounded-2xl bg-muted text-muted-foreground ring-1 ring-foreground/[0.06]">
      Loading the 3D View
    </div>
  ),
});

export function PlanViewerLoader(props: { levels: WalkLevel[]; initialLevelId?: string; finishes?: SceneFinish[]; tour?: ViewerTour }) {
  return <Viewer {...props} />;
}
