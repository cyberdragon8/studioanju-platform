"use client";

import { Fragment, type ReactNode } from "react";
import { SupplierLogo } from "@/components/suppliers/supplier-logo";
import { highlightParts, type Suggestion } from "@/lib/search/suggest";

/** The words typed, in bold where they appear in the name. */
function Highlighted({ text, query }: { text: string; query: string }) {
  return (
    <>
      {highlightParts(text, query).map((part, k) =>
        part.match ? (
          <mark key={k} className="bg-transparent font-semibold text-foreground">
            {part.text}
          </mark>
        ) : (
          <span key={k}>{part.text}</span>
        ),
      )}
    </>
  );
}

/**
 * A catalogue product's row in the search suggestions: a picture, the name with the match in bold and the client
 * price on the right (with cost and margin for people who see costs), then supplier, type, size, colour and
 * availability on one line, then for a room whether it fits, and the same product at a second supplier. See All sits
 * at the foot. Other suggestions keep the usual row (undefined).
 */
export function renderCatalogueSuggestion(s: Suggestion, { query }: { query: string; active: boolean }, onAlsoAt: (productId: string) => void): ReactNode {
  if (s.footer) {
    return (
      <span className="flex min-w-0 flex-1 items-center justify-between gap-3">
        <span className="font-medium">{s.label}</span>
        <kbd className="rounded border border-border px-1.5 font-sans text-[11px] text-muted-foreground max-sm:hidden">Enter</kbd>
      </span>
    );
  }
  const p = s.product;
  if (!p) return undefined;
  const line2: ReactNode[] = [
    <span key="supplier" className="inline-flex items-center gap-1.5 font-medium text-foreground/80">
      <SupplierLogo name={p.supplierName} mark={p.supplierLogo} size={16} />
      {p.supplierName}
    </span>,
    ...p.facts.map((f) => <span key={f}>{f}</span>),
    ...(p.availability ? [<span key="availability" className={p.availability.text === "In stock" ? "text-sage" : p.availability.good ? undefined : "text-clay"}>{p.availability.text}</span>] : []),
  ];
  return (
    <span className="grid min-w-0 flex-1 grid-cols-[3.5rem_minmax(0,1fr)_auto] items-center gap-x-3 py-0.5">
      {s.image ? (
        // eslint-disable-next-line @next/next/no-img-element -- our stored copy of the product picture
        <img src={s.image} alt="" referrerPolicy="no-referrer" loading="lazy" className="size-14 rounded-[3px] bg-white object-cover ring-1 ring-foreground/[0.06]" />
      ) : (
        <span aria-hidden className="size-14 rounded-[3px] bg-muted" />
      )}
      <span className="grid min-w-0 gap-1">
        <span className="truncate text-sm leading-5">
          <Highlighted text={s.label} query={query} />
        </span>
        <span className="flex min-w-0 items-center gap-1.5 overflow-hidden whitespace-nowrap text-xs leading-4 text-muted-foreground">
          {line2.map((part, i) => (
            <Fragment key={i}>
              {i ? <span aria-hidden className="text-muted-foreground/60">·</span> : null}
              <span className={i === line2.length - 1 ? "truncate" : "shrink-0"}>{part}</span>
            </Fragment>
          ))}
        </span>
        {p.fit.length || p.alsoAt ? (
          <span className="flex flex-wrap items-center gap-x-3 text-xs leading-4">
            {p.fit.length ? (
              <span className="font-medium">
                {p.fit.map((f, i) => (
                  <Fragment key={f.text}>
                    {i ? <span className="text-muted-foreground">, </span> : null}
                    <span className={f.good ? "text-sage" : "text-clay"}>{f.text}</span>
                  </Fragment>
                ))}
              </span>
            ) : null}
            {p.alsoAt ? (
              <button
                type="button"
                tabIndex={-1}
                onPointerDown={(e) => e.preventDefault()}
                onClick={(e) => {
                  e.stopPropagation();
                  onAlsoAt(p.alsoAt!.id);
                }}
                className="text-muted-foreground underline underline-offset-2 hover:text-foreground"
              >
                Also at {p.alsoAt.supplierName}
                {p.alsoAt.price ? ` ${p.alsoAt.price}` : ""}
              </button>
            ) : null}
          </span>
        ) : null}
      </span>
      <span className="grid min-w-[7.5rem] justify-items-end gap-1 self-start pt-px text-right">
        <span className="text-sm font-medium leading-5">{p.price ?? <span className="font-normal text-muted-foreground">Price on Application</span>}</span>
        {p.cost ? <span className="text-xs leading-4 text-muted-foreground max-sm:hidden">{p.cost}</span> : null}
      </span>
    </span>
  );
}
