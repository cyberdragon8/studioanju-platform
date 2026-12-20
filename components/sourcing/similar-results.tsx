"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { addOption } from "@/app/(app)/projects/selection-actions";
import { genericFailure } from "@/components/form/field";
import { Button } from "@/components/ui/button";
import { Pill } from "@/components/ui/panel";
import type { SimilarView } from "@/lib/sourcing/similar-view";
import { TrendChip } from "@/components/trends/trend-chip";

/** Where a result is added when Find Similar was opened from an item on a project. */
export type SimilarTarget = { projectId: string; slotId: string; slotName: string };

/**
 * Find Similar results: each product with its picture, price and a short line on why it matches.
 * Opened from a project, each has Add as an Option, which adds it to the item in one press.
 */
export function SimilarResults({ results, target, label = "Similar products", narrow, onAdded }: { results: SimilarView[]; target?: SimilarTarget | null; label?: string; /** Two columns only, for a side sheet. */ narrow?: boolean; onAdded?: (result: SimilarView) => void }) {
  const router = useRouter();
  const [added, setAdded] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);

  async function add(result: SimilarView) {
    if (!target || !result.variantId) return;
    setBusy(result.id);
    const done = await addOption(target.projectId, target.slotId, result.variantId).catch(() => null);
    setBusy(null);
    if (!done?.ok) return void toast.error(done?.formError ?? genericFailure);
    setAdded((s) => new Set(s).add(result.id));
    toast.success(`Added as an option for ${target.slotName}`, { action: { label: "Open Selections", onClick: () => router.push(`/projects/${target.projectId}/schedule`) } });
    onAdded?.(result);
    router.refresh();
  }

  return (
    <ul aria-label={label} className={narrow ? "grid grid-cols-2 gap-x-4 gap-y-8" : "grid grid-cols-2 gap-x-4 gap-y-8 sm:gap-x-6 md:grid-cols-3 lg:grid-cols-4"}>
      {results.map((p) => (
        <li key={p.id} className="flex flex-col">
          <Link href={`/catalogue/${p.id}`} className="group flex flex-1 flex-col rounded-2xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
            <span className="block overflow-hidden rounded-2xl bg-white shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
              {p.image ? (
                // eslint-disable-next-line @next/next/no-img-element -- our stored copy of the product picture
                <img src={p.image} alt="" referrerPolicy="no-referrer" loading="lazy" className="aspect-square w-full object-contain p-4" />
              ) : (
                <span className="flex aspect-square w-full items-center justify-center bg-muted text-sm text-muted-foreground">No image</span>
              )}
            </span>
            <span className="mt-3 line-clamp-2 text-[15px] font-medium leading-[1.3] group-hover:underline group-hover:underline-offset-4">{p.name}</span>
            <span className="mt-1 block truncate text-[13px] text-muted-foreground">{p.detail}</span>
            {p.size ? <span className="mt-0.5 block truncate text-[13px] text-muted-foreground">{p.size}</span> : null}
            <span className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1">
              {p.price ? <span className="font-heading text-[1.3rem] leading-none">{p.price}</span> : <span className="text-sm text-muted-foreground">Price on Application</span>}
              {p.inStock ? null : <Pill tone="warn">Out of Stock</Pill>}
            </span>
          </Link>
          <p className="mt-2 text-[13px] leading-snug text-muted-foreground">{p.why}</p>
          {p.trend ? (
            <span className="mt-1.5 block">
              <TrendChip trend={p.trend} />
            </span>
          ) : null}
          {target ? (
            <Button type="button" variant="outline" size="sm" className="mt-3 self-start pointer-coarse:h-11" disabled={!p.variantId || busy === p.id || added.has(p.id)} aria-label={`Add ${p.name} as an option`} onClick={() => add(p)}>
              {added.has(p.id) ? "Added" : busy === p.id ? "Adding" : "Add as an Option"}
            </Button>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
