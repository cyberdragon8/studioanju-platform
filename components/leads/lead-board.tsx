"use client";

import { ChevronRight, Inbox, Search, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Autocomplete } from "@/components/ui/autocomplete";
import { EmptyState, Panel, Pill, stackBody, stackCaption, stackCell, stackHead, stackRow, stackTable } from "@/components/ui/panel";
import type { LeadCard } from "@/lib/leads/cards";
import { leadStatusAccent, leadStatuses, leadStatusLabels, type LeadStatus } from "@/lib/leads/pipeline";
import { formatMoney } from "@/lib/pricing/money";
import { matchScore, rankSuggestions } from "@/lib/search/suggest";
import { accentSoft, accentText } from "@/lib/ui/accents";
import { cn } from "@/lib/utils";
import { formatAuPhone } from "@/lib/validation/common";

// The pipeline: a column for each stage, or a list, with a search box that filters as you type and jumps to a
// lead when one is chosen.

const texts = (l: LeadCard) => [l.clientName, l.contact, l.email ?? "", l.phone ?? "", formatAuPhone(l.phone), formatAuPhone(l.phone).replace(/\s+/g, ""), l.siteAddress ?? ""];

function Meta({ lead }: { lead: LeadCard }) {
  const parts = [lead.typeLabel, lead.rooms ? `${lead.rooms} ${lead.rooms === 1 ? "room" : "rooms"}` : null, lead.budgetCents ? `${formatMoney(lead.budgetCents)} budget` : null].filter(Boolean);
  return parts.length ? <p className="mt-1 text-[13px] leading-snug text-muted-foreground">{parts.join(", ")}</p> : null;
}

function Card({ lead }: { lead: LeadCard }) {
  return (
    <li>
      <Link
        href={`/leads/${lead.id}`}
        className="card-link group block rounded-xl bg-card p-4 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] transition-shadow hover:ring-foreground/15"
        aria-label={`${lead.clientName}, ${lead.statusLabel}${lead.proposal ? `, proposal ${lead.proposal.label}` : ""}`}
      >
        <p className="break-words font-heading text-[1.2rem] leading-tight group-hover:underline group-hover:underline-offset-4">{lead.clientName}</p>
        {lead.siteAddress ? <p className="mt-0.5 truncate text-[13px] text-muted-foreground">{lead.siteAddress}</p> : null}
        <Meta lead={lead} />
        {lead.proposal ? (
          <div className="mt-3 grid gap-1">
            <span>
              <Pill tone={lead.proposal.tone}>{lead.proposal.label}</Pill>
            </span>
            <span className="text-xs leading-snug text-muted-foreground">{lead.proposal.detail}</span>
          </div>
        ) : null}
        <p className="mt-3 flex items-center justify-between gap-2 border-t border-border/70 pt-2.5 text-xs text-muted-foreground">
          <span>{lead.source}</span>
          <span>{lead.feeCents ? `${formatMoney(lead.feeCents)} fee` : `Updated ${lead.updated}`}</span>
        </p>
      </Link>
    </li>
  );
}

function Board({ rows }: { rows: LeadCard[] }) {
  const columns = leadStatuses.map((status) => ({ status, items: rows.filter((r) => r.status === status) }));
  return (
    <div data-guide="leads.board" className="-mx-5 overflow-x-auto px-5 pb-2 sm:mx-0 sm:px-0">
      <div className="grid min-w-[64rem] grid-cols-5 gap-4">
        {columns.map(({ status, items }) => (
          <section key={status} aria-label={leadStatusLabels[status]} className={cn("flex min-h-48 flex-col rounded-2xl bg-muted/40 p-3 ring-1 ring-foreground/[0.04]", status === "lost" && "opacity-80")}>
            <header className="mb-3 flex items-baseline justify-between gap-2 px-1">
              <h2 className={cn("font-heading text-[1.25rem] leading-tight", accentText[leadStatusAccent[status]])}>{leadStatusLabels[status]}</h2>
              <span className={cn("rounded-md px-2 py-0.5 text-xs font-medium", accentSoft[leadStatusAccent[status]])}>{items.length}</span>
            </header>
            {items.length ? (
              <ul className="grid gap-3">
                {items.map((lead) => (
                  <Card key={lead.id} lead={lead} />
                ))}
              </ul>
            ) : (
              <p className="px-1 text-sm text-muted-foreground">{emptyText[status]}</p>
            )}
            {items.some((i) => i.feeCents) ? <p className="mt-auto px-1 pt-3 text-xs text-muted-foreground">{formatMoney(items.reduce((sum, i) => sum + (i.feeCents ?? 0), 0))} in fees</p> : null}
          </section>
        ))}
      </div>
    </div>
  );
}

const emptyText: Record<LeadStatus, string> = {
  new: "New enquiries land here.",
  proposal_drafted: "Proposals being written.",
  proposal_sent: "Waiting on a signature.",
  signed: "Signed leads become projects.",
  lost: "Nothing lost. Good.",
};

function List({ rows }: { rows: LeadCard[] }) {
  return (
    <Panel flush data-guide="leads.board" className="overflow-hidden" bodyClassName="border-t-0">
      <table className={cn("w-full text-left text-sm", stackTable)}>
        <thead className={cn("text-[0.8125rem] text-muted-foreground", stackHead)}>
          <tr>
            <th scope="col" className="px-6 py-3 font-medium sm:px-8">
              Client
            </th>
            <th scope="col" className="px-3 py-3 font-medium">
              Stage
            </th>
            <th scope="col" className="px-3 py-3 font-medium">
              Proposal
            </th>
            <th scope="col" className="px-3 py-3 text-right font-medium">
              Budget
            </th>
            <th scope="col" className="px-3 py-3 text-right font-medium">
              Fee
            </th>
            <th scope="col" className="px-6 py-3 text-right font-medium sm:px-8">
              Updated
            </th>
          </tr>
        </thead>
        <tbody className={cn("divide-y divide-border/70", stackBody)}>
          {rows.map((lead) => (
            <tr key={lead.id} className={cn("align-top", stackRow, "max-sm:grid-cols-2")}>
              <td className={cn("px-6 py-4 sm:px-8", stackCell, "max-sm:col-span-2")}>
                <Link href={`/leads/${lead.id}`} className="font-medium underline-offset-4 hover:underline">
                  {lead.clientName}
                </Link>
                <span className="mt-0.5 block text-xs text-muted-foreground">{[lead.siteAddress, lead.typeLabel].filter(Boolean).join(", ") || lead.contact || "No details yet"}</span>
              </td>
              <td className={cn("px-3 py-4", stackCaption)} data-label="Stage">
                <Pill tone={lead.statusAccent}>{lead.statusLabel}</Pill>
              </td>
              <td className={cn("px-3 py-4", stackCaption)} data-label="Proposal">
                {lead.proposal ? (
                  <>
                    <Pill tone={lead.proposal.tone}>{lead.proposal.label}</Pill>
                    <span className="mt-1 block text-xs text-muted-foreground">{lead.proposal.detail}</span>
                  </>
                ) : (
                  <span className="text-muted-foreground">None yet</span>
                )}
              </td>
              <td className={cn("px-3 py-4 text-right max-sm:text-left", stackCaption)} data-label="Budget">
                {lead.budgetCents ? formatMoney(lead.budgetCents) : <span className="text-muted-foreground">Not set</span>}
              </td>
              <td className={cn("px-3 py-4 text-right max-sm:text-left", stackCaption)} data-label="Fee">
                {lead.feeCents ? formatMoney(lead.feeCents) : <span className="text-muted-foreground">None yet</span>}
              </td>
              <td className={cn("px-6 py-4 text-right text-muted-foreground sm:px-8 max-sm:text-left", stackCaption)} data-label="Updated">
                {lead.updated}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Panel>
  );
}

/**
 * The leads on one tab: the search, then the board or the list. hrefs are the Board and List switch for All Leads.
 * A stage tab shows the list only, with no switch.
 */
export function LeadBoard({ rows, view, hrefs, empty }: { rows: LeadCard[]; view: "board" | "list"; hrefs?: { board: string; list: string }; empty?: string }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const q = query.trim();
  const shown = q ? rows.filter((l) => texts(l).some((t) => matchScore(t, q) > 0)) : rows;

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Autocomplete
          aria-label="Find a lead"
          type="search"
          value={query}
          onValueChange={setQuery}
          onPick={(s) => router.push(`/leads/${s.id}`)}
          suggestions={(text) => rankSuggestions(rows, text, texts, 6).map((l) => ({ id: l.id, label: l.clientName, detail: l.siteAddress ?? (l.contact || undefined), meta: l.statusLabel }))}
          listLabel="Leads"
          placeholder="Find a lead by name, email, phone or address"
          wrapperClassName="w-full max-w-md"
          className="h-11 bg-card pl-10 pr-10 text-sm [&::-webkit-search-cancel-button]:hidden"
        >
          <Search aria-hidden className="pointer-events-none absolute left-3.5 top-[22px] size-4 -translate-y-1/2 text-muted-foreground" />
          {query ? (
            <button type="button" aria-label="Clear the search" onClick={() => setQuery("")} className="absolute right-1 top-[22px] flex size-10 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-muted">
              <X aria-hidden className="size-4" />
            </button>
          ) : null}
        </Autocomplete>
        <div className="flex items-center gap-3">
          {q ? <p className="text-sm text-muted-foreground">{shown.length === 1 ? "1 lead matches" : `${shown.length} leads match`}</p> : null}
          {hrefs ? (
            <nav aria-label="View">
              <ul className="inline-flex items-center gap-0.5 rounded-lg bg-muted/70 p-0.5 ring-1 ring-inset ring-foreground/[0.06]">
                {(["board", "list"] as const).map((v) => (
                  <li key={v}>
                    <Link
                      href={hrefs[v]}
                      scroll={false}
                      aria-current={view === v ? "page" : undefined}
                      className={cn("inline-flex h-8 items-center rounded-[0.4rem] px-3 text-[13.5px] font-medium whitespace-nowrap transition-colors pointer-coarse:h-10", view === v ? "bg-card text-foreground shadow-[var(--shadow-soft)] ring-1 ring-foreground/10" : "text-muted-foreground hover:text-foreground")}
                    >
                      {v === "board" ? "Board" : "List"}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          ) : null}
        </div>
      </div>
      {q && shown.length === 0 ? (
        <EmptyState title="No Leads Match">Try part of a name, an email, a phone number or an address.</EmptyState>
      ) : rows.length === 0 && empty ? (
        <p className="flex items-center gap-2 rounded-2xl bg-card px-6 py-5 text-sm text-muted-foreground ring-1 ring-foreground/[0.06]">
          <Inbox aria-hidden className="size-4 shrink-0" strokeWidth={1.7} />
          {empty}
        </p>
      ) : view === "board" ? (
        <Board rows={shown} />
      ) : (
        <List rows={shown} />
      )}
      {view === "board" ? (
        <p className="flex items-center gap-1 text-sm text-muted-foreground">
          Open a lead to write its proposal or change its stage <ChevronRight aria-hidden className="size-3.5" />
        </p>
      ) : null}
    </div>
  );
}
