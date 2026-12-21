import { Plus, Users } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ClientList } from "@/components/clients/client-list";
import { HeadlineFigures, type Headline } from "@/components/section/headline-figures";
import { PageHeader } from "@/components/shell/page-header";
import { EmptyState } from "@/components/ui/panel";
import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { loadClientsOverview } from "@/lib/clients/overview";
import { formatMoney } from "@/lib/pricing/money";
import { todayInBrisbane } from "@/lib/xero/drafts";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/shell/page-skeleton";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Clients" };

const primaryLink = "inline-flex h-10 items-center gap-2 rounded-md bg-primary px-5 font-medium text-primary-foreground shadow-sm transition-colors hover:bg-primary/85 pointer-coarse:h-11";
const whole = (cents: number) => formatMoney(Math.round(cents / 100) * 100);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

async function ClientsPage({ searchParams }: { searchParams: Promise<{ open?: string }> }) {
  const [ctx, { open }] = await Promise.all([requirePermission("projects.manage"), searchParams]);
  // What clients owe is invoice money, so only people who may see costs get it, as on the client page.
  const canSeeMoney = can({ platformRole: ctx.user.platformRole, role: ctx.role }, "projects.view_costs");
  const { rows, figures } = await loadClientsOverview(ctx.studio.id, { canSeeMoney, today: todayInBrisbane() });

  const headline: Headline[] = [
    { label: "Clients", value: String(figures.clients), sub: `${plural(figures.activeClients, "client", "clients")} with a running project` },
    { label: "Active Projects", value: String(figures.activeProjects), sub: "Not yet complete" },
    ...(canSeeMoney
      ? [{ label: "Owed by Clients", value: whole(figures.owedCents), sub: figures.overdueCents ? <span className="font-medium text-clay">{whole(figures.overdueCents)} overdue</span> : "On sent invoices, none overdue" }]
      : []),
    { label: "New This Month", value: String(figures.newThisMonth), sub: "Clients added since the first" },
  ];

  return (
    <>
      <PageHeader title="Clients" intro="Everyone your studio works for." route="/clients">
        <Link href="/clients/new" className={primaryLink}>
          <Plus aria-hidden className="size-4" />
          Add Client
        </Link>
      </PageHeader>
      {rows.length === 0 ? (
        <EmptyState
          icon={Users}
          title="No Clients Yet"
          action={
            <Link href="/clients/new" className={primaryLink}>
              <Plus aria-hidden className="size-4" />
              Add Client
            </Link>
          }
        >
          Add one here, or start a project or sign a lead and the client is added for you.
        </EmptyState>
      ) : (
        <>
          <section className="rise -mt-4 mb-8" aria-label="Client figures">
            <HeadlineFigures items={headline} className={headline.length === 3 ? "lg:grid-cols-3" : undefined} />
          </section>
          <ClientList rows={rows} canSeeMoney={canSeeMoney} initialOpen={open ?? null} />
        </>
      )}
    </>
  );
}

// The screen's shape shows at once, in the side menu's frame, while its data loads.
export default function Page(props: Parameters<typeof ClientsPage>[0]) {
  return (
    <Suspense fallback={<PageSkeleton body="figures-list" />}>
      <ClientsPage {...props} />
    </Suspense>
  );
}
