"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { LevelData } from "@/lib/plans/scene-data";
import type { SceneFinish } from "@/lib/plans/scene";

// The 3D engine only runs in the browser and is large, so it loads when the client chooses to walk through.
const Walkthrough = dynamic(() => import("@/components/plans/walkthrough").then((m) => m.Walkthrough), {
  ssr: false,
  loading: () => (
    <div role="status" className="fixed inset-0 z-50 flex animate-pulse items-center justify-center bg-background font-heading text-2xl text-muted-foreground motion-reduce:animate-none">
      Opening Your Home
    </div>
  ),
});

// A section that opens a read only walkthrough of the home, full screen, with the chosen finishes and furniture.
export function WalkTheHome({ levels, finishes, onOpenChange }: { levels: LevelData[]; finishes: SceneFinish[]; onOpenChange: (open: boolean) => void }) {
  const [open, setOpen] = useState(false);
  const set = (next: boolean) => {
    setOpen(next);
    onOpenChange(next);
  };
  if (!levels.length) return <p className="mt-8 text-muted-foreground">The walkthrough is not ready yet. Your designer will add it soon.</p>;
  const rooms = levels.reduce((n, l) => n + l.plan.rooms.length, 0);
  return (
    <div className="mt-10 max-w-3xl rounded-3xl bg-card p-6 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] sm:p-8">
      <p className="text-lg leading-relaxed text-foreground/80">
        Step inside your home in 3D and walk from room to room. {levels.length > 1 ? `It has ${levels.length} levels and ${rooms} rooms. ` : rooms === 1 ? "" : `It has ${rooms} rooms. `}
        Floors, walls and furniture show the finishes and pieces chosen for you, at their real size. Try the morning, midday and evening light.
      </p>
      <ul className="mt-5 grid gap-1.5 text-[15px] text-foreground/80">
        <li>On an iPad, push the round stick to walk and drag to look around.</li>
        <li>On a computer, use the arrow keys or W, A, S and D, and drag to look around.</li>
        <li>Tap a room on the small plan to go straight there.</li>
      </ul>
      <Button type="button" size="lg" className="mt-6 h-12 px-7 text-[15px]" onClick={() => set(true)}>
        Walk the Home
      </Button>
      {open ? <Walkthrough levels={levels} finishes={finishes} startFullScreen onClose={() => set(false)} /> : null}
    </div>
  );
}
