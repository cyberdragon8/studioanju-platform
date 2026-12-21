"use client";

import { createContext, Suspense, use, useContext, type ReactNode } from "react";
import { InboxBell } from "./inbox-bell";

/** The numbers in the side menu and on the bell: new inbox items, and unread project email. */
export type ShellCounts = { inbox: number | null; mail: number };

// The counts arrive from the server as a promise, so the side menu and the page show straight away and the
// numbers fill in when they are ready. Until then no number shows.
const CountsContext = createContext<Promise<ShellCounts> | null>(null);

export function ShellCountsProvider({ counts, children }: { counts: Promise<ShellCounts>; children: ReactNode }) {
  return <CountsContext value={counts}>{children}</CountsContext>;
}

function Read({ render }: { render: (counts: ShellCounts) => ReactNode }) {
  const promise = useContext(CountsContext);
  return promise ? render(use(promise)) : null;
}

/** Draws something from the counts once they arrive, and the fallback (nothing by default) until then. */
export function WithCounts({ render, fallback = null }: { render: (counts: ShellCounts) => ReactNode; fallback?: ReactNode }) {
  return (
    <Suspense fallback={fallback}>
      <Read render={render} />
    </Suspense>
  );
}

/** The Inbox link's number: new items plus unread email. */
export const inboxTotal = (counts: ShellCounts) => (counts.inbox ?? 0) + counts.mail;

/** The notification bell, shown at once and given its number when the counts arrive. */
export function LiveInboxBell({ placement }: { placement: "sidebar" | "topbar" }) {
  return <WithCounts fallback={<InboxBell count={0} placement={placement} />} render={(c) => <InboxBell count={c.inbox ?? 0} placement={placement} />} />;
}
