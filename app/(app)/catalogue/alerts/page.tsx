import { Tag } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Breadcrumbs } from "@/components/shell/breadcrumbs";
import { CatalogueTabs } from "@/components/catalogue/catalogue-tabs";
import { PageHeader } from "@/components/shell/page-header";
import { AlertList } from "@/components/sourcing/alert-list";
import { EmptyState } from "@/components/ui/panel";
import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { toAlertCard } from "@/lib/sourcing/alert-cards";
import { countOpenAlertsForStudio, listAlerts } from "@/lib/sourcing/alerts-server";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Price and Stock Alerts" };

const chip = "inline-flex h-10 items-center rounded-md px-4 text-sm font-medium ring-1 ring-inset ring-foreground/15 transition-colors hover:ring-foreground/35 aria-[current]:bg-foreground aria-[current]:text-background aria-[current]:ring-foreground pointer-coarse:h-11";

export default async function AlertsPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const ctx = await requirePermission("projects.manage");
  const settled = (await searchParams).show === "settled";
  const showCosts = can({ platformRole: ctx.user.platformRole, role: ctx.role }, "projects.view_costs");
  const [found, openCount] = await Promise.all([listAlerts(ctx.studio.id, { status: settled ? "settled" : "open" }), countOpenAlertsForStudio(ctx.studio.id).catch(() => 0)]);
  const alerts = found.map((a) => toAlertCard(a, showCosts));

  return (
    <>
      <Breadcrumbs items={[{ label: "Catalogue", href: "/catalogue" }, { label: "Price and Stock Alerts" }]} />
      <div>
        <PageHeader
          eyebrow="Sourcing"
          title="Price and Stock Alerts"
          intro="When a supplier import changes the price of a product selected on a project, or it goes out of stock or is discontinued, it is listed here until someone deals with it."
          route="/catalogue/alerts"
        />
        <CatalogueTabs current="alerts" alerts={openCount} />
      </div>
      <nav aria-label="Alert status" className="rise mb-8 flex flex-wrap gap-2">
        <Link href="/catalogue/alerts" aria-current={settled ? undefined : "page"} className={chip}>
          Open
        </Link>
        <Link href="/catalogue/alerts?show=settled" aria-current={settled ? "page" : undefined} className={chip}>
          Dealt With
        </Link>
      </nav>
      {alerts.length ? (
        <AlertList alerts={alerts} showProject label={settled ? "Alerts dealt with" : "Open alerts"} />
      ) : (
        <EmptyState icon={Tag} title={settled ? "Nothing Dealt With Yet" : "No Open Alerts"}>
          {settled ? "Alerts you accept, swap or dismiss are kept here." : "Selected products are checked every time a supplier's products are imported. Items already ordered are left alone."}
        </EmptyState>
      )}
    </>
  );
}
