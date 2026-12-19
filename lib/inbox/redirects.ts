// Mail became the Email tab of the Inbox. Old addresses (bookmarks, links in emails, the daily mail digest) still
// work: each /mail address is sent to the same place under /inbox/email, with its query kept. Pure, so it is tested.

export const EMAIL_BASE = "/inbox/email";

/** Where an old /mail address now lives, or null when the path is not under /mail. */
export function inboxPathForMail(pathname: string, search = ""): string | null {
  if (pathname !== "/mail" && !pathname.startsWith("/mail/")) return null;
  const rest = pathname.slice("/mail".length).replace(/\/+$/, "");
  // Trade Contacts is the only page that lived below Mail. Anything else goes to the Email tab itself.
  const path = rest === "/contacts" ? `${EMAIL_BASE}/contacts` : EMAIL_BASE;
  return `${path}${search && search !== "?" ? (search.startsWith("?") ? search : `?${search}`) : ""}`;
}

export const inboxTabs = [
  { key: "needs", label: "Needs You", href: "/inbox" },
  { key: "activity", label: "Activity", href: "/inbox/activity" },
  { key: "email", label: "Email", href: EMAIL_BASE },
] as const;

export type InboxTab = (typeof inboxTabs)[number]["key"];
