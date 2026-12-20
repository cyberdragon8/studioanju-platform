"use client";

import { Box, ListChecks, Upload } from "lucide-react";
import dynamic from "next/dynamic";

const DemoScene = dynamic(() => import("./demo-scene"), {
  ssr: false,
  loading: () => <div role="status" aria-label="Loading the sample home" className="h-full w-full animate-pulse bg-[#ece6dc] motion-reduce:animate-none" />,
});

const steps = [
  { title: "Add the Plan", line: "Bring it in from the listing, upload a PDF or photo, or draw it.", icon: Upload },
  { title: "Check the Rooms", line: "Each room is redrawn and sized. Match them to your rooms in one click.", icon: ListChecks },
  { title: "See It in 3D", line: "Walk through with the chosen furniture, then take a view for a render.", icon: Box },
];

/**
 * The top of Floor Plans before a project has a plan: a sample home in 3D, turning slowly, with what the page does in
 * three steps. The sample is the same 3D view and automatic furniture placing a real plan gets.
 */
export function PlansShowcase() {
  return (
    <section aria-labelledby="plans-showcase-title" data-guide="plans.showcase" className="rise mb-6 overflow-hidden rounded-3xl bg-card shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
      <div className="grid lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <div className="relative aspect-[16/11] min-h-64 lg:aspect-auto lg:min-h-[26rem]">
          <DemoScene />
          <p className="pointer-events-none absolute left-4 top-4 rounded-full bg-background/90 px-3 py-1 text-xs font-medium text-foreground shadow-sm ring-1 ring-foreground/10">Sample Home</p>
          <p className="pointer-events-none absolute bottom-4 left-4 rounded-md bg-background/85 px-2.5 py-1 text-xs text-muted-foreground ring-1 ring-foreground/10 pointer-coarse:hidden">Drag to look around</p>
        </div>
        <div className="grid content-center gap-6 p-6 sm:p-8 lg:p-10">
          <div className="grid gap-2.5">
            <h2 id="plans-showcase-title" className="font-heading text-[1.9rem] leading-[1.1] text-balance sm:text-[2.3rem]">
              Turn Any Floor Plan Into a Home You Can Walk Through
            </h2>
            <p className="max-w-md text-[15px] leading-relaxed text-muted-foreground">Rooms are measured, matched to your project and furnished with the products you choose, at their real size.</p>
          </div>
          <ol className="grid gap-4">
            {steps.map((s, i) => {
              const Icon = s.icon;
              return (
                <li key={s.title} className="grid grid-cols-[2.5rem_minmax(0,1fr)] items-start gap-3">
                  <span aria-hidden className="flex size-10 items-center justify-center rounded-xl bg-muted text-foreground">
                    <Icon className="size-[18px]" strokeWidth={1.7} />
                  </span>
                  <span className="grid gap-0.5">
                    <span className="text-[15px] font-semibold leading-tight">
                      <span className="sr-only">Step {i + 1}: </span>
                      {s.title}
                    </span>
                    <span className="text-sm leading-relaxed text-muted-foreground">{s.line}</span>
                  </span>
                </li>
              );
            })}
          </ol>
        </div>
      </div>
    </section>
  );
}
