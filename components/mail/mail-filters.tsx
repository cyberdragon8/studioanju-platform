"use client";

import { Search } from "lucide-react";
import { useId, useState } from "react";
import { searchMailSuggestions } from "@/app/(app)/inbox/email/actions";
import { Autocomplete } from "@/components/ui/autocomplete";
import { PendingLine, PendingNote, useFilterNavigation } from "@/components/ui/filter-navigation";
import { kindLabels, mailKinds } from "@/lib/mail/labels";

const RESET = ["thread", "compose"] as const;
const selectClass = "h-11 rounded-md border border-input bg-card px-3.5 text-sm";

/** Search and filters for the mail list. Each change is kept in the address, so a view can be shared or reloaded. */
export function MailFilters({ projects, fixedProject }: { projects: { id: string; name: string; code: string | null }[]; fixedProject: boolean }) {
  // Any change closes the open email and the composer, unless the change is to open an email.
  const { apply, value, pending } = useFilterNavigation({ reset: RESET });
  const [query, setQuery] = useState(() => value("q"));
  const ids = { search: useId(), project: useId(), kind: useId(), mine: useId() };

  // Filters replace the current view. Opening an email from the suggestions is a step the Back button can undo.
  const go = (changes: Record<string, string | null>) => apply(changes, { history: "thread" in changes ? "push" : "replace" });

  return (
    <div className="relative grid gap-3 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
      <form
        role="search"
        aria-label="Search mail"
        onSubmit={(e) => {
          e.preventDefault();
          go({ q: query.trim() || null });
        }}
      >
        <label htmlFor={ids.search} className="sr-only">
          Search Mail
        </label>
        <Autocomplete
          id={ids.search}
          value={query}
          onValueChange={setQuery}
          load={(q) => searchMailSuggestions(q)}
          listLabel="Mail suggestions"
          placeholder="Search subjects, people and words in emails"
          className="pl-10"
          onEnter={(v) => go({ q: v.trim() || null })}
          onPick={(s) => {
            const [kind, id] = s.id.split(":");
            if (kind === "thread") go({ thread: id });
            else if (kind === "project") {
              setQuery("");
              go({ project: id, q: null });
            }
          }}
        >
          <Search aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" strokeWidth={1.8} />
        </Autocomplete>
      </form>
      <div className="flex flex-wrap items-center gap-2">
        {!fixedProject ? (
          <>
            <label htmlFor={ids.project} className="sr-only">
              Project
            </label>
            <select id={ids.project} className={selectClass} value={value("project")} onChange={(e) => go({ project: e.target.value || null })}>
              <option value="">Every Project</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code ? `${p.name} (${p.code})` : p.name}
                </option>
              ))}
            </select>
          </>
        ) : null}
        <label htmlFor={ids.kind} className="sr-only">
          Kind
        </label>
        <select id={ids.kind} className={selectClass} value={value("kind")} onChange={(e) => go({ kind: e.target.value || null })}>
          <option value="">Everyone</option>
          {mailKinds.map((k) => (
            <option key={k} value={k}>
              {kindLabels[k]}
            </option>
          ))}
        </select>
        <label htmlFor={ids.mine} className="inline-flex h-11 items-center gap-2 rounded-md px-2 text-sm">
          <input id={ids.mine} type="checkbox" className="size-4 accent-[var(--foreground)]" checked={value("mine") === "1"} onChange={(e) => go({ mine: e.target.checked ? "1" : null })} />
          Assigned to Me
        </label>
      </div>
      <PendingLine pending={pending} className="absolute inset-x-0 -bottom-2" />
      <PendingNote pending={pending} className="sr-only" />
    </div>
  );
}
