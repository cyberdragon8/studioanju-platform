"use client";

import Link from "next/link";
import type { KeyboardEvent } from "react";
import { inboxTabs, type InboxTab } from "@/lib/inbox/redirects";
import { cn } from "@/lib/utils";

// Left and Right arrows move between the tabs, and Home and End go to the first and last.
function onKey(e: KeyboardEvent<HTMLElement>) {
  if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
  const links = [...e.currentTarget.querySelectorAll<HTMLAnchorElement>("a")];
  const at = links.indexOf(document.activeElement as HTMLAnchorElement);
  if (at < 0) return;
  e.preventDefault();
  const next = e.key === "Home" ? 0 : e.key === "End" ? links.length - 1 : (at + (e.key === "ArrowRight" ? 1 : -1) + links.length) % links.length;
  links[next]?.focus();
}

/** The three parts of the Inbox: what needs you, everything that happened, and project email. */
export function InboxTabs({ active, counts }: { active: InboxTab; counts?: Partial<Record<InboxTab, number>> }) {
  return (
    <nav aria-label="Inbox" data-guide="inbox.tabs" onKeyDown={onKey} className="rise -mt-6 mb-8 inline-flex max-w-full overflow-x-auto rounded-lg bg-muted p-1 text-sm">
      {inboxTabs.map((tab) => {
        const on = tab.key === active;
        const count = counts?.[tab.key];
        return (
          <Link
            key={tab.key}
            href={tab.href}
            data-guide={`inbox.tab-${tab.key}`}
            aria-current={on ? "page" : undefined}
            className={cn("inline-flex h-11 shrink-0 items-center gap-2 rounded-md px-4 font-medium transition-colors pointer-fine:h-9", on ? "bg-card text-foreground shadow-[var(--shadow-soft)]" : "text-muted-foreground hover:text-foreground")}
          >
            {tab.label}
            {count ? (
              <span className={cn("text-xs tabular-nums", on ? "text-muted-foreground" : "text-muted-foreground/80")}>
                {count > 99 ? "99+" : count}
                <span className="sr-only"> items</span>
              </span>
            ) : null}
          </Link>
        );
      })}
    </nav>
  );
}
