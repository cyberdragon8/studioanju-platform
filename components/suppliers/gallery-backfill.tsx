"use client";

import { Images } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { getAllPictures } from "@/app/(app)/suppliers/actions";
import { smallAction } from "@/components/projects/workspace/ui";
import type { GalleryOverview } from "@/lib/catalogue/gallery-backfill";
import { allPicturesText } from "@/lib/catalogue/gallery-backfill-driver";

/**
 * On a supplier's page, under Product Import: how many products have their full set of pictures, and Get All
 * Pictures to read them for products imported before galleries were kept. Shown once the gallery migration has run.
 */
export function GalleryBackfill({ supplierId, overview, canRun }: { supplierId: string; overview: GalleryOverview; canRun: boolean }) {
  const [starting, setStarting] = useState(false);
  if (!overview.products) return null;
  return (
    <section aria-label="All pictures" data-guide="suppliers.all-pictures" className="mt-4 rounded-xl bg-background/70 px-4 py-3.5 ring-1 ring-foreground/[0.06]">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <p className="text-sm font-medium">All Pictures</p>
          <p className="mt-0.5 text-[13px] text-muted-foreground">{allPicturesText(overview)}</p>
        </div>
        {canRun ? (
          <button
            type="button"
            className={smallAction}
            disabled={starting}
            onClick={async () => {
              setStarting(true);
              const result = await getAllPictures(supplierId).catch(() => null);
              setStarting(false);
              if (!result?.ok) toast.error(result && "formError" in result ? result.formError : "That could not be started. Try again in a minute.");
              else toast.success(result.alreadyRunning ? "Already getting pictures" : "Getting all pictures. They come in over the next hour.");
            }}
          >
            <Images aria-hidden />
            {starting ? "Starting" : "Get All Pictures"}
          </button>
        ) : null}
      </div>
      <p className="mt-2 text-[13px] text-muted-foreground">Reads every picture the supplier shows for each product, politely and a little at a time. New imports bring in all pictures by themselves.</p>
    </section>
  );
}
