import { can, type Action, type Actor } from "@/lib/auth/permissions";

// The studio's settings, in the order the Settings tab bar lists them, with who may change each. A person's own
// pages (Security, Notifications) are not here: they live in the account menu. The Web Clipper is in the catalogue.

export type SettingsSectionKey = "team" | "templates" | "branding" | "proposals" | "email" | "suppliers" | "accounting" | "assistant" | "trends";

export const settingsSections: { key: SettingsSectionKey; label: string; href: string; permission: Action }[] = [
  { key: "team", label: "Team", href: "/settings/team", permission: "studio.manage_team" },
  { key: "templates", label: "Project Templates", href: "/settings/project-templates", permission: "studio.manage_team" },
  { key: "branding", label: "Branding", href: "/settings/branding", permission: "studio.manage_branding" },
  { key: "proposals", label: "Proposals", href: "/settings/proposals", permission: "studio.manage_pricing_policy" },
  { key: "email", label: "Email", href: "/settings/email", permission: "projects.manage" },
  { key: "suppliers", label: "Suppliers", href: "/settings/suppliers", permission: "studio.manage_team" },
  { key: "accounting", label: "Accounting", href: "/settings/accounting", permission: "studio.manage_accounting" },
  { key: "assistant", label: "Assistant", href: "/settings/assistant", permission: "studio.manage_team" },
  { key: "trends", label: "Trends", href: "/settings/trends", permission: "studio.manage_team" },
];

/** The settings sections this person may open, in order. Clients get none. */
export function settingsFor(actor: Actor & { role?: string | null }): SettingsSectionKey[] {
  if (actor.role === "client") return [];
  return settingsSections.filter((s) => can(actor, s.permission)).map((s) => s.key);
}
