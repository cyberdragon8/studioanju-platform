"use client";

import { CornerDownLeft } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, type ComponentProps, type KeyboardEvent, type ReactNode } from "react";
import { Input } from "@/components/ui/input";
import { highlightParts, type Suggestion } from "@/lib/search/suggest";
import { cn } from "@/lib/utils";

export type { Suggestion };

type Props = Omit<ComponentProps<"input">, "value" | "onChange" | "onSelect" | "children"> & {
  value: string;
  onValueChange: (value: string) => void;
  /** A suggestion was chosen by Enter, Tab, a click or a tap. */
  onPick: (suggestion: Suggestion) => void;
  /** Enter with no suggestion highlighted. A surrounding form still submits as usual. */
  onEnter?: (value: string) => void;
  /** Suggestions worked out in the browser, as a list (filtered by the caller) or from what is typed. */
  suggestions?: Suggestion[] | ((query: string) => Suggestion[]);
  /** Suggestions fetched as you type, a moment after the last key. */
  load?: (query: string) => Promise<Suggestion[]>;
  /** How many characters before suggestions show. Defaults to 1 for local and 2 for fetched suggestions. */
  minLength?: number;
  /** Wait after the last key before fetching, in milliseconds. */
  delay?: number;
  /** The listbox's accessible name. */
  listLabel?: string;
  wrapperClassName?: string;
  /** Icons and buttons placed over the input, such as a search icon or a clear button. */
  children?: ReactNode;
  /** Draws a suggestion's row in place of the usual picture, name and detail. Undefined keeps the usual row. */
  renderOption?: (suggestion: Suggestion, state: { query: string; active: boolean }) => ReactNode;
  /** Group headings in small spaced capitals (the default) or small Title Case. */
  groupLabels?: "caps" | "title";
  /** A key pressed while a suggestion is highlighted, such as A to quick add. Return true when it was used. */
  onOptionKey?: (key: string, suggestion: Suggestion) => boolean;
};

/**
 * A text box with suggestions as you type. Arrow keys move through them, Enter or Tab chooses the highlighted one,
 * Escape closes the list, and a click or tap chooses one. With nothing highlighted, Enter searches as typed.
 * Works with suggestions from the page or fetched from the server, in light and dark mode.
 */
export function Autocomplete({ value, onValueChange, onPick, onEnter, suggestions, load, minLength, delay = 180, listLabel = "Suggestions", wrapperClassName, className, children, renderOption, groupLabels = "caps", onOptionKey, onKeyDown, onFocus, onBlur, ...input }: Props) {
  const listId = useId();
  const optionId = (i: number) => `${listId}-o${i}`;
  const [focused, setFocused] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [active, setActive] = useState(-1);
  const [fetched, setFetched] = useState<{ query: string; items: Suggestion[] }>({ query: "", items: [] });
  const request = useRef(0);
  const query = value.trim();
  const min = minLength ?? (load ? 2 : 1);
  const long = query.length >= min;

  // Fetched suggestions, a moment after the last key. A slower, older answer never replaces a newer one.
  useEffect(() => {
    if (!load || !long) return;
    const id = ++request.current;
    const timer = setTimeout(() => {
      load(query)
        .then((items) => id === request.current && setFetched({ query, items }))
        .catch(() => id === request.current && setFetched({ query, items: [] }));
    }, delay);
    return () => clearTimeout(timer);
  }, [load, query, long, delay]);

  const items = useMemo(() => {
    if (!long) return [];
    if (load) return fetched.items;
    return typeof suggestions === "function" ? suggestions(query) : (suggestions ?? []);
  }, [long, load, fetched.items, suggestions, query]);

  const open = focused && !dismissed && items.length > 0;
  const current = open && active < items.length ? active : -1;

  // Suggestions keep their group order as given, with each group's heading once.
  const groups = useMemo(() => {
    const order: string[] = [];
    for (const s of items) if (!order.includes(s.group ?? "")) order.push(s.group ?? "");
    return order.map((group) => ({ group, entries: items.map((s, i) => ({ s, i })).filter(({ s }) => (s.group ?? "") === group) }));
  }, [items]);

  useEffect(() => {
    if (current >= 0) document.getElementById(optionId(current))?.scrollIntoView({ block: "nearest" });
    // optionId is derived from listId, which never changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current]);

  const pick = (s: Suggestion) => {
    setDismissed(true);
    setActive(-1);
    onPick(s);
  };

  const keyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    onKeyDown?.(e);
    if (e.defaultPrevented) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (!items.length) return;
      e.preventDefault();
      if (!open) {
        setDismissed(false);
        setActive(e.key === "ArrowDown" ? 0 : items.length - 1);
        return;
      }
      const step = e.key === "ArrowDown" ? 1 : -1;
      // Moving up from the first suggestion goes back to the text, with nothing highlighted.
      setActive(current + step < -1 ? items.length - 1 : current + step >= items.length ? -1 : current + step);
    } else if (e.key === "Enter") {
      if (current >= 0) {
        e.preventDefault();
        pick(items[current]);
        return;
      }
      setDismissed(true);
      onEnter?.(value);
    } else if (current >= 0 && onOptionKey && e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey && onOptionKey(e.key, items[current])) {
      e.preventDefault();
    } else if (e.key === "Tab") {
      if (current >= 0) pick(items[current]);
      else setDismissed(true);
    } else if (e.key === "Escape") {
      if (open) {
        e.preventDefault();
        e.stopPropagation();
        setDismissed(true);
        setActive(-1);
      }
    }
  };

  return (
    <div className={cn("relative", wrapperClassName)}>
      <Input
        {...input}
        value={value}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={current >= 0 ? optionId(current) : undefined}
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        className={className}
        onChange={(e) => {
          onValueChange(e.target.value);
          setDismissed(false);
          setActive(-1);
        }}
        onKeyDown={keyDown}
        onFocus={(e) => {
          setFocused(true);
          onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocused(false);
          setActive(-1);
          onBlur?.(e);
        }}
      />
      {children}
      <span aria-live="polite" className="sr-only">
        {open ? (items.length === 1 ? "1 suggestion. Use the arrow keys to choose." : `${items.length} suggestions. Use the arrow keys to choose.`) : ""}
      </span>
      <div
        id={listId}
        role="listbox"
        aria-label={listLabel}
        hidden={!open}
        className="absolute inset-x-0 top-full z-50 mt-1.5 max-h-[min(26rem,60vh)] overflow-y-auto overscroll-contain rounded-lg bg-popover p-1.5 text-popover-foreground shadow-[var(--shadow-lift)] ring-1 ring-foreground/10"
      >
        {open
          ? groups.map(({ group, entries }, g) => (
              <div key={group || "all"} role="presentation">
                {group ? (
                  <div id={`${listId}-g${g}`} aria-hidden className={groupLabels === "title" ? "px-3 pb-1 pt-2.5 text-xs text-muted-foreground" : "px-3 pb-1 pt-2.5 text-[0.68rem] font-semibold uppercase tracking-[0.16em] text-muted-foreground"}>
                    {group}
                  </div>
                ) : null}
                <div role="group" aria-labelledby={group ? `${listId}-g${g}` : undefined} className="grid gap-0.5">
                  {entries.map(({ s, i }) => (
                    <div
                      key={s.id}
                      id={optionId(i)}
                      role="option"
                      aria-selected={i === current}
                      // Keeps the focus in the text box, so the list stays open until the click lands.
                      onPointerDown={(e) => e.preventDefault()}
                      onPointerMove={() => i !== current && setActive(i)}
                      onClick={() => pick(s)}
                      className={cn("flex min-h-11 cursor-pointer select-none items-center gap-3 rounded-md px-3 py-1.5 text-sm transition-colors", s.footer && "mt-1 border-t border-border/70", i === current ? "bg-muted" : "hover:bg-muted/60")}
                    >
                      {renderOption?.(s, { query, active: i === current }) ?? (
                        <>
                          {s.image !== undefined ? (
                            s.image ? (
                              // eslint-disable-next-line @next/next/no-img-element -- our stored copy of the product picture
                              <img src={s.image} alt="" referrerPolicy="no-referrer" loading="lazy" className="size-10 shrink-0 rounded-lg bg-white object-contain p-0.5 ring-1 ring-foreground/[0.06]" />
                            ) : (
                              <span aria-hidden className="size-10 shrink-0 rounded-lg bg-muted" />
                            )
                          ) : s.icon ? (
                            <span aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded-md bg-background ring-1 ring-foreground/[0.06]">
                              <s.icon aria-hidden className="size-4 text-muted-foreground" strokeWidth={1.7} />
                            </span>
                          ) : null}
                          <span className="min-w-0 flex-1">
                            <span className="block truncate">
                              {highlightParts(s.label, query).map((part, k) =>
                                part.match ? (
                                  <mark key={k} className="bg-transparent font-semibold text-foreground">
                                    {part.text}
                                  </mark>
                                ) : (
                                  <span key={k}>{part.text}</span>
                                ),
                              )}
                            </span>
                            {s.detail ? <span className="block truncate text-xs text-muted-foreground">{s.detail}</span> : null}
                          </span>
                          {s.meta ? <span className="shrink-0 text-xs text-muted-foreground">{s.meta}</span> : null}
                        </>
                      )}
                      {i === current ? <CornerDownLeft aria-hidden className="size-3.5 shrink-0 text-muted-foreground max-sm:hidden" /> : null}
                    </div>
                  ))}
                </div>
              </div>
            ))
          : null}
      </div>
    </div>
  );
}
