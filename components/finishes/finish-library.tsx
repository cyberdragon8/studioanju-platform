"use client";

import { Plus, Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useMemo, useState } from "react";
import { toast } from "sonner";
import { deleteFinish } from "@/app/(app)/finishes/actions";
import { Button } from "@/components/ui/button";
import { ConfirmInline } from "@/components/ui/confirm-inline";
import { ImageCardActions, imageCardHost } from "@/components/ui/image-card-actions";
import { Autocomplete } from "@/components/ui/autocomplete";
import { EmptyState, Pill } from "@/components/ui/panel";
import type { FinishCard } from "@/lib/finishes/queries";
import { emptyFinish, finishKindOptions, type FinishInput } from "@/lib/finishes/validation";
import { rankSuggestions, type Suggestion } from "@/lib/search/suggest";
import { FinishForm } from "./finish-form";
import { SampleRequestForm } from "./sample-request-form";
import { Sheet } from "./sheet";
import { Swatch } from "./swatch";

const control = "h-11 w-full rounded-md border border-input bg-card px-3.5 text-sm";

type Open = { mode: "add" } | { mode: "view" | "edit" | "sample"; id: string } | null;

const toInput = (f: FinishCard): FinishInput => ({
  kind: f.kind,
  name: f.name,
  brand: f.brand ?? "",
  code: f.code ?? "",
  colourHex: f.colourHex?.toUpperCase() ?? "",
  imagePathname: f.imagePathname ?? "",
  imageUrl: f.imageUrl ?? "",
  supplierId: f.supplierId ?? "",
  finish: f.finish ?? "",
  priceNote: f.priceNote ?? "",
  tags: f.tags.join(", "),
  notes: f.notes ?? "",
});

const plural = (n: number) => (n === 1 ? "1 finish" : `${n} finishes`);

export const finishTitle = (f: Pick<FinishCard, "name" | "brand">) => [f.brand, f.name].filter(Boolean).join(" ");

export function matchesFinish(f: FinishCard, filters: { q: string; kind: string; brand: string }) {
  if (filters.kind && f.kind !== filters.kind) return false;
  if (filters.brand && (f.brand ?? "") !== filters.brand) return false;
  const q = filters.q.trim().toLowerCase();
  if (!q) return true;
  return [f.name, f.brand, f.code, f.finish, f.supplierName, f.kindLabel, ...f.tags].some((v) => v?.toLowerCase().includes(q));
}

/** The studio's finish library: a grid of swatches with filters, a detail sheet, and add and edit forms. */
export function FinishLibrary({ finishes, suppliers, projects }: { finishes: FinishCard[]; suppliers: { id: string; name: string }[]; projects: { id: string; name: string }[] }) {
  const router = useRouter();
  const ids = { q: useId(), kind: useId(), brand: useId() };
  const [filters, setFilters] = useState({ q: "", kind: "", brand: "" });
  const [open, setOpen] = useState<Open>(null);
  const brands = useMemo(() => [...new Set(finishes.map((f) => f.brand).filter((b): b is string => Boolean(b)))].sort((a, b) => a.localeCompare(b)), [finishes]);
  const shown = finishes.filter((f) => matchesFinish(f, filters));
  // Suggestions while typing: finish names, then brands and kinds, which choose that filter.
  const suggest = (q: string): Suggestion[] => [
    ...rankSuggestions(finishes, q, (f) => [finishTitle(f), f.name, f.code ?? ""], 6).map((f) => ({ id: `finish:${f.id}`, label: finishTitle(f), group: "Finishes", detail: [f.kindLabel, f.code].filter(Boolean).join(", ") })),
    ...rankSuggestions(brands, q, (b) => b, 3).map((b) => ({ id: `brand:${b}`, label: b, group: "Brands", meta: plural(finishes.filter((f) => f.brand === b).length) })),
    ...rankSuggestions(finishKindOptions, q, (k) => k.label, 3).map((k) => ({ id: `kind:${k.value}`, label: k.label, group: "Kinds", meta: plural(finishes.filter((f) => f.kind === k.value).length) })),
  ];
  const pickSuggestion = (s: Suggestion) => {
    const [kind, ...rest] = s.id.split(":");
    const value = rest.join(":");
    if (kind === "brand") setFilters((f) => ({ ...f, q: "", brand: value }));
    else if (kind === "kind") setFilters((f) => ({ ...f, q: "", kind: value }));
    else setFilters((f) => ({ ...f, q: s.label }));
  };
  const current = open && open.mode !== "add" ? finishes.find((f) => f.id === open.id) ?? null : null;
  const close = () => setOpen(null);

  return (
    <>
      <div className="rise mb-6 grid gap-x-4 gap-y-3 rounded-2xl bg-card p-4 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end sm:p-5">
        <div className="grid gap-1.5">
          <label htmlFor={ids.q} className="text-sm font-medium">
            Search Finishes
          </label>
          <div className="relative">
            <Search aria-hidden className="pointer-events-none absolute top-[22px] left-3.5 z-10 size-4 -translate-y-1/2 text-muted-foreground" />
            <Autocomplete
              id={ids.q}
              type="search"
              value={filters.q}
              onValueChange={(q) => setFilters((f) => ({ ...f, q }))}
              onPick={pickSuggestion}
              suggestions={suggest}
              listLabel="Finish suggestions"
              placeholder="Name, code, colour or tag"
              className="pl-10"
            />
          </div>
        </div>
        <div className="grid gap-1.5">
          <label htmlFor={ids.kind} className="text-sm font-medium">
            Kind
          </label>
          <select id={ids.kind} className={control} value={filters.kind} onChange={(e) => setFilters({ ...filters, kind: e.target.value })}>
            <option value="">All Kinds</option>
            {finishKindOptions.map((k) => (
              <option key={k.value} value={k.value}>
                {k.label}
              </option>
            ))}
          </select>
        </div>
        <div className="grid gap-1.5">
          <label htmlFor={ids.brand} className="text-sm font-medium">
            Brand
          </label>
          <select id={ids.brand} className={control} value={filters.brand} onChange={(e) => setFilters({ ...filters, brand: e.target.value })}>
            <option value="">All Brands</option>
            {brands.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
        </div>
        <Button type="button" size="lg" className="h-11" onClick={() => setOpen({ mode: "add" })}>
          <Plus aria-hidden />
          Add Finish
        </Button>
      </div>

      {finishes.length === 0 ? (
        <EmptyState title="No finishes yet" action={<Button onClick={() => setOpen({ mode: "add" })}>Add Your First Finish</Button>}>
          Keep the paints, tiles, floors, fabrics and stones you use here, then add them to project rooms and request samples.
        </EmptyState>
      ) : (
        <>
          <p role="status" className="mb-4 text-sm text-muted-foreground">
            {shown.length === finishes.length ? `${finishes.length} ${finishes.length === 1 ? "finish" : "finishes"}` : `${shown.length} of ${finishes.length} finishes match`}
          </p>
          {shown.length === 0 ? (
            <EmptyState title="Nothing matches">Try another word, or clear the kind and brand.</EmptyState>
          ) : (
            <ul aria-label="Finishes" className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
              {shown.map((f) => (
                <li key={f.id} className={imageCardHost}>
                  <button
                    type="button"
                    aria-label={`Open ${finishTitle(f)}`}
                    onClick={() => setOpen({ mode: "view", id: f.id })}
                    className="card-link group block w-full overflow-hidden rounded-2xl bg-card text-left shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                  >
                    <Swatch colourHex={f.colourHex} imageSrc={f.imageSrc} label={f.kindLabel} />
                    <span className="block p-3.5">
                      <span className="block truncate font-medium">{f.name}</span>
                      <span className="mt-0.5 block truncate text-sm text-muted-foreground">{[f.brand, f.code].filter(Boolean).join(", ") || f.kindLabel}</span>
                      <span className="mt-2 block">
                        <Pill>{f.kindLabel}</Pill>
                      </span>
                    </span>
                  </button>
                  <ImageCardActions
                    context="finish"
                    name={finishTitle(f)}
                    actions={[
                      f.imageSrc ? { kind: "view", image: { src: f.imageSrc, alt: finishTitle(f) } } : { kind: "view", onSelect: () => setOpen({ mode: "view", id: f.id }) },
                      { kind: "edit", onSelect: () => setOpen({ mode: "edit", id: f.id }) },
                      {
                        kind: "delete",
                        confirm: {
                          message: "Delete this finish? It is removed from the library and from any project rooms using it.",
                          onConfirm: async () => {
                            const result = await deleteFinish(f.id).catch(() => null);
                            if (!result?.ok) return void toast.error(result?.formError ?? "That did not delete. Try again.");
                            toast.success("Finish deleted");
                            router.refresh();
                          },
                        },
                      },
                    ]}
                  />
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      <Sheet open={open?.mode === "add"} onClose={close} eyebrow="Finishes" title="Add a Finish">
        <FinishForm
          finishId={null}
          initial={{ ...emptyFinish, kind: (filters.kind || "paint") as FinishInput["kind"] }}
          initialImageSrc={null}
          suppliers={suppliers}
          onCancel={close}
          onSaved={(id) => {
            setOpen({ mode: "view", id });
            router.refresh();
          }}
        />
      </Sheet>

      <Sheet open={Boolean(current) && open?.mode !== "add"} onClose={close} eyebrow={current ? current.kindLabel : undefined} title={current ? (open?.mode === "edit" ? `Edit ${current.name}` : open?.mode === "sample" ? `Sample of ${current.name}` : finishTitle(current)) : ""}>
        {current && open?.mode === "view" ? (
          <div className="grid gap-6">
            <div className="overflow-hidden rounded-2xl shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
              <Swatch colourHex={current.colourHex} imageSrc={current.imageSrc} label={current.kindLabel} className="aspect-[4/3]" />
            </div>
            {current.imageSrc && current.colourHex ? (
              <div className="flex items-center gap-3 text-sm">
                <span aria-hidden className="size-8 rounded-lg ring-1 ring-inset ring-foreground/10" style={{ backgroundColor: current.colourHex }} />
                Colour {current.colourHex.toUpperCase()}
              </div>
            ) : null}
            <dl className="grid grid-cols-2 gap-x-6 gap-y-4 text-sm">
              {[
                ["Kind", current.kindLabel],
                ["Brand", current.brand],
                ["Code", current.code],
                ["Surface", current.finish],
                ["Colour", current.colourHex?.toUpperCase()],
                ["Supplier", current.supplierName],
                ["Price Guide", current.priceNote],
              ]
                .filter(([, v]) => v)
                .map(([label, value]) => (
                  <div key={label}>
                    <dt className="text-muted-foreground">{label}</dt>
                    <dd className="mt-0.5 font-medium">{value}</dd>
                  </div>
                ))}
            </dl>
            {current.tags.length ? (
              <ul aria-label="Tags" className="flex flex-wrap gap-2">
                {current.tags.map((t) => (
                  <li key={t}>
                    <Pill>{t}</Pill>
                  </li>
                ))}
              </ul>
            ) : null}
            {current.notes ? <p className="whitespace-pre-line leading-relaxed">{current.notes}</p> : null}
            <div className="flex flex-wrap gap-3 border-t border-border/70 pt-5">
              <Button type="button" onClick={() => setOpen({ mode: "edit", id: current.id })}>
                Edit Finish
              </Button>
              <Button type="button" variant="outline" onClick={() => setOpen({ mode: "sample", id: current.id })}>
                Request a Sample
              </Button>
            </div>
            <div>
              <ConfirmInline
                label="Delete Finish"
                confirmLabel="Confirm Delete"
                message="It is removed from the library and from any project rooms using it."
                triggerClassName="text-destructive"
                onConfirm={async () => {
                  const result = await deleteFinish(current.id).catch(() => null);
                  if (!result?.ok) return void toast.error(result?.formError ?? "That did not delete. Try again.");
                  toast.success("Finish deleted");
                  close();
                  router.refresh();
                }}
              />
            </div>
          </div>
        ) : null}
        {current && open?.mode === "edit" ? (
          <FinishForm
            finishId={current.id}
            initial={toInput(current)}
            initialImageSrc={current.imagePathname ? current.imageSrc : null}
            suppliers={suppliers}
            onCancel={() => setOpen({ mode: "view", id: current.id })}
            onSaved={() => {
              setOpen({ mode: "view", id: current.id });
              router.refresh();
            }}
          />
        ) : null}
        {current && open?.mode === "sample" ? (
          <SampleRequestForm
            source={{ finishId: current.id }}
            description={current.kind === "paint" ? "A4 drawdown" : current.kind === "fabric" ? "Fabric cutting" : "Sample"}
            projects={projects}
            onCancel={() => setOpen({ mode: "view", id: current.id })}
            onDone={() => {
              setOpen({ mode: "view", id: current.id });
              router.refresh();
            }}
          />
        ) : null}
      </Sheet>
    </>
  );
}
