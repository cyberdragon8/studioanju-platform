import type { ReactNode } from "react";
import { SettingsNav } from "@/components/settings/settings-nav";
import { requireContext } from "@/lib/auth/session";
import { settingsFor } from "@/lib/settings/sections";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

// Every settings page sits under one tab bar of the studio's settings: Team, Project Templates, Branding,
// Proposals, Email, Suppliers, Accounting, Assistant and Trends. Each keeps its own address, and the bar marks the one open.
export default async function SettingsLayout({ children }: { children: ReactNode }) {
  const ctx = await requireContext();
  const allowed = settingsFor({ platformRole: ctx.user.platformRole, role: ctx.role });
  return (
    <>
      <SettingsNav allowed={allowed} />
      {children}
    </>
  );
}
