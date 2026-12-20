"use client";

import { Search } from "lucide-react";
import { useId, useRef, useState } from "react";
import { searchRenderProducts } from "@/app/(app)/projects/render-actions";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { hint, NoPicture } from "./ui";

export type FoundProduct = { variantId: string; productId: string; name: string; supplierName: string; price: string | null; hasPicture: boolean; thumb: string | null };

/** A quick catalogue search. Results with a stored picture come first, since only those can be sent with a render. */
export function ProductSearch({ projectId, onPick, picked = [], autoFocus, label = "Search the Catalogue" }: { projectId: string; onPick: (p: FoundProduct) => void; picked?: string[]; autoFocus?: boolean; label?: string }) {
  const inputId = useId();
  const [q, setQ] = useState("");
  const [state, setState] = useState<{ status: "idle" | "loading" | "done" | "error"; results: FoundProduct[]; message: string | null }>({ status: "idle", results: [], message: null });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef("");

  async function run(text: string) {
    latest.current = text;
    if (text.trim().length < 2) return setState({ status: "idle", results: [], message: null });
    setState((s) => ({ ...s, status: "loading" }));
    const result = await searchRenderProducts(projectId, { q: text }).catch(() => null);
    if (latest.current !== text) return;
    if (!result) return setState({ status: "error", results: [], message: "The search did not work. Check your connection and try again." });
    if (!result.ok) return setState({ status: "error", results: [], message: result.formError });
    setState({ status: "done", results: result.results, message: result.results.length ? null : "Nothing in the catalogue matches. Try other words." });
  }

  return (
    <div className="grid gap-2">
      <label htmlFor={inputId} className="text-[13px] font-semibold">
        {label}
      </label>
      <div className="relative">
        <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          id={inputId}
          autoFocus={autoFocus}
          value={q}
          placeholder="For example, oak side table"
          className="h-10 bg-card pl-9"
          onChange={(e) => {
            const text = e.target.value;
            setQ(text);
            if (timer.current) clearTimeout(timer.current);
            timer.current = setTimeout(() => void run(text), 250);
          }}
        />
      </div>
      <div aria-live="polite" className="min-h-5">
        {state.status === "loading" ? <p className={hint}>Searching</p> : state.message ? <p className={cn(hint, state.status === "error" && "text-destructive")}>{state.message}</p> : null}
      </div>
      {state.results.length ? (
        <ul className="grid max-h-80 grid-cols-2 gap-2 overflow-y-auto pr-1 sm:grid-cols-3">
          {state.results.map((p) => {
            const already = picked.includes(p.variantId);
            return (
              <li key={p.variantId}>
                <button
                  type="button"
                  disabled={already}
                  onClick={() => onPick(p)}
                  className="group grid w-full gap-1 rounded-lg p-1.5 text-left ring-1 ring-border transition-colors hover:bg-muted/60 hover:ring-foreground/30 disabled:cursor-default disabled:opacity-60"
                >
                  {p.thumb ? (
                    // eslint-disable-next-line @next/next/no-img-element -- stored product pictures through signed links
                    <img src={p.thumb} alt="" loading="lazy" referrerPolicy="no-referrer" className="aspect-square w-full rounded-md bg-white object-contain p-1" />
                  ) : (
                    <NoPicture label="No picture" className="aspect-square w-full rounded-md" />
                  )}
                  <span className="line-clamp-2 text-[13px] leading-snug font-medium">{p.name}</span>
                  <span className="truncate text-[12px] text-muted-foreground">{[p.supplierName, p.price].filter(Boolean).join(", ")}</span>
                  <span className="text-[12px] text-muted-foreground">{already ? "Already in" : p.hasPicture ? "Picture is sent" : "Described in words"}</span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
