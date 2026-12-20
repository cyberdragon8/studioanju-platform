"use client";

import { Bell } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { latestInbox, markInboxSeen } from "@/app/(app)/inbox/actions";
import { InboxItemLink } from "@/components/inbox/inbox-item";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { isUnread, whenLabel, type InboxItem } from "@/lib/inbox/group";
import { cn } from "@/lib/utils";

/** The label read out for the bell, such as "Notifications, 3 new". */
export function bellLabel(count: number) {
  return count > 0 ? `Notifications, ${count} new` : "Notifications";
}

/**
 * The notification bell in the side menu and the phone top bar. The count of new items comes from the server with
 * the page. Opening it fetches the latest items, and Mark All as Seen clears the count.
 */
export function InboxBell({ count: initialCount, placement, className }: { count: number; placement: "sidebar" | "topbar"; className?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [count, setCount] = useState(initialCount);
  const [items, setItems] = useState<InboxItem[] | null>(null);
  const [seenAt, setSeenAt] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, startLoading] = useTransition();
  const [marking, startMarking] = useTransition();

  // A fresh count arrives from the server after a refresh or a full page load.
  const [given, setGiven] = useState(initialCount);
  if (given !== initialCount) {
    setGiven(initialCount);
    setCount(initialCount);
  }

  const load = () =>
    startLoading(async () => {
      try {
        const feed = await latestInbox();
        setItems(feed.items);
        setSeenAt(feed.seenAt);
        setCount(feed.unreadCount);
        setFailed(false);
      } catch {
        setFailed(true);
      }
    });

  const markAll = () =>
    startMarking(async () => {
      const result = await markInboxSeen();
      if (!result.ok) return;
      setCount(0);
      setSeenAt(new Date().toISOString());
      router.refresh();
    });

  const now = new Date();
  const label = bellLabel(count);
  const shown = count > 99 ? "99+" : String(count);

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) load();
      }}
    >
      <PopoverTrigger
        data-guide="nav.inbox"
        aria-label={label}
        title={label}
        className={cn(
          "relative flex shrink-0 items-center justify-center rounded-md transition-colors",
          placement === "sidebar"
            ? "size-9 text-sidebar-foreground/55 hover:bg-sidebar-accent hover:text-sidebar-foreground aria-expanded:bg-sidebar-accent aria-expanded:text-sidebar-foreground pointer-coarse:size-11"
            : "size-11 text-sidebar-foreground/80 hover:bg-sidebar-accent",
          className,
        )}
      >
        <Bell aria-hidden className={placement === "sidebar" ? "size-[18px]" : "size-5"} strokeWidth={1.6} />
        {count > 0 ? (
          <span aria-hidden data-testid="inbox-count" className="absolute -right-0.5 -top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-brand px-1 text-[11px] font-semibold leading-none text-primary-foreground ring-2 ring-sidebar">
            {shown}
          </span>
        ) : null}
      </PopoverTrigger>
      <PopoverContent
        side={placement === "sidebar" ? "right" : "bottom"}
        align={placement === "sidebar" ? "start" : "end"}
        sideOffset={8}
        className="w-[min(25rem,calc(100vw-1.5rem))] gap-0 rounded-lg p-0 shadow-lg"
      >
        <div className="flex items-center justify-between gap-3 border-b border-border/70 px-4 py-3">
          <PopoverTitle className="font-heading text-[1.35rem] font-normal leading-tight">Needs You</PopoverTitle>
          <span className="text-[13px] text-muted-foreground" aria-live="polite">
            {count > 0 ? `${count} new` : items ? "Nothing new" : ""}
          </span>
        </div>
        <div className="max-h-[min(26rem,60dvh)] overflow-y-auto p-1.5">
          {failed ? (
            <p className="px-3 py-6 text-center text-sm text-muted-foreground">The latest items could not be loaded. Try again in a moment.</p>
          ) : items === null ? (
            <p className="px-3 py-6 text-center text-sm text-muted-foreground">{loading ? "Loading..." : ""}</p>
          ) : items.length === 0 ? (
            <div className="px-3 py-6 text-center">
              <p className="font-heading text-xl">All Caught Up</p>
              <p className="mt-1 text-sm text-muted-foreground">Nothing is waiting on you right now.</p>
            </div>
          ) : (
            <ul aria-label="Latest items" className="grid gap-0.5">
              {items.map((item) => (
                <li key={item.id}>
                  <InboxItemLink item={item} compact when={whenLabel(item.at, now)} unread={isUnread(item, seenAt)} onNavigate={() => setOpen(false)} />
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="flex items-center justify-between gap-2 border-t border-border/70 px-2.5 py-2">
          <button
            type="button"
            onClick={markAll}
            disabled={marking}
            className="inline-flex h-9 items-center rounded-md px-3.5 text-[13px] font-medium text-foreground/80 transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50 pointer-coarse:h-11"
          >
            {marking ? "Marking..." : "Mark All as Seen"}
          </button>
          <Link
            href="/inbox"
            onClick={() => setOpen(false)}
            className="inline-flex h-9 items-center rounded-md bg-primary px-4 text-[13px] font-medium text-primary-foreground transition-colors hover:bg-primary/85 pointer-coarse:h-11"
          >
            Open Inbox
          </Link>
        </div>
      </PopoverContent>
    </Popover>
  );
}
