"use client";

import { BookOpen, GraduationCap, History, PlayCircle, Search, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useId, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { HelpIcon } from "@/components/help/help-icon";
import { shortTitleOf, type HelpArticle } from "@/content/help/registry";
import type { HelpTask } from "@/content/help/tasks";
import type { LearnRole } from "@/content/learn/types";
import { findHelp } from "@/lib/help/find";
import { highlightParts } from "@/lib/search/suggest";
import { cn } from "@/lib/utils";

export type TaskTile = HelpTask & { showMeHref: string | null };
export type SearchSuggestion = { label: string; href?: string };

// Recent searches are kept in this browser only, newest first.
const RECENT_KEY = "studio-anju:help-recent";
const RECENT_EVENT = "studio-anju:help-recent";
const RECENT_MAX = 5;

function subscribeRecent(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(RECENT_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(RECENT_EVENT, onChange);
  };
}
function readRecent() {
  try {
    return localStorage.getItem(RECENT_KEY) ?? "[]";
  } catch {
    return "[]";
  }
}
function parseRecent(raw: string): string[] {
  try {
    const list: unknown = JSON.parse(raw);
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === "string").slice(0, RECENT_MAX) : [];
  } catch {
    return [];
  }
}
function writeRecent(list: string[]) {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, RECENT_MAX)));
  } catch {
    // Private browsing can refuse storage. Recent searches then show only until the page is left.
  }
  window.dispatchEvent(new Event(RECENT_EVENT));
}

/** One row a person can move to with the arrow keys. A task has two: its name, then its Show Me button. */
type Option = { id: string; href: string; tour?: boolean };

function Marked({ text, query }: { text: string; query: string }) {
  return (
    <>
      {highlightParts(text, query).map((p, i) =>
        p.match ? (
          <mark key={i} className="bg-transparent font-semibold text-foreground">
            {p.text}
          </mark>
        ) : (
          <Fragment key={i}>{p.text}</Fragment>
        ),
      )}
    </>
  );
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label} className="py-1.5">
      <p aria-hidden className="px-4 pb-1 pt-1.5 text-xs font-medium text-muted-foreground">
        {label}
      </p>
      {children}
    </div>
  );
}

const chip = "inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-card px-3 text-[13px] ring-1 ring-foreground/10 transition-colors hover:ring-foreground/30 pointer-coarse:h-10";
// One line of chips: on a narrow screen the row scrolls sideways instead of leaving one or two on a line of their own.
const chipRow = "-mx-1 flex items-center gap-2 overflow-x-auto px-1 py-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden";

/**
 * The Help search box. Suggestions show from the first letter, grouped as Do It (tasks, each with Show Me),
 * Guides and Lessons. Arrow keys move, Enter opens the highlighted row (the top one to start with) and Escape
 * closes the list. Before anything is typed, recent searches and four suggestions sit on one line under the box.
 */
export function HelpSearch({ tasks, articles, role, suggestions }: { tasks: TaskTile[]; articles: HelpArticle[]; role: LearnRole | null; suggestions: SearchSuggestion[] }) {
  const id = useId();
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const recentRaw = useSyncExternalStore(subscribeRecent, readRecent, () => "[]");
  const recent = useMemo(() => parseRecent(recentRaw), [recentRaw]);

  const results = useMemo(() => findHelp(query, { tasks, articles, role }), [query, tasks, articles, role]);
  const options = useMemo(() => {
    const list: Option[] = [];
    for (const t of results.tasks as TaskTile[]) {
      list.push({ id: `${id}-task-${t.article}-${t.title}`, href: `/help/${t.article}` });
      if (t.showMeHref) list.push({ id: `${id}-show-${t.article}-${t.title}`, href: t.showMeHref, tour: true });
    }
    for (const a of results.articles) list.push({ id: `${id}-guide-${a.slug}`, href: `/help/${a.slug}` });
    for (const s of results.lessons) list.push({ id: `${id}-lesson-${s.id}`, href: `/learn/${s.module}/${s.slug}` });
    return list;
  }, [results, id]);

  const typing = query.trim().length > 0;
  const showList = open && typing;
  const current = options[Math.min(active, options.length - 1)];
  const indexOf = (optionId: string) => options.findIndex((o) => o.id === optionId);

  function remember() {
    const q = query.trim();
    if (!q) return;
    writeRecent([q, ...recent.filter((r) => r.toLowerCase() !== q.toLowerCase())]);
  }

  function go(option: Option | undefined) {
    if (!option) return;
    remember();
    setOpen(false);
    // Show Me starts its tour on a fresh page load, like the Show Me buttons elsewhere.
    if (option.tour) window.location.assign(option.href);
    else router.push(option.href);
  }

  function fill(text: string) {
    setQuery(text);
    setActive(0);
    setOpen(true);
    input.current?.focus();
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (!options.length) return;
      e.preventDefault();
      setOpen(true);
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((i) => (Math.min(i, options.length - 1) + step + options.length) % options.length);
    } else if (e.key === "Enter") {
      if (!typing) return;
      e.preventDefault();
      go(current);
    } else if (e.key === "Escape") {
      if (showList) setOpen(false);
      else setQuery("");
    }
  }

  // Each row: highlighted when active, follows the mouse, and keeps focus in the box when pressed.
  const rowProps = (optionId: string) => ({
    id: optionId,
    role: "option" as const,
    "aria-selected": current?.id === optionId,
    tabIndex: -1,
    onMouseDown: (e: MouseEvent) => e.preventDefault(),
    onMouseEnter: () => setActive(indexOf(optionId)),
    onClick: () => {
      remember();
      setOpen(false);
    },
  });
  const rowLook = (optionId: string) => cn("flex min-w-0 items-start gap-3 rounded-lg px-3 py-2 outline-none", current?.id === optionId && "bg-muted");

  const found = options.length;

  return (
    <div data-guide="help.search" className="relative w-full">
      <div className="relative">
        <Search aria-hidden className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-muted-foreground" strokeWidth={1.6} />
        <label htmlFor={`${id}-input`} className="sr-only">
          Search help
        </label>
        <input
          ref={input}
          id={`${id}-input`}
          type="search"
          role="combobox"
          aria-expanded={showList}
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          aria-activedescendant={showList && current ? current.id : undefined}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={onKeyDown}
          autoComplete="off"
          spellCheck={false}
          maxLength={100}
          placeholder="Search, for example send a quote"
          className="h-12 w-full rounded-xl bg-card pl-12 pr-12 text-base shadow-[var(--shadow-soft)] outline-none ring-1 ring-foreground/12 placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-search-cancel-button]:hidden"
        />
        {typing ? (
          <button
            type="button"
            onClick={() => fill("")}
            className="absolute right-1.5 top-1/2 inline-flex size-9 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X aria-hidden className="size-4" />
            <span className="sr-only">Clear the search</span>
          </button>
        ) : null}
      </div>
      <p role="status" className="sr-only">
        {typing ? `${found} ${found === 1 ? "suggestion" : "suggestions"}` : ""}
      </p>

      {showList ? (
        <div
          id={`${id}-list`}
          role="listbox"
          aria-label="Suggestions"
          className="absolute inset-x-0 top-full z-50 mt-2 max-h-[min(70vh,34rem)] overflow-y-auto rounded-xl bg-popover p-1.5 text-popover-foreground shadow-[var(--shadow-lift)] ring-1 ring-foreground/10"
        >
          {found === 0 ? (
            <p className="px-4 py-5 text-sm">
              Nothing matches. Try another word, or{" "}
              <Link href="/help/support" onMouseDown={(e) => e.preventDefault()} className="underline decoration-brand underline-offset-4">
                contact support
              </Link>
              .
            </p>
          ) : null}

          {results.tasks.length ? (
            <Group label="Do It">
              {(results.tasks as TaskTile[]).map((t) => {
                const main = `${id}-task-${t.article}-${t.title}`;
                const show = `${id}-show-${t.article}-${t.title}`;
                return (
                  <div key={t.title} role="presentation" className="flex items-center gap-1.5">
                    <Link href={`/help/${t.article}`} {...rowProps(main)} className={cn(rowLook(main), "flex-1 items-center")}>
                      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted">
                        <HelpIcon name={t.icon} className="size-4 text-clay" />
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate font-medium">
                          <Marked text={t.title} query={query} />
                        </span>
                        <span className="block truncate text-sm text-muted-foreground">{t.line}</span>
                      </span>
                    </Link>
                    {t.showMeHref ? (
                      <a
                        href={t.showMeHref} rel="noreferrer noopener"
                        {...rowProps(show)}
                        className={cn(
                          "mr-1 inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md px-3 text-[0.8rem] font-medium ring-1 ring-foreground/12 outline-none hover:ring-foreground/30",
                          current?.id === show && "bg-primary text-primary-foreground ring-primary",
                        )}
                      >
                        <PlayCircle aria-hidden className="size-3.5" strokeWidth={1.7} />
                        Show Me
                      </a>
                    ) : null}
                  </div>
                );
              })}
            </Group>
          ) : null}

          {results.articles.length ? (
            <Group label="Guides">
              {results.articles.map((a) => {
                const key = `${id}-guide-${a.slug}`;
                return (
                  <Link key={a.slug} href={`/help/${a.slug}`} {...rowProps(key)} className={rowLook(key)}>
                    <BookOpen aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" strokeWidth={1.6} />
                    <span className="min-w-0">
                      <span className="block truncate font-medium">
                        <Marked text={shortTitleOf(a)} query={query} />
                      </span>
                      <span className="block truncate text-sm text-muted-foreground">{a.summary}</span>
                    </span>
                  </Link>
                );
              })}
            </Group>
          ) : null}

          {results.lessons.length ? (
            <Group label="Lessons">
              {results.lessons.map((s) => {
                const key = `${id}-lesson-${s.id}`;
                return (
                  <Link key={s.id} href={`/learn/${s.module}/${s.slug}`} {...rowProps(key)} className={rowLook(key)}>
                    <GraduationCap aria-hidden className="mt-0.5 size-4 shrink-0 text-clay" strokeWidth={1.6} />
                    <span className="min-w-0">
                      <span className="block truncate font-medium">
                        <Marked text={s.title} query={query} />
                      </span>
                      <span className="block truncate text-sm text-muted-foreground">{s.caption}</span>
                    </span>
                  </Link>
                );
              })}
            </Group>
          ) : null}

          {found ? <p className="border-t border-border/70 px-4 pb-1 pt-2 text-xs text-muted-foreground">Use the arrow keys to move. Enter opens the highlighted one.</p> : null}
        </div>
      ) : null}

      {!typing ? (
        <div className="mt-3 grid gap-2">
          {recent.length ? (
            <div className={chipRow}>
              <span className="shrink-0 pr-1 text-sm text-muted-foreground">Recent</span>
              {recent.map((r) => (
                <button key={r} type="button" onClick={() => fill(r)} className={chip}>
                  <History aria-hidden className="size-3.5 text-muted-foreground" strokeWidth={1.7} />
                  {r}
                </button>
              ))}
              <button type="button" onClick={() => writeRecent([])} className="h-8 shrink-0 px-2 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
                Clear
              </button>
            </div>
          ) : null}
          {suggestions.length ? (
            <div className={chipRow}>
              <span className="shrink-0 pr-1 text-sm text-muted-foreground">Try</span>
              {suggestions.map((s) =>
                s.href ? (
                  <Link key={s.label} href={s.href} className={chip}>
                    {s.label}
                  </Link>
                ) : (
                  <button key={s.label} type="button" onClick={() => fill(s.label)} className={chip}>
                    {s.label}
                  </button>
                ),
              )}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
