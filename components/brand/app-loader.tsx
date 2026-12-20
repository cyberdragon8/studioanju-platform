import { cn } from "@/lib/utils";
import { Logo } from "./logo";

/**
 * The loading screen: the Studio Anju wordmark breathing gently over a thin bar that sweeps across. Used while the
 * signed-in app first loads and while a screen loads its data. Still for people who ask for less motion.
 */
export function AppLoader({ full = false, className }: { full?: boolean; className?: string }) {
  return (
    <div role="status" aria-label="Loading" className={cn("flex flex-col items-center justify-center gap-5", full ? "min-h-dvh" : "min-h-[calc(100dvh-14rem)]", className)}>
      <Logo className={cn("loader-breathe w-auto", full ? "h-10" : "h-8")} />
      <span aria-hidden className="loader-track relative block h-[2px] w-40 overflow-hidden rounded-full bg-foreground/[0.08]">
        <span className="loader-sweep absolute inset-y-0 left-0 w-1/3 rounded-full bg-brand" />
      </span>
      <span className="sr-only">Loading</span>
    </div>
  );
}
