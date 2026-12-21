import { Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { and, asc, count, desc, eq, gte, sum } from "drizzle-orm";
import { HelpLink } from "@/components/shell/page-header";
import { SupplierUpdates } from "@/components/catalogue/supplier-updates";
import { SupplierList, type SupplierRowData } from "@/components/suppliers/supplier-list";
import { runCounts } from "@/components/suppliers/run-result";
import { Panel } from "@/components/ui/panel";
import { requirePermission } from "@/lib/auth/session";
import { pendingBySupplier } from "@/lib/catalogue/ingest";
import { listSuppliers } from "@/lib/catalogue/queries";
import { can } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { pricingRules, products, scrapeConfigs, scrapeRuns, supplierCredentials } from "@/lib/db/schema";
import { formatDateTime, formatTimestamp } from "@/lib/format";
import { proxyConfigured } from "@/lib/scraping/supplier-fetch";
import { loadUpdateStatus } from "@/lib/scraping/updates";
import { loadSupplierLogos } from "@/lib/suppliers/logo";
import { tierLabels } from "@/lib/validation/catalogue";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/shell/page-skeleton";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Suppliers" };

const primaryLink = "inline-flex h-10 items-center gap-2 rounded-md bg-primary px-5 text-sm font-medium text-primary-foreground pointer-coarse:h-11";

// The start of a window of recent days, for this week's figures.
function daysAgo(days: number) {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000);
}

const percent = (bps: number) => String(Math.round(bps) / 100).replace(/\.0+$/, "");

async function SuppliersPage({ searchParams }: { searchParams: Promise<{ open?: string | string[] }> }) {
  const ctx = await requirePermission("suppliers.manage");
  const studioId = ctx.studio.id;
  const { open } = await searchParams;
  // How each supplier's import signs in and fetches is shown to studio admins only.
  const isAdmin = can({ platformRole: ctx.user.platformRole, role: ctx.role }, "studio.manage_team");
  // One window for both weekly figures, so they describe the same seven days.
  const weekAgo = daysAgo(7);
  const [rows, latestRuns, configs, logins, rules, [added], [changes], preparing, logos, updates] = await Promise.all([
    listSuppliers(studioId),
    db
      .selectDistinctOn([scrapeRuns.supplierId], {
        supplierId: scrapeRuns.supplierId,
        status: scrapeRuns.status,
        trigger: scrapeRuns.trigger,
        startedAt: scrapeRuns.startedAt,
        finishedAt: scrapeRuns.finishedAt,
        productsNew: scrapeRuns.productsNew,
        productsChanged: scrapeRuns.productsChanged,
        productsUnchanged: scrapeRuns.productsUnchanged,
        pricesChanged: scrapeRuns.pricesChanged,
        productsSeen: scrapeRuns.productsSeen,
        error: scrapeRuns.error,
      })
      .from(scrapeRuns)
      .where(eq(scrapeRuns.studioId, studioId))
      .orderBy(scrapeRuns.supplierId, desc(scrapeRuns.startedAt)),
    db.select({ supplierId: scrapeConfigs.supplierId, schedule: scrapeConfigs.schedule, startUrls: scrapeConfigs.startUrls, tier: scrapeConfigs.tier, useProxy: scrapeConfigs.useProxy }).from(scrapeConfigs).where(eq(scrapeConfigs.studioId, studioId)),
    db.select({ supplierId: supplierCredentials.supplierId, updatedAt: supplierCredentials.updatedAt }).from(supplierCredentials).where(eq(supplierCredentials.studioId, studioId)),
    // Brand and category discounts, shown when a supplier's row is opened.
    db
      .select({ id: pricingRules.id, supplierId: pricingRules.supplierId, matchType: pricingRules.matchType, matchValue: pricingRules.matchValue, discountBps: pricingRules.discountBps })
      .from(pricingRules)
      .where(eq(pricingRules.studioId, studioId))
      .orderBy(asc(pricingRules.matchType), asc(pricingRules.matchValue)),
    // Products that are new to the catalogue this week, whether imported, from a price list or added by hand.
    // Counted from the catalogue itself, so it can never exceed the products there are.
    db.select({ n: count() }).from(products).where(and(eq(products.studioId, studioId), gte(products.createdAt, weekAgo))),
    db.select({ n: sum(scrapeRuns.pricesChanged) }).from(scrapeRuns).where(and(eq(scrapeRuns.studioId, studioId), gte(scrapeRuns.startedAt, weekAgo))),
    // Products still being prepared for search and look-alikes, per supplier.
    pendingBySupplier(studioId),
    // Each supplier's logo, shown as a small tile before its name. Null until logos are set up.
    loadSupplierLogos(studioId),
    // The latest update round, for Update All Suppliers and its progress. Never stops the list showing.
    loadUpdateStatus(studioId).catch(() => null),
  ]);
  const withLogin = new Set(logins.map((l) => l.supplierId));

  const data: SupplierRowData[] = rows.map(({ supplier, productCount }) => {
    const run = latestRuns.find((r) => r.supplierId === supplier.id);
    const config = configs.find((c) => c.supplierId === supplier.id);
    const running = run && (run.status === "running" || run.status === "queued");
    return {
      id: supplier.id,
      name: supplier.name,
      website: supplier.website,
      orderEmail: supplier.orderEmail,
      contactName: supplier.contactName,
      phone: supplier.phone,
      freightNote: supplier.freightNote,
      rules: rules.filter((r) => r.supplierId === supplier.id).map((r) => ({ id: r.id, matchType: r.matchType, matchValue: r.matchValue, discount: percent(r.discountBps), discountBps: r.discountBps })),
      discount: percent(supplier.defaultDiscountBps),
      discountBps: supplier.defaultDiscountBps,
      leadTimeDays: supplier.leadTimeDays,
      active: supplier.active,
      products: Number(productCount),
      preparing: preparing.get(supplier.id) ?? 0,
      logo: logos ? (logos[supplier.id] ?? { src: null, background: null }) : null,
      schedule: config?.schedule ?? "off",
      canImport: Boolean(config?.startUrls?.length),
      // Set to read a signed in trade portal, with no login saved to read it with.
      loginNeeded: config?.tier === "browser" && !withLogin.has(supplier.id),
      access: isAdmin
        ? (() => {
            const login = logins.find((l) => l.supplierId === supplier.id);
            return {
              loginSaved: Boolean(login),
              loginSavedOn: login ? formatTimestamp(login.updatedAt) : null,
              reads: config?.startUrls?.length ? tierLabels[config.tier] : null,
              useProxy: config?.useProxy ?? false,
              proxyAvailable: proxyConfigured(),
            };
          })()
        : null,
      lastRun: run
        ? {
            status: run.status,
            when: formatTimestamp(run.finishedAt ?? run.startedAt),
            at: formatDateTime(run.startedAt),
            byHand: run.trigger !== "schedule",
            detail: running ? `${run.productsSeen.toLocaleString("en-AU")} read so far` : run.status === "failed" ? (run.error ?? "Nothing could be read") : runCounts(run),
          }
        : null,
    };
  });

  return (
    <>
      <header className="rise mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="min-w-0">
          <p className="eyebrow">Sourcing</p>
          <h1 className="mt-2 text-[2.25rem] leading-none sm:text-[2.6rem]">Suppliers</h1>
          <p className="mt-2.5 max-w-2xl text-[15px] leading-relaxed text-muted-foreground">Trade terms, product imports and order details for each supplier you buy from.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 text-sm">
          {updates ? <SupplierUpdates initial={updates} canManage={isAdmin} variant="compact" /> : null}
          <HelpLink route="/suppliers" />
          <Link href="/suppliers/new" className={primaryLink}>
            <Plus aria-hidden className="size-4" />
            Add Supplier
          </Link>
        </div>
      </header>
      {rows.length === 0 ? (
        <Panel className="rise" title="Add Your First Supplier" description="Record their trade discount, then bring in their products from their website or a price list.">
          <Link href="/suppliers/new" className={primaryLink}>
            Add Supplier
          </Link>
        </Panel>
      ) : (
        <SupplierList rows={data} initialOpen={typeof open === "string" ? open : null} week={{ added: Number(added?.n ?? 0), priceChanges: Number(changes?.n ?? 0) }} />
      )}
    </>
  );
}

// The screen's shape shows at once, in the side menu's frame, while its data loads.
export default function Page(props: Parameters<typeof SuppliersPage>[0]) {
  return (
    <Suspense fallback={<PageSkeleton body="figures-list" compactHeader />}>
      <SuppliersPage {...props} />
    </Suspense>
  );
}
