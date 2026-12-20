"use client";

import type { SceneFinish } from "@/lib/plans/scene";
import { Walkthrough, type WalkLevel } from "./walkthrough";

export type ViewerTour = { projectId: string; tourPlanId: string | null } | null;

// The studio's 3D view of a home: every level, with labels, camera bookmarks, product pictures on hover, capture for
// a render and Use for Photo Tour.
export default function PlanViewer({ levels, initialLevelId, finishes = [], tour = null }: { levels: WalkLevel[]; initialLevelId?: string; finishes?: SceneFinish[]; tour?: ViewerTour }) {
  return <Walkthrough levels={levels} initialLevelId={initialLevelId} finishes={finishes} capture labels bookmarks tour={tour} />;
}
