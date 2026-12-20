import { Globe } from "lucide-react";
import Link from "next/link";
import { whenLabel } from "@/lib/inbox/group";
import { waitingLabel, type WaitingEnquiry } from "@/lib/leads/start";

/**
 * The strip at the top of New Lead: website enquiries that are already in as leads but have no proposal yet, so
 * nobody types one in again. Each opens the proposal workspace already filled in. Hidden when there are none.
 */
export function WebsiteEnquiries({ count, items }: { count: number; items: WaitingEnquiry[] }) {
  if (!count) return null;
  const now = new Date();
  return (
    <section aria-labelledby="website-enquiries-title" data-guide="leads.waiting" className="rise mb-6 mt-4 overflow-hidden rounded-xl bg-card ring-1 ring-foreground/[0.07]">
      <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-border/60 px-4 py-2.5">
        <h2 id="website-enquiries-title" className="flex items-center gap-2 text-[15px] font-medium">
          <Globe aria-hidden className="size-4 text-muted-foreground" strokeWidth={1.8} />
          New From the Website
        </h2>
        <span className="text-[13px] text-muted-foreground">
          {waitingLabel(count)}
          {count > items.length ? `, newest ${items.length} shown` : null}
        </span>
      </header>
      <ul aria-label="Website enquiries waiting for a proposal" className="max-h-64 divide-y divide-border/60 overflow-y-auto">
        {items.map((e) => (
          <li key={e.id} className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-4 py-2.5 sm:flex-nowrap">
            <span className="min-w-0 flex-1">
              <Link href={`/leads/${e.id}`} className="block truncate text-sm font-medium underline-offset-4 hover:underline">
                {e.name}
              </Link>
              <span className="block truncate text-[13px] text-muted-foreground">{[e.suburb, e.projectType].filter(Boolean).join(", ") || "Website enquiry"}</span>
            </span>
            <span className="shrink-0 text-[13px] text-muted-foreground">
              <span className="sr-only">Received </span>
              {whenLabel(e.receivedAt.toISOString(), now)}
            </span>
            <Link href={e.href} className="inline-flex h-8 shrink-0 items-center rounded-md px-3 text-[13px] font-medium ring-1 ring-inset ring-foreground/15 hover:ring-foreground/35 pointer-coarse:h-11">
              Start Proposal
              <span className="sr-only"> for {e.name}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
