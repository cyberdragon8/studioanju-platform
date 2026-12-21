import { cn } from "@/lib/utils";

/**
 * The shape of a screen while its data loads: a title, then soft blocks where the content will be. The side menu
 * and top bar stay as they are, so moving between screens answers straight away. No words, just shapes.
 */

const block = "rounded-xl bg-muted";

function Bar({ className }: { className?: string }) {
  return <div className={cn("rounded-md bg-muted", className)} />;
}

/** Matches PageHeader: a large title, a line of intro and a button on the right. */
export function HeaderSkeleton({ action = true, compact = false }: { action?: boolean; compact?: boolean }) {
  return (
    <div className={cn("flex flex-wrap items-end justify-between gap-x-8 gap-y-5", compact ? "mb-6" : "mb-12")}>
      <div className="min-w-0 max-w-3xl flex-1">
        {compact ? <Bar className="mb-3 h-3 w-40" /> : null}
        <Bar className={compact ? "h-10 w-72 max-w-full" : "h-12 w-64 max-w-full sm:h-14"} />
        <Bar className="mt-5 h-4 w-[28rem] max-w-full" />
      </div>
      {action ? <Bar className="h-10 w-36" /> : null}
    </div>
  );
}

export type SkeletonBody = "cards" | "list" | "figures-list" | "dashboard" | "tabs-list" | "grid" | "calendar" | "board";

function Figures({ count = 4 }: { count?: number }) {
  return (
    <div className="mb-8 grid grid-cols-2 gap-4 lg:grid-cols-4">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className={cn(block, "h-24")} />
      ))}
    </div>
  );
}

function Rows({ count = 6 }: { count?: number }) {
  return (
    <div className="overflow-hidden rounded-2xl ring-1 ring-foreground/[0.06]">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="flex items-center gap-4 border-b border-border/60 px-5 py-4 last:border-b-0">
          <Bar className="size-9 shrink-0 rounded-full" />
          <div className="min-w-0 flex-1">
            <Bar className="h-4 w-1/3" />
            <Bar className="mt-2 h-3 w-1/2" />
          </div>
          <Bar className="h-4 w-16" />
        </div>
      ))}
    </div>
  );
}

function Tabs() {
  return (
    <div className="mb-6 flex gap-2">
      <Bar className="h-9 w-24" />
      <Bar className="h-9 w-28" />
      <Bar className="h-9 w-20" />
    </div>
  );
}

function Body({ body }: { body: SkeletonBody }) {
  switch (body) {
    case "cards":
      return (
        <>
          <Tabs />
          <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className={cn(block, "h-64")} />
            ))}
          </div>
        </>
      );
    case "grid":
      return (
        <>
          <Tabs />
          <Bar className="mb-6 h-11 w-full" />
          <div className="grid grid-cols-2 gap-5 md:grid-cols-3 xl:grid-cols-4">
            {Array.from({ length: 8 }, (_, i) => (
              <div key={i} className={cn(block, "aspect-[4/5]")} />
            ))}
          </div>
        </>
      );
    case "figures-list":
      return (
        <>
          <Figures />
          <Rows />
        </>
      );
    case "tabs-list":
      return (
        <>
          <Tabs />
          <Rows />
        </>
      );
    case "dashboard":
      return (
        <>
          <Figures count={5} />
          <Tabs />
          <div className="grid gap-5 lg:grid-cols-2">
            <div className={cn(block, "h-72")} />
            <div className={cn(block, "h-72")} />
            <div className={cn(block, "h-48 lg:col-span-2")} />
          </div>
        </>
      );
    case "calendar":
      return (
        <>
          <Tabs />
          <div className={cn(block, "h-[34rem]")} />
        </>
      );
    case "board":
      return (
        <>
          <Tabs />
          <div className="grid gap-4 md:grid-cols-3 xl:grid-cols-4">
            {Array.from({ length: 4 }, (_, i) => (
              <div key={i} className="grid content-start gap-3">
                <Bar className="h-5 w-24" />
                <div className={cn(block, "h-28")} />
                <div className={cn(block, "h-28")} />
              </div>
            ))}
          </div>
        </>
      );
    default:
      return <Rows />;
  }
}

/** A whole screen's shape: its header, then its body. */
export function PageSkeleton({ body = "list", action = true, compactHeader = false }: { body?: SkeletonBody; action?: boolean; compactHeader?: boolean }) {
  return (
    <div role="status" aria-label="Loading" className="animate-pulse motion-reduce:animate-none">
      <HeaderSkeleton action={action} compact={compactHeader} />
      <Body body={body} />
      <span className="sr-only">Loading</span>
    </div>
  );
}
