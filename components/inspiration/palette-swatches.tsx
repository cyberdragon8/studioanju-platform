"use client";

import { toast } from "sonner";
import { titleCase } from "@/lib/inspiration/display";

const isHex = (value: string) => /^#[0-9a-fA-F]{6}$/.test(value);

/**
 * A palette as separate rounded swatches in a wrapping grid, each with its full name and hex code under it. Clicking
 * a swatch copies its hex code. Used on an inspiration picture's page, where the panel is narrow.
 */
export function PaletteSwatches({ palette }: { palette: { hex: string; name: string }[] }) {
  const colours = palette.filter((c) => isHex(c.hex));
  if (!colours.length) return null;
  const copy = async (hex: string) => {
    try {
      await navigator.clipboard.writeText(hex.toUpperCase());
      toast.success(`Copied ${hex.toUpperCase()}`);
    } catch {
      toast.error("The colour code could not be copied.");
    }
  };
  return (
    <ul aria-label="Palette" className="grid grid-cols-[repeat(auto-fill,minmax(4.5rem,1fr))] gap-x-3 gap-y-3">
      {colours.map((c, i) => {
        const name = c.name ? titleCase(c.name) : "Unnamed";
        return (
          <li key={`${c.hex}-${i}`} className="min-w-0">
            <button type="button" onClick={() => void copy(c.hex)} title={`Copy ${c.hex.toUpperCase()}`} aria-label={`${name}, ${c.hex.toUpperCase()}. Copy the colour code`} className="group grid w-full cursor-pointer justify-items-start gap-1.5 text-left focus-visible:outline-none">
              <span aria-hidden className="block size-10 rounded-lg ring-1 ring-inset ring-foreground/15 transition-transform group-hover:scale-105 group-focus-visible:ring-2 group-focus-visible:ring-ring/60 motion-reduce:transition-none" style={{ backgroundColor: c.hex }} />
              <span className="block w-full text-[12px] leading-snug break-words text-foreground">{name}</span>
              <span className="-mt-1 block text-[11.5px] uppercase text-muted-foreground">{c.hex}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
