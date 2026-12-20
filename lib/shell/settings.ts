import type { Action } from "@/lib/auth/permissions";

// What is in each person's own account menu. Each entry names the permission that opens its page, so the menu only
// offers what a person may open. The studio's own settings are in lib/settings/sections.ts.

export type SettingsLink = { href: string; label: string; text: string; permission: Action };

/** A person's own settings, in the account menu at the foot of the side menu. */
export const accountSettings: SettingsLink[] = [
  { href: "/settings/security", label: "My Security", text: "Passkeys, devices and sign in.", permission: "support.request" },
  { href: "/settings/notifications", label: "Notifications", text: "Which emails you get.", permission: "projects.manage" },
];

export const allowed = (links: SettingsLink[], may: (permission: Action) => boolean) => links.filter((l) => may(l.permission));
