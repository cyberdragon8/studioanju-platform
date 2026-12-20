import Link from "next/link";
import type { InboxItem } from "@/lib/inbox/group";
import { cn } from "@/lib/utils";
import { InboxItemRow } from "./inbox-item";

const shortcut = "inline-flex h-8 shrink-0 items-center rounded-md px-3 text-[13px] font-medium pointer-coarse:h-11";

/**
 * One inbox row, with its shortcuts beside it when it has them. A website enquiry has Start Proposal first, filled
 * in from the enquiry, and Set Up Project as the quieter second choice.
 */
export function InboxEntry({ item, count, when, unread }: { item: InboxItem; count: number; when: string; unread: boolean }) {
  if (!item.action) return <InboxItemRow item={item} count={count} when={when} unread={unread} />;
  const who = item.title.replace(/^New Enquiry From /, "");
  return (
    <div className="flex items-center">
      <div className="min-w-0 flex-1">
        <InboxItemRow item={item} count={count} when={when} unread={unread} />
      </div>
      <div className="mr-5 flex shrink-0 flex-col items-stretch gap-1.5 sm:mr-6 sm:flex-row sm:items-center sm:gap-2">
        <Link
          href={item.action.href}
          data-guide={item.secondary ? "inbox.enquiry.start" : "wizard.shortcut.inbox"}
          className={cn(shortcut, "justify-center", item.secondary ? "bg-primary text-primary-foreground hover:bg-primary/90" : "ring-1 ring-inset ring-foreground/15 hover:ring-foreground/35")}
        >
          {item.action.label}
          <span className="sr-only"> for {who}</span>
        </Link>
        {item.secondary ? (
          <Link href={item.secondary.href} data-guide="wizard.shortcut.inbox" className={cn(shortcut, "justify-center ring-1 ring-inset ring-foreground/15 hover:ring-foreground/35 sm:order-first")}>
            {item.secondary.label}
            <span className="sr-only"> for {who}</span>
          </Link>
        ) : null}
      </div>
    </div>
  );
}
