"use client";

import { useMemo, useState, type ReactNode } from "react";
import { HelpTip } from "@/components/help-tip";
import { choiceOf, optionAxes, pickVariant, priceSpread, priceView, type DetailVariant } from "@/lib/catalogue/product-detail";
import { cn } from "@/lib/utils";

const label = "text-[13px] text-muted-foreground";

/**
 * The key facts beside the gallery: the price the client pays for the chosen option, what it costs the studio and the
 * margin (for people who can see costs), the option choices, the code, the size, stock and lead time. Choosing a
 * size, finish or colour updates the price, code and stock. The heading and the action buttons come from the page.
 */
export function ProductFacts({
  heading,
  variants,
  canSeeCosts,
  dimensions,
  scale,
  leadTime,
  discontinued,
  actions,
}: {
  heading: ReactNode;
  variants: DetailVariant[];
  canSeeCosts: boolean;
  dimensions: string | null;
  scale: string | null;
  leadTime: string | null;
  discontinued: boolean;
  actions: ReactNode;
}) {
  const axes = useMemo(() => optionAxes(variants), [variants]);
  const first = useMemo(() => variants.find((v) => v.available) ?? variants[0] ?? null, [variants]);
  const [chosenId, setChosenId] = useState(first?.id ?? null);
  const chosen = variants.find((v) => v.id === chosenId) ?? first;
  const choice = chosen ? choiceOf(chosen, axes) : {};
  const price = chosen ? priceView(chosen) : null;

  const choose = (axis: string, value: string) => {
    const next = pickVariant(variants, axes, { ...choice, [axis]: value }, axis);
    if (next) setChosenId(next.id);
  };

  const stock = discontinued ? "No longer listed by the supplier" : !chosen ? null : chosen.available ? "In Stock" : "Out of Stock";

  return (
    <section aria-label="Key facts" data-guide="catalogue.product-facts" className="rise grid gap-6 rounded-2xl bg-card p-6 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] sm:p-7">
      {heading}

      <div className="grid gap-1">
        <p className={label}>Client Price</p>
        <p className={cn("font-heading leading-none", price?.poa ? "text-2xl" : "text-[2.25rem]")}>{price ? price.client : "No price yet"}</p>
        {variants.length > 1 ? <p className="text-[13px] text-muted-foreground">Across all options: {priceSpread(variants)}. Prices include GST.</p> : <p className="text-[13px] text-muted-foreground">Prices include GST.</p>}
      </div>

      {canSeeCosts && price ? (
        <dl className="grid grid-cols-2 gap-4 rounded-xl bg-background/60 p-4 ring-1 ring-foreground/[0.06]">
          <div>
            <dt className={cn(label, "flex items-center gap-1.5")}>
              Costs You <HelpTip tip="product.cost" />
            </dt>
            <dd className="mt-1 text-lg font-medium">{price.cost ?? "Not set"}</dd>
          </div>
          <div>
            <dt className={label}>Margin at Retail</dt>
            <dd className="mt-1 text-lg font-medium text-brand">{price.margin ?? "Not set"}</dd>
          </div>
        </dl>
      ) : null}

      {axes.length ? (
        <div className="grid gap-4" data-guide="catalogue.product-options">
          {axes.map((axis) => (
            <fieldset key={axis.label}>
              <legend className={label}>{axis.label}</legend>
              <div className="mt-2 flex flex-wrap gap-2">
                {axis.values.map((value) => {
                  const on = choice[axis.label] === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={on}
                      onClick={() => choose(axis.label, value)}
                      className={cn("min-h-10 rounded-full px-4 text-sm ring-1 transition-colors pointer-coarse:min-h-11", on ? "bg-foreground text-background ring-foreground" : "bg-background ring-foreground/[0.12] hover:bg-muted")}
                    >
                      {value}
                    </button>
                  );
                })}
              </div>
            </fieldset>
          ))}
        </div>
      ) : null}

      <dl className="grid grid-cols-2 gap-x-6 gap-y-4 text-sm">
        {chosen?.sku ? (
          <div>
            <dt className={label}>Product Code</dt>
            <dd className="mt-1 break-all">{chosen.sku}</dd>
          </div>
        ) : null}
        {stock ? (
          <div>
            <dt className={label}>Stock</dt>
            <dd className={cn("mt-1 font-medium", discontinued || !chosen?.available ? "text-destructive" : "")}>{stock}</dd>
          </div>
        ) : null}
        {leadTime ? (
          <div>
            <dt className={label}>Lead Time</dt>
            <dd className="mt-1">{leadTime}</dd>
          </div>
        ) : null}
        {dimensions ? (
          <div className="col-span-2">
            <dt className={label}>Size</dt>
            <dd className="mt-1">{dimensions}</dd>
            {scale ? <dd className="mt-0.5 text-[13px] text-muted-foreground">{scale}</dd> : null}
          </div>
        ) : null}
      </dl>

      <div className="flex flex-wrap gap-2 border-t border-border/70 pt-5">{actions}</div>
    </section>
  );
}
