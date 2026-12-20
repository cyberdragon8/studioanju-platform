import { supplierInitials, type SupplierMark } from "@/lib/suppliers/logo-parse";
import { cn } from "@/lib/utils";

const sizes = {
  16: "size-4 rounded-[4px] text-[8px]",
  20: "size-5 rounded-[5px] text-[9px]",
  24: "size-6 rounded-md text-[10px]",
  56: "size-14 rounded-2xl text-xl",
} as const;

/**
 * A supplier's logo as a small rounded tile, before its name. The tile is always the same size, so nothing moves
 * when the picture arrives. The logo sits on white, or on the colour chosen for it, so dark logos still read in
 * dark mode. With no logo the tile shows the supplier's initials. With no mark at all (logos not set up yet)
 * nothing is shown.
 */
export function SupplierLogo({ name, mark, size = 24, className }: { name: string; mark: SupplierMark | null | undefined; size?: keyof typeof sizes; className?: string }) {
  if (mark === undefined || mark === null) return null;
  const tile = cn("inline-flex shrink-0 items-center justify-center overflow-hidden align-middle ring-1 ring-inset", sizes[size], className);
  if (!mark.src) {
    return (
      <span aria-hidden className={cn(tile, "bg-muted font-sans font-semibold leading-none tracking-normal text-muted-foreground ring-foreground/[0.08]")}>
        {supplierInitials(name)}
      </span>
    );
  }
  return (
    <span aria-hidden className={cn(tile, "ring-foreground/[0.1]")} style={{ backgroundColor: mark.background ?? "#ffffff" }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a small stored logo served by our own route */}
      <img src={mark.src} alt="" width={size} height={size} loading="lazy" decoding="async" className="size-full object-contain p-[8%]" />
    </span>
  );
}
