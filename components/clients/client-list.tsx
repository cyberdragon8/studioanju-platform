"use client";

import { ArrowUpRight, ChevronRight, CircleAlert, Plus, Search, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Autocomplete } from "@/components/ui/autocomplete";
import { EmptyState } from "@/components/ui/panel";
import type { ClientRowData } from "@/lib/clients/overview";
import { matchesFilter, sortClients, type ClientFilter, type ClientSort } from "@/lib/clients/summary";
import { formatMoney } from "@/lib/pricing/money";
import { matchScore, rankSuggestions } from "@/lib/search/suggest";
import { relativeTime } from "@/lib/team/rules";
import { cn } from "@/lib/utils";
import { formatAuPhone } from "@/lib/validation/common";
import { ClientPanel, ContactLines } from "./client-panel";
import { StageText } from "./detail-card";

// The studio's clients: filter chips, a search and a sort, then one row per client that opens in place. Only one
// client is open at a time, and ?open= in the address keeps it open on a refresh or a shared link. On a narrow
// screen each row is a card.

const whole = (cents: number) => formatMoney(Math.round(cents / 100) * 100);
// Phone numbers match as stored, as shown, and with or without their spaces.
const texts = (c: ClientRowData) => [c.name, c.email ?? "", c.phone ?? "", formatAuPhone(c.phone), formatAuPhone(c.phone).replace(/\s+/g, ""), c.address ?? ""];
// Clicks on these, inside a row, do their own thing rather than open the row.
const ownControls = "a, button, input, textarea, select, label";

const cell = "block @4xl:table-cell @4xl:border-b @4xl:border-border/70 @4xl:px-3 @4xl:py-3 @4xl:align-middle";
const fact = cn(cell, "basis-1/2 pr-3 text-sm @max-4xl:before:block @max-4xl:before:text-xs @max-4xl:before:text-muted-foreground @max-4xl:before:content-[attr(data-label)] @xl:basis-1/4");
const head = "px-3 py-2.5 text-left text-xs font-medium whitespace-nowrap text-muted-foreground";

function initials(name: string) {
  return name
    .split(/\s+/)
    // "and" and "&" join two names, as in a couple, so they are not initials.
    .filter((part) => part && !["and", "&"].includes(part.toLowerCase()))
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");
}

function Row({ c, open, editing, canSeeMoney, onToggle, onEditing }: { c: ClientRowData; open: boolean; editing: boolean; canSeeMoney: boolean; onToggle: (id: string) => void; onEditing: (id: string, on: boolean) => void }) {
  const detailId = `client-detail-${c.id}`;
  const [built, setBuilt] = useState(open);
  if (open && !built) setBuilt(true);
  const overdue = (c.money?.overdueCents ?? 0) > 0;
  const columns = canSeeMoney ? 7 : 6;

  return (
    <>
      <tr
        id={`client-${c.id}`}
        data-open={open || undefined}
        tabIndex={0}
        aria-expanded={open}
        aria-controls={detailId}
        onClick={(e) => {
          const target = e.target as Element;
          if (target.closest(ownControls) || window.getSelection()?.toString()) return;
          onToggle(c.id);
        }}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget || (e.key !== "Enter" && e.key !== " ")) return;
          e.preventDefault();
          onToggle(c.id);
        }}
        className={cn(
          "flex cursor-pointer scroll-mt-24 flex-wrap items-start gap-y-3 px-4 py-3.5 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:px-5 @max-4xl:hover:bg-muted/20 @4xl:table-row @4xl:p-0 @4xl:hover:bg-muted/30",
          open && "bg-muted/50 @max-4xl:hover:bg-muted/50 @4xl:hover:bg-muted/50",
        )}
      >
        <td className={cn(cell, "order-1 min-w-0 flex-1 basis-full pr-3 @4xl:pl-5", open && "@4xl:border-b-transparent")}>
          <span className="flex min-w-0 items-center gap-3">
            <ChevronRight aria-hidden className={cn("size-4 shrink-0 text-muted-foreground transition-transform duration-200 motion-reduce:transition-none", open && "rotate-90")} />
            <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-full bg-brand/10 text-[13px] font-medium text-brand">
              {initials(c.name)}
            </span>
            <span className="min-w-0">
              <span className={cn("block truncate text-[14.5px] leading-5 font-medium", open && "font-semibold")}>{c.name}</span>
              <span className="block truncate text-[12.5px] leading-5 text-muted-foreground">{c.suburb ?? (c.state === "none" ? "No projects yet" : c.projects[0]?.name)}</span>
            </span>
          </span>
        </td>

        <td data-label="Contact" className={cn(fact, "order-2 min-w-0", open && "@4xl:border-b-transparent")}>
          {c.email || c.phone ? (
            <ContactLines c={c} />
          ) : (
            <button
              type="button"
              onClick={() => onEditing(c.id, true)}
              className="inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[13px] text-muted-foreground ring-1 ring-inset ring-foreground/10 transition-colors hover:text-foreground hover:ring-foreground/25 pointer-coarse:h-11"
            >
              <Plus aria-hidden className="size-3.5" />
              Add Contact
            </button>
          )}
        </td>

        <td data-label="Projects" className={cn(fact, "order-3", open && "@4xl:border-b-transparent")}>
          {c.projects.length ? (
            <span className="grid">
              <span className="tabular-nums lining-nums">{c.projects.length === 1 ? "1 project" : `${c.projects.length} projects`}</span>
              {c.latest ? (
                <StageText stage={c.latest.stage} className="text-xs" />
              ) : null}
            </span>
          ) : (
            <span className="text-muted-foreground">None Yet</span>
          )}
        </td>

        <td data-label="Total Value" className={cn(fact, "order-4 tabular-nums lining-nums @4xl:text-right", open && "@4xl:border-b-transparent")}>
          {c.valueCents ? whole(c.valueCents) : <span className="text-muted-foreground">None</span>}
        </td>

        {canSeeMoney ? (
          <td data-label="Owed" className={cn(fact, "order-5 tabular-nums lining-nums @4xl:text-right", open && "@4xl:border-b-transparent")}>
            {c.owedCents ? (
              <span className={cn("inline-flex items-center gap-1", overdue ? "font-medium text-clay" : "")}>
                {overdue ? <CircleAlert aria-hidden className="size-3.5" strokeWidth={1.8} /> : null}
                {whole(c.owedCents)}
                {overdue ? <span className="sr-only">, some overdue</span> : null}
              </span>
            ) : (
              <span className="text-muted-foreground">Nothing</span>
            )}
          </td>
        ) : null}

        <td data-label="Last Activity" className={cn(fact, "order-6 text-muted-foreground", open && "@4xl:border-b-transparent")}>
          {c.lastActivity ? relativeTime(new Date(c.lastActivity)).replace(/^./, (x) => x.toUpperCase()) : "None"}
        </td>

        <td className={cn(cell, "order-0 hidden @4xl:table-cell @4xl:w-12 @4xl:pr-4", open && "@4xl:border-b-transparent")}>
          <Link href={`/clients/${c.id}`} aria-label={`Open ${c.name}`} title="Open Full Page" className="flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground pointer-coarse:size-11">
            <ArrowUpRight aria-hidden className="size-4" strokeWidth={1.7} />
          </Link>
        </td>
      </tr>
      <tr data-detail className={cn("block @4xl:table-row", open && "bg-muted/50")}>
        <td colSpan={columns} className={cn("block p-0 @4xl:table-cell", open && "@4xl:border-b @4xl:border-border/70")}>
          <div id={detailId} role="region" aria-label={`${c.name} details`} inert={!open} className={cn("grid transition-[grid-template-rows] duration-300 ease-out motion-reduce:transition-none", open ? "grid-rows-[1fr]" : "grid-rows-[0fr]")}>
            <div className="min-h-0 overflow-hidden">{built ? <ClientPanel c={c} editing={editing} onEditing={(on) => onEditing(c.id, on)} /> : null}</div>
          </div>
        </td>
      </tr>
    </>
  );
}

export function ClientList({ rows, canSeeMoney, initialOpen = null }: { rows: ClientRowData[]; canSeeMoney: boolean; initialOpen?: string | null }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<ClientFilter>("all");
  const [sort, setSort] = useState<ClientSort>("name");
  const [openId, setOpenId] = useState<string | null>(() => (initialOpen && rows.some((r) => r.id === initialOpen) ? initialOpen : null));
  const [editingId, setEditingId] = useState<string | null>(null);

  // A client opened from a link is brought into view once, when the page first shows.
  const arrived = useRef(openId);
  useEffect(() => {
    if (!arrived.current) return;
    document.getElementById(`client-${arrived.current}`)?.scrollIntoView({ block: "start" });
    arrived.current = null;
  }, []);

  const setOpen = (next: string | null) => {
    setOpenId(next);
    const params = new URLSearchParams(window.location.search);
    if (next) params.set("open", next);
    else params.delete("open");
    const search = params.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${search ? `?${search}` : ""}`);
  };
  const toggleOpen = (id: string) => {
    setEditingId(null);
    setOpen(openId === id ? null : id);
  };
  // Add Contact opens the row with its contact details ready to fill in.
  const editing = (id: string, on: boolean) => {
    setEditingId(on ? id : null);
    if (on && openId !== id) setOpen(id);
  };

  const q = query.trim();
  const counts: Record<ClientFilter, number> = { all: rows.length, active: rows.filter((r) => matchesFilter(r, "active")).length, past: rows.filter((r) => matchesFilter(r, "past")).length, owes: rows.filter((r) => matchesFilter(r, "owes")).length };
  const shown = sortClients(
    rows.filter((c) => matchesFilter(c, filter) && (!q || texts(c).some((t) => matchScore(t, q) > 0))),
    sort,
  );

  const filters: { key: ClientFilter; label: string }[] = [
    { key: "all", label: "All" },
    { key: "active", label: "Active" },
    { key: "past", label: "Past" },
    ...(canSeeMoney ? [{ key: "owes" as const, label: "Owes Money" }] : []),
  ];
  const sorts: { key: ClientSort; label: string }[] = [
    { key: "name", label: "Name" },
    { key: "value", label: "Value" },
    { key: "activity", label: "Last Activity" },
  ];
  const segment = (on: boolean) => cn("inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-3 text-[13px] transition-colors pointer-coarse:h-11 pointer-coarse:px-3.5", on ? "bg-card font-medium shadow-[var(--shadow-soft)]" : "text-muted-foreground hover:text-foreground");

  return (
    <section aria-label="Client list" className="rise @container">
      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2.5">
        <Autocomplete
          aria-label="Find a client"
          type="search"
          value={query}
          onValueChange={setQuery}
          onPick={(s) => router.push(`/clients/${s.id}`)}
          suggestions={(text) => rankSuggestions(rows, text, texts, 6).map((c) => ({ id: c.id, label: c.name, detail: c.email ?? (c.phone ? formatAuPhone(c.phone) : undefined) }))}
          listLabel="Client names"
          placeholder="Find a client by name, email or phone"
          wrapperClassName="w-full @xl:w-80"
          className="h-10 rounded-md bg-card pl-9 pr-10 text-sm pointer-coarse:h-11 [&::-webkit-search-cancel-button]:hidden"
        >
          <Search aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          {query ? (
            <button type="button" aria-label="Clear the search" onClick={() => setQuery("")} className="absolute right-1 top-1/2 flex size-8 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-muted pointer-coarse:size-11">
              <X aria-hidden className="size-4" />
            </button>
          ) : null}
        </Autocomplete>
        <div role="group" aria-label="Show clients" className="flex max-w-full overflow-x-auto rounded-lg bg-muted p-1 [scrollbar-width:none]">
          {filters.map((f) => (
            <button key={f.key} type="button" aria-pressed={filter === f.key} onClick={() => setFilter(f.key)} className={segment(filter === f.key)}>
              {f.label}
              <span className={cn("text-xs tabular-nums", f.key === "owes" && counts.owes > 0 && filter !== f.key ? "text-clay" : "text-muted-foreground")}>{counts[f.key]}</span>
            </button>
          ))}
        </div>
        <div role="group" aria-label="Sort clients by" className="flex max-w-full items-center gap-1 overflow-x-auto rounded-lg bg-muted p-1 [scrollbar-width:none] @2xl:ml-auto">
          <span className="px-2 text-xs text-muted-foreground">Sort</span>
          {sorts.map((s) => (
            <button key={s.key} type="button" aria-pressed={sort === s.key} onClick={() => setSort(s.key)} className={segment(sort === s.key)}>
              {s.label}
            </button>
          ))}
        </div>
      </div>
      <p role="status" className="sr-only">
        {shown.length === rows.length ? (rows.length === 1 ? "1 client" : `${rows.length} clients`) : `${shown.length} of ${rows.length} clients`}
      </p>

      {shown.length === 0 ? (
        <EmptyState
          title="No Clients Match"
          action={
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setFilter("all");
              }}
              className="inline-flex h-10 items-center rounded-md px-4 text-sm font-medium ring-1 ring-inset ring-foreground/15 hover:ring-foreground/35 pointer-coarse:h-11"
            >
              Show All Clients
            </button>
          }
        >
          Try part of a name, an email or a phone number, or show all clients.
        </EmptyState>
      ) : (
        <div className="overflow-hidden rounded-2xl bg-card shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
          <table aria-label="Clients" className="block w-full border-collapse text-sm @4xl:table @4xl:table-fixed">
            <thead className="sr-only @4xl:not-sr-only @4xl:table-header-group">
              <tr>
                <th scope="col" className={cn(head, "border-b border-border/70 pl-5")}>
                  Client
                </th>
                <th scope="col" className={cn(head, "w-[15rem] border-b border-border/70")}>
                  Contact
                </th>
                <th scope="col" className={cn(head, "w-[8.5rem] border-b border-border/70")}>
                  Projects
                </th>
                <th scope="col" className={cn(head, "w-[7.5rem] border-b border-border/70 text-right")}>
                  Total Value
                </th>
                {canSeeMoney ? (
                  <th scope="col" className={cn(head, "w-[7rem] border-b border-border/70 text-right")}>
                    Owed
                  </th>
                ) : null}
                <th scope="col" className={cn(head, "w-[8.5rem] border-b border-border/70")}>
                  Last Activity
                </th>
                <th scope="col" className={cn(head, "w-12 border-b border-border/70 pr-4")}>
                  <span className="sr-only">Open Full Page</span>
                </th>
              </tr>
            </thead>
            <tbody className="block @4xl:table-row-group @max-4xl:[&>tr[data-detail]:not(:last-child)]:border-b @max-4xl:[&>tr[data-detail]]:border-border/70 @4xl:[&>tr:last-child>td]:border-b-0 @4xl:[&>tr:nth-last-child(2)>td]:border-b-0">
              {shown.map((c) => (
                <Row key={c.id} c={c} open={openId === c.id} editing={editingId === c.id} canSeeMoney={canSeeMoney} onToggle={toggleOpen} onEditing={editing} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
