import type { Metadata } from "next";
import { eq } from "drizzle-orm";
import { SettingsCard } from "@/components/settings/kit";
import { SettingsGrid, SettingsHeader, SettingsPage } from "@/components/settings/page-parts";
import { requirePermission } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { memberships, users } from "@/lib/db/schema";
import { loadSummaryChoice } from "@/lib/scraping/round-notice-server";
import { SummaryRecipientsForm } from "./recipients-form";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Supplier Settings" };

// Who gets the summary when a supplier update finishes, in their inbox and by email. Studio admins only.
export default async function SupplierSettingsPage() {
  const ctx = await requirePermission("studio.manage_team");
  const [team, choice] = await Promise.all([
    db
      .select({ userId: memberships.userId, role: memberships.role, name: users.name, email: users.email })
      .from(memberships)
      .innerJoin(users, eq(memberships.userId, users.id))
      .where(eq(memberships.studioId, ctx.studio.id)),
    loadSummaryChoice(ctx.studio.id),
  ]);
  const people = team
    .filter((m) => m.role !== "client")
    .map((m) => ({ id: m.userId, name: m.name, email: m.email, admin: m.role === "studio_admin" }))
    .sort((a, b) => Number(b.admin) - Number(a.admin) || a.name.localeCompare(b.name, "en-AU"));

  return (
    <SettingsPage>
      <SettingsHeader title="Suppliers" intro="Settings for supplier updates. Each supplier's own import settings are on its page." route="/settings/suppliers" />
      <SettingsGrid>
        <SettingsCard
          title="Supplier Update Summary Goes To"
          line="When an update finishes, these people get a note in their inbox and an email."
          guide="settings.supplier-summary"
          status={choice.available ? { tone: "good", text: choice.chosen ? "Chosen" : "Every Studio Admin" } : { tone: "attention", text: "Not Ready" }}
          explain={
            <p>
              The summary lists what changed for each supplier, price changes on products in your projects, and any supplier that failed. Until you choose, every studio admin gets it. When someone presses Update All Suppliers, they get that summary too.
            </p>
          }
        >
          {choice.available ? <SummaryRecipientsForm people={people} chosen={choice.chosen} /> : <p className="text-sm text-muted-foreground">This setting is not ready yet. Every studio admin gets the summary for now.</p>}
        </SettingsCard>
      </SettingsGrid>
    </SettingsPage>
  );
}
