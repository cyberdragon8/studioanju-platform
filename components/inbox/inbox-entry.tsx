import Link from "next/link";
import type { InboxItem } from "@/lib/inbox/group";
import { InboxItemRow } from "./inbox-item";

/** One inbox row, with its shortcut beside it when it has one (such as Set Up Project on an enquiry). */
export function InboxEntry({ item, count, when, unread }: { item: InboxItem; count: number; when: string; unread: boolean }) {
  if (!item.action) return <InboxItemRow item={item} count={count} when={when} unread={unread} />;
  return (
    <div className="flex items-center">
      <div className="min-w-0 flex-1">
        <InboxItemRow item={item} count={count} when={when} unread={unread} />
      </div>
      <Link href={item.action.href} data-guide="wizard.shortcut.inbox" className="mr-5 inline-flex h-8 shrink-0 items-center rounded-md px-3 text-[13px] font-medium ring-1 ring-inset ring-foreground/15 hover:ring-foreground/35 sm:mr-6 pointer-coarse:h-11">
        {item.action.label}
        <span className="sr-only"> for {item.title.replace(/^New Enquiry From /, "")}</span>
      </Link>
    </div>
  );
}
