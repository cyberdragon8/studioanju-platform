import { CircleCheck, CircleX, FilePen, Handshake, Inbox, LayoutDashboard, Plus, Send, Sparkle } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { LeadBoard } from "@/components/leads/lead-board";
import { HeadlineFigures } from "@/components/section/headline-figures";
import { SectionTabs } from "@/components/section/section-tabs";
import { SeeAllLink, TopList } from "@/components/section/top-list";
import { AutoRefresh } from "@/components/shell/auto-refresh";
import { PageHeader } from "@/components/shell/page-header";
import { EmptyState } from "@/components/ui/panel";
import { requirePermission } from "@/lib/auth/session";
import { brisbaneDate } from "@/lib/finance/periods";
import { formatDate } from "@/lib/format";
import { toLeadCard } from "@/lib/leads/cards";
import { leadStatusLabels, pipelineTotals } from "@/lib/leads/pipeline";
import { listLeads } from "@/lib/leads/queries";
import { leadTabHref, leadTabStatus, resolveLeadTab, type LeadTab } from "@/lib/leads/tabs";
import { formatMoney } from "@/lib/pricing/money";
import { todayInBrisbane } from "@/lib/xero/drafts";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/shell/page-skeleton";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Leads" };

const primaryLink = "inline-flex h-10 items-center gap-2 rounded-md bg-primary px-5 font-medium text-primary-foreground shadow-sm transition-colors hover:bg-primary/85 pointer-coarse:h-11";
const TOP = 3;

const stageEmpty: Record<Exclude<LeadTab, "overview" | "all">, string> = {
  new: "No new enquiries. New leads land here.",
  drafted: "No proposals being written.",
  sent: "Nothing waiting on a signature.",
  signed: "No signed leads yet. Signed leads become projects.",
  lost: "Nothing lost.",
};

async function LeadsPage({ searchParams }: { searchParams: Promise<{ view?: string; tab?: string }> }) {
  const [ctx, params] = await Promise.all([requirePermission("projects.manage"), searchParams]);
  const rows = await listLeads(ctx.studio.id);
  const cards = rows.map(toLeadCard);
  const { tab, view } = resolveLeadTab(params.tab, params.view);
  const totals = pipelineTotals(cards.map((c) => ({ status: c.status, budgetCents: c.budgetCents, feeCents: c.feeCents })));
  const waiting = cards.filter((c) => c.proposal && ["sent", "viewed", "expired"].includes(c.proposal.state));
  const monthAgo = new Date().getTime() - 30 * 24 * 60 * 60 * 1000;
  const signedRecently = cards.filter((c) => c.status === "signed" && Date.parse(c.updatedAt) >= monthAgo).length;
  // New this month counts enquiries added since the first of this month, in Brisbane time.
  const monthStart = `${todayInBrisbane().slice(0, 7)}-01`;
  const created = new Map(rows.map((r) => [r.lead.id, brisbaneDate(r.lead.createdAt)]));
  const newThisMonth = cards.filter((c) => (created.get(c.id) ?? "") >= monthStart).length;
  const signed = totals.byStatus.signed.count;
  const lost = totals.byStatus.lost.count;
  const decided = signed + lost;

  const newest = cards.filter((c) => c.status === "new").sort((a, b) => (created.get(b.id) ?? "").localeCompare(created.get(a.id) ?? ""));
  const oldestWaiting = [...waiting].sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
  const recentSigned = cards.filter((c) => c.status === "signed").sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  const stageTabs = (Object.keys(leadTabStatus) as (keyof typeof leadTabStatus)[]).map((key) => ({ key, status: leadTabStatus[key] }));
  const stageIcons = { new: <Sparkle />, drafted: <FilePen />, sent: <Send />, signed: <CircleCheck />, lost: <CircleX /> };

  return (
    <>
      <PageHeader title="Leads" intro="Enquiries before they become projects." route="/leads">
        <Link href="/leads/new" className={primaryLink}>
          <Plus aria-hidden className="size-4" />
          New Lead
        </Link>
      </PageHeader>

      {cards.length ? (
        <>
          <SectionTabs
            label="Leads"
            current={tab}
            className="-mt-6"
            items={[
              { key: "overview", label: "Overview", href: leadTabHref("overview"), icon: <LayoutDashboard /> },
              { key: "all", label: "All Leads", href: leadTabHref("all"), icon: <Inbox />, count: cards.length },
              ...stageTabs.map((s) => ({ key: s.key, label: leadStatusLabels[s.status], href: leadTabHref(s.key), icon: stageIcons[s.key], count: totals.byStatus[s.status].count })),
            ]}
          />
          {waiting.length ? <AutoRefresh seconds={45} /> : null}

          <div className="mt-6">
            {tab === "overview" ? (
              <>
                <section className="rise" aria-label="Lead figures">
                  <HeadlineFigures
                    items={[
                      { label: "New This Month", value: String(newThisMonth), sub: `${totals.open} open leads in all` },
                      { label: "Conversion Rate", value: decided ? `${Math.round((signed * 100) / decided)}%` : "None Yet", sub: decided ? `${signed} signed, ${lost} lost` : "Shows once a lead is signed or lost" },
                      { label: "Pipeline Value", value: formatMoney(totals.openFeeCents), sub: "Design fees proposed to open leads, before GST" },
                      { label: "Proposals Out", value: String(waiting.length), sub: signedRecently ? `${signedRecently} signed in the last 30 days` : "Sent and waiting on a signature" },
                    ]}
                  />
                </section>
                <div className="mt-6 grid items-start gap-6 lg:grid-cols-3">
                  <TopList
                    title="Newest Enquiries"
                    label="Newest enquiries"
                    empty="No new enquiries."
                    more={<SeeAllLink href={leadTabHref("new")} total={newest.length} top={TOP} />}
                    rows={newest.slice(0, TOP).map((c) => ({ id: c.id, href: `/leads/${c.id}`, name: c.clientName, sub: `${c.source}, added ${formatDate(created.get(c.id) ?? "")}`, amount: c.budgetCents ? formatMoney(c.budgetCents) : undefined }))}
                  />
                  <TopList
                    title="Waiting on a Signature"
                    label="Proposals waiting on a signature"
                    empty="Nothing waiting on a signature."
                    more={<SeeAllLink href={leadTabHref("sent")} total={oldestWaiting.length} top={TOP} />}
                    rows={oldestWaiting.slice(0, TOP).map((c) => ({ id: c.id, href: `/leads/${c.id}`, name: c.clientName, sub: c.proposal?.detail, warn: c.proposal?.state === "expired", amount: c.feeCents ? formatMoney(c.feeCents) : undefined }))}
                  />
                  <TopList
                    title="Recently Signed"
                    label="Recently signed leads"
                    empty="No signed leads yet."
                    more={<SeeAllLink href={leadTabHref("signed")} total={recentSigned.length} top={TOP} />}
                    rows={recentSigned.slice(0, TOP).map((c) => ({ id: c.id, href: `/leads/${c.id}`, name: c.clientName, sub: `Signed, updated ${c.updated}`, good: true, amount: c.feeCents ? formatMoney(c.feeCents) : undefined }))}
                  />
                </div>
              </>
            ) : tab === "all" ? (
              <div className="rise">
                <LeadBoard rows={cards} view={view} hrefs={{ board: leadTabHref("all"), list: leadTabHref("all", "list") }} />
              </div>
            ) : (
              <div className="rise">
                <LeadBoard key={tab} rows={cards.filter((c) => c.status === leadTabStatus[tab])} view="list" empty={stageEmpty[tab]} />
              </div>
            )}
          </div>
        </>
      ) : (
        <EmptyState
          icon={Handshake}
          title="No Leads Yet"
          action={
            <Link href="/leads/new" className={primaryLink}>
              <Plus aria-hidden className="size-4" />
              New Lead
            </Link>
          }
        >
          Add an enquiry as a lead, or paste the enquiry email and let AI fill in the details. From the lead you write the interior design agreement and send it to sign.
        </EmptyState>
      )}
    </>
  );
}

// The screen's shape shows at once, in the side menu's frame, while its data loads.
export default function Page(props: Parameters<typeof LeadsPage>[0]) {
  return (
    <Suspense fallback={<PageSkeleton body="board" />}>
      <LeadsPage {...props} />
    </Suspense>
  );
}
