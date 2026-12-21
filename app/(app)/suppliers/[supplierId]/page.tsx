import { ArrowUpRight, Globe, Mail } from "lucide-react";
import { Breadcrumbs } from "@/components/shell/breadcrumbs";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { HelpLink } from "@/components/shell/page-header";
import { Disclosure } from "@/components/suppliers/disclosure";
import { ImportHistory, type HistoryRun } from "@/components/suppliers/import-history";
import { CredentialsForm, ImportSettingsForm, RunControls } from "@/components/suppliers/import-settings";
import { IngestStatus } from "@/components/suppliers/ingest-status";
import { GalleryBackfill } from "@/components/suppliers/gallery-backfill";
import { isActiveRun, runDuration, runResult } from "@/components/suppliers/run-result";
import { Panel } from "@/components/ui/panel";
import { ProblemText, RunStatusText, StatusTag } from "@/components/suppliers/status-text";
import { RulesManager } from "@/components/suppliers/rules-manager";
import { LogoControls } from "@/components/suppliers/logo-controls";
import { SupplierLogo } from "@/components/suppliers/supplier-logo";
import { SupplierForm } from "@/components/suppliers/supplier-form";
import { ScheduleEditor } from "@/components/suppliers/schedule-editor";
import { can } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { countPending } from "@/lib/catalogue/ingest";
import { galleryOverview } from "@/lib/catalogue/gallery-backfill";
import { countSupplierProducts, getCredentialSummary, getScrapeConfig, listRules, listRuns } from "@/lib/catalogue/queries";
import { findSupplier, recordTitle } from "@/lib/metadata/records";
import { formatTimestamp } from "@/lib/format";
import { formatPercent } from "@/lib/pricing/money";
import { describeSchedule, slotFor, WAITING_NOTE } from "@/lib/scraping/schedule";
import { proxyConfigured } from "@/lib/scraping/supplier-fetch";
import { loadSupplierAddresses } from "@/lib/suppliers/address";
import { supplierLocation } from "@/lib/suppliers/location";
import { getSupplierLogo, type SupplierLogoInfo } from "@/lib/suppliers/logo";
import { cn } from "@/lib/utils";
import { tierLabels } from "@/lib/validation/catalogue";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export async function generateMetadata({ params }: { params: Promise<{ supplierId: string }> }): Promise<Metadata> {
  return recordTitle("suppliers.manage", (await params).supplierId, findSupplier, (supplier) => supplier.name, "Supplier");
}

const checksText = { off: "only when you ask", daily: "checks every night", weekly: "checks every week", monthly: "checks every 4 weeks" } as const;

const zone = "Australia/Brisbane";
const timeFormat = new Intl.DateTimeFormat("en-AU", { hour: "numeric", minute: "2-digit", timeZone: zone });
const logTimeFormat = new Intl.DateTimeFormat("en-AU", { hour: "numeric", minute: "2-digit", second: "2-digit", timeZone: zone });
const n = (v: number) => v.toLocaleString("en-AU");

// Where the logo came from, in a few words.
function logoStatus(logo: SupplierLogoInfo | null): string {
  if (!logo) return "No logo yet. It is looked for on their home page when a website is added, or upload one.";
  if (logo.src && logo.source === "manual") return "Uploaded by the studio. Kept until you refresh or upload another.";
  if (logo.src) return `Found on their website${logo.fetchedAt ? ` ${formatTimestamp(logo.fetchedAt)}` : ""}.`;
  return `${logo.error ?? "No logo could be found on their home page."} Their initials are shown instead.`;
}

export default async function SupplierPage({ params }: { params: Promise<{ supplierId: string }> }) {
  const ctx = await requirePermission("suppliers.manage");
  const { supplierId } = await params;
  const supplier = z.uuid().safeParse(supplierId).success ? await findSupplier(ctx.studio.id, supplierId) : null;
  if (!supplier) notFound();
  const [rules, config, credentials, runs, productCount, pending, logo, addresses, gallery] = await Promise.all([
    listRules(ctx.studio.id, supplier.id),
    getScrapeConfig(ctx.studio.id, supplier.id),
    getCredentialSummary(ctx.studio.id, supplier.id),
    listRuns(ctx.studio.id, supplier.id, 12),
    countSupplierProducts(ctx.studio.id, supplier.id),
    countPending(ctx.studio.id, { supplierId: supplier.id }),
    getSupplierLogo(ctx.studio.id, supplier.id),
    // Null until addresses are set up, and then the Address field and Location stay hidden.
    loadSupplierAddresses(ctx.studio.id, [supplier.id]),
    // Null until the gallery migration has run, and then All Pictures stays hidden.
    galleryOverview(ctx.studio.id, supplier.id),
  ]);
  const address = addresses ? (addresses[supplier.id] ?? "") : null;
  // Logos are changed by studio admins. Before logos are set up the header keeps its letter tile.
  const isAdmin = can({ platformRole: ctx.user.platformRole, role: ctx.role }, "studio.manage_team");
  const mark = logo === "unavailable" ? null : { src: logo?.src ?? null, background: logo?.background ?? null };
  const running = runs.some((r) => isActiveRun(r.status));
  const latest = runs[0];
  const canRun = Boolean(config?.startUrls.length);
  const loginNeeded = config?.tier === "browser" && !credentials;
  // When it updates: the time slot is read from its next run time, in Brisbane time.
  const schedule = config?.schedule ?? "off";
  const slot = slotFor(config?.nextRunAt);
  // A run waiting for a place in an update round has nothing wrong with it yet.
  const latestError = latest && !(latest.status === "queued" && latest.error === WAITING_NOTE) ? latest.error : null;

  const domain = supplier.website ? supplier.website.replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/$/, "") : null;
  const lastRunText = latest ? `${runResult[latest.status].label}, ${formatTimestamp(latest.finishedAt ?? latest.startedAt)}` : "Never";
  const facts: { label: string; value: string; href?: string; tone?: "warn" }[] = [
    { label: "Trade Discount", value: `${formatPercent(supplier.defaultDiscountBps)} off` },
    { label: "Lead Time", value: supplier.leadTimeDays == null ? "Not set" : `${supplier.leadTimeDays} days` },
    ...(address != null ? [{ label: "Location", value: address ? supplierLocation(address) : "Not set" }] : []),
    { label: "Products", value: n(productCount), href: `/catalogue?supplier=${supplier.id}` },
    { label: "Last Import", value: lastRunText, tone: latest?.status === "failed" ? "warn" : undefined },
    { label: "Schedule", value: canRun ? describeSchedule(schedule, slot) : "Not set up" },
  ];

  const history: HistoryRun[] = runs.map((run) => ({
    id: run.id,
    date: formatTimestamp(run.startedAt),
    time: timeFormat.format(run.startedAt),
    byHand: run.trigger !== "schedule",
    duration: runDuration(run.startedAt, run.finishedAt),
    status: run.status,
    found: run.productsSeen,
    added: run.productsNew,
    changes: run.pricesChanged,
    error: run.error,
  }));

  const settingsSummary = canRun
    ? `${tierLabels[config!.tier]}, ${checksText[config!.schedule]}, up to ${n(config!.maxProducts)} products`
    : "Not set up yet. Add the pages to start from.";
  const loginSummary = credentials ? `Login saved ${formatTimestamp(credentials.updatedAt)}` : loginNeeded ? "Needed: imports are set to read a signed in trade portal" : "No login saved. Not needed for most suppliers";
  const lastLog = latest?.log.at(-1);

  return (
    <>
      <Breadcrumbs items={[{ label: "Suppliers", href: "/suppliers" }, { label: supplier.name }]} />

      <header className="rise mt-5 rounded-2xl bg-card p-5 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 items-center gap-4">
            {mark?.src ? (
              <SupplierLogo name={supplier.name} mark={mark} size={56} />
            ) : (
              <span aria-hidden className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-clay/12 font-heading text-3xl text-clay">
                {supplier.name.slice(0, 1)}
              </span>
            )}
            <div className="min-w-0">
              <h1 className="truncate text-4xl leading-tight">{supplier.name}</h1>
              <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
                <StatusTag active={supplier.active} />
                {domain ? (
                  <a href={supplier.website!} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 hover:text-foreground">
                    <Globe aria-hidden className="size-3.5" />
                    {domain}
                  </a>
                ) : null}
                {supplier.orderEmail ? (
                  <span className="inline-flex items-center gap-1">
                    <Mail aria-hidden className="size-3.5" />
                    {supplier.orderEmail}
                  </span>
                ) : (
                  <ProblemText>Needs Order Email</ProblemText>
                )}
                {loginNeeded ? <ProblemText>Needs Login</ProblemText> : null}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 text-sm">
            <Link href={`/catalogue?supplier=${supplier.id}`} className="inline-flex h-10 items-center gap-1.5 rounded-md bg-primary px-5 font-medium text-primary-foreground pointer-coarse:h-11">
              View Products
              <span aria-hidden>
                <ArrowUpRight className="size-4" />
              </span>
            </Link>
            <HelpLink route="/suppliers/[supplierId]" />
          </div>
        </div>
        <dl className="mt-5 grid grid-cols-2 gap-px overflow-hidden rounded-xl bg-border/70 ring-1 ring-border/70 sm:grid-cols-3 lg:grid-cols-5">
          {facts.map((f) => (
            <div key={f.label} className="bg-background/60 px-4 py-3">
              <dt className="text-xs text-muted-foreground">{f.label}</dt>
              <dd className={cn("mt-0.5 truncate text-[15px] font-medium", f.tone === "warn" && "text-destructive")}>
                {f.href ? (
                  <Link href={f.href} className="underline-offset-4 hover:underline">
                    {f.value}
                  </Link>
                ) : (
                  f.value
                )}
              </dd>
            </div>
          ))}
        </dl>
      </header>

      <div className="mt-6 grid items-start gap-6 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Panel id="details" className="rise scroll-mt-6" title="Details" bodyClassName="pt-4">
          {isAdmin && mark ? <LogoControls supplierId={supplier.id} name={supplier.name} mark={mark} status={logoStatus(logo as SupplierLogoInfo | null)} hasWebsite={Boolean(supplier.website)} /> : null}
          <SupplierForm
            supplierId={supplier.id}
            withAddress={address != null}
            initial={{
              name: supplier.name,
              website: supplier.website ?? "",
              contactName: supplier.contactName ?? "",
              orderEmail: supplier.orderEmail ?? "",
              phone: supplier.phone ?? "",
              accountNumber: supplier.accountNumber ?? "",
              defaultDiscount: String(supplier.defaultDiscountBps / 100),
              leadTimeDays: supplier.leadTimeDays == null ? "" : String(supplier.leadTimeDays),
              freightNote: supplier.freightNote ?? "",
              address: address ?? "",
              notes: supplier.notes ?? "",
              active: supplier.active,
            }}
          />
        </Panel>

        <Panel
          className="rise"
          title="Product Import"
          description={
            <>
              Keep products and prices up to date from their website, or{" "}
              <Link href={`/catalogue/import?supplier=${supplier.id}`} className="text-foreground underline decoration-brand underline-offset-4">
                import a price list
              </Link>{" "}
              or{" "}
              <Link href={`/catalogue/new?supplier=${supplier.id}`} className="text-foreground underline decoration-brand underline-offset-4">
                add a product by hand
              </Link>
              .
            </>
          }
          bodyClassName="pt-4"
        >
          <RunControls supplierId={supplier.id} running={running} canRun={canRun} />
          <IngestStatus supplierId={supplier.id} initialPending={pending.products} />
          {gallery ? <GalleryBackfill supplierId={supplier.id} overview={gallery} canRun={canRun && !running} /> : null}
          <ScheduleEditor supplierId={supplier.id} schedule={schedule} slot={slot} nextRunAt={config?.nextRunAt ?? null} canEdit={isAdmin} canRun={canRun} />
          {latest ? (
            <section aria-label="Latest import" className="mt-4 rounded-xl bg-background/70 px-4 pt-3.5 ring-1 ring-foreground/[0.06]">
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <p className="text-[13px] text-muted-foreground">
                  Latest import, {formatTimestamp(latest.startedAt)} at {timeFormat.format(latest.startedAt)}
                  {latest.fullRefresh ? ", full refresh" : ", new and changed"}
                </p>
                <span title={runResult[latest.status].text}>
                  <RunStatusText status={latest.status} />
                </span>
              </div>
              <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-1.5 text-sm">
                {[
                  ["Products Checked", latest.productsSeen],
                  ["New", latest.productsNew],
                  ["Changed", latest.productsChanged],
                  ["Unchanged, Skipped", latest.productsUnchanged],
                  ["Price Changes", latest.pricesChanged],
                  ["Possibly Discontinued", latest.discontinued],
                  ["Pages Read", latest.pagesFetched],
                  ...(latest.proxyRequests ? [["Proxy Requests", latest.proxyRequests] as const] : []),
                ].map(([label, value]) => (
                  <div key={label} className="flex items-baseline justify-between gap-3">
                    <dt className="text-muted-foreground">{label}</dt>
                    <dd className="font-medium">{n(Number(value))}</dd>
                  </div>
                ))}
              </dl>
              {latestError ? (
                <p role="alert" className="mt-3 rounded-lg bg-destructive/10 px-3 py-2 text-sm font-medium text-destructive">
                  {latestError}
                </p>
              ) : null}
              {latest.log.length ? (
                <Disclosure className="mt-3" title="Activity Log" summary={lastLog ? `${latest.log.length === 1 ? "1 entry" : `${n(latest.log.length)} entries`}. Latest: ${lastLog.message}` : undefined} open={running}>
                  <ol aria-label="Import activity" className="max-h-60 space-y-1 overflow-y-auto text-sm">
                    {latest.log.map((entry, i) => (
                      <li key={i} className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-2">
                        <span className="tabular-nums text-muted-foreground">{logTimeFormat.format(new Date(entry.at))}</span>
                        <span>{entry.message}</span>
                      </li>
                    ))}
                  </ol>
                </Disclosure>
              ) : (
                <div className="pb-3.5" />
              )}
            </section>
          ) : null}
          {/* Open until the supplier has somewhere to import from, folded away once it does. */}
          <Disclosure className="mt-5" title="Import Settings" summary={settingsSummary} open={!canRun}>
            <ImportSettingsForm
              supplierId={supplier.id}
              proxyAvailable={proxyConfigured()}
              initial={{
                tier: config?.tier ?? "structured",
                startUrls: config?.startUrls.join("\n") ?? supplier.website ?? "",
                schedule: config?.schedule ?? "off",
                useProxy: config?.useProxy ?? false,
                maxProducts: String(config?.maxProducts ?? 500),
              }}
            />
          </Disclosure>
          <Disclosure title="Trade Portal Login" summary={loginSummary} tone={loginNeeded ? "warn" : undefined} className="-mb-2">
            <p className="text-sm text-muted-foreground">
              Only needed when trade prices sit behind a sign in. The login is encrypted, never shown again, and used only to read this supplier&apos;s prices. Save it with the sign in page address, then choose Signed In Trade Portal under How to Read the Site.
            </p>
            <div className="mt-4">
              <CredentialsForm supplierId={supplier.id} savedText={credentials ? `A login was saved on ${formatTimestamp(credentials.updatedAt)}.` : null} />
            </div>
          </Disclosure>
        </Panel>
      </div>

      <Panel className="rise mt-6" title="Trade Discount Rules" description="For brands or categories this supplier discounts differently. Everything else gets the supplier's default discount." bodyClassName="pt-4">
        <RulesManager supplierId={supplier.id} defaultBps={supplier.defaultDiscountBps} rules={rules.map((r) => ({ id: r.id, matchType: r.matchType, matchValue: r.matchValue, discountBps: r.discountBps }))} />
      </Panel>

      {history.length ? (
        <Panel
          flush
          className="rise mt-6 overflow-hidden"
          title="Import History"
          description={history.length === 1 ? "The first import from this supplier's website." : `The last ${history.length} imports from this supplier's website, newest first. Failed imports show what went wrong.`}
        >
          <ImportHistory runs={history} />
        </Panel>
      ) : null}
    </>
  );
}
