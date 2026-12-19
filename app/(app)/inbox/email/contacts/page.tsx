import { HardHat } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ProjectCode } from "@/components/mail/project-code";
import { TradeForm, TradeRowActions } from "@/components/mail/trade-forms";
import { Breadcrumbs } from "@/components/shell/breadcrumbs";
import { PageHeader } from "@/components/shell/page-header";
import { EmptyState, Panel, PanelList, PanelRow, Pill } from "@/components/ui/panel";
import { requirePermission } from "@/lib/auth/session";
import { tradeTypes } from "@/lib/mail/labels";
import { listTrades, tradeProjects } from "@/lib/mail/queries";
import { formatAuPhone } from "@/lib/validation/common";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Trade Contacts" };

export default async function TradeContactsPage() {
  const ctx = await requirePermission("projects.manage");
  const trades = await listTrades(ctx.studio.id);
  const links = await tradeProjects(ctx.studio.id, trades.map((t) => t.id));

  return (
    <>
      <Breadcrumbs items={[{ label: "Inbox", href: "/inbox" }, { label: "Email", href: "/inbox/email" }, { label: "Trade Contacts" }]} />
      <PageHeader title="Trade Contacts" intro="Builders, electricians, painters and everyone else on site. Add them here, put them on projects, and email them from the Email tab of the Inbox." route="/inbox/email/contacts" />

      <div className="grid gap-8">
        <Panel className="rise" title="Add a Trade Contact" description="Once they are on a project, their emails file there on their own.">
          <TradeForm />
        </Panel>

        {trades.length ? (
          <Panel className="rise" title="Your Trades" flush>
            <PanelList label="Trade contacts">
              {trades.map((t) => {
                const on = links.filter((l) => l.contactId === t.id);
                return (
                  <PanelRow key={t.id} className="items-start">
                    <div className="grid min-w-0 gap-1">
                      <p className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{t.name}</span>
                        {t.company ? <span className="text-muted-foreground">{t.company}</span> : null}
                        <Pill tone="olive">{t.tradeType}</Pill>
                        {t.bouncedAt ? <Pill tone="warn">Email Bounced</Pill> : null}
                      </p>
                      <p className="text-sm text-muted-foreground">{[t.email, formatAuPhone(t.phone)].filter(Boolean).join(", ") || "No email or phone yet"}</p>
                      {t.bounceReason ? <p className="text-sm text-destructive">{t.bounceReason}</p> : null}
                      {on.length ? (
                        <p className="flex flex-wrap items-center gap-1.5 text-sm">
                          {on.map((l) => (
                            <Link key={l.projectId} href={`/projects/${l.projectId}/mail`} className="inline-flex items-center gap-1.5 underline-offset-4 hover:underline">
                              <ProjectCode code={l.code} />
                              {l.name}
                            </Link>
                          ))}
                        </p>
                      ) : null}
                    </div>
                    <TradeRowActions contactId={t.id} initial={{ name: t.name, company: t.company ?? "", tradeType: (tradeTypes as readonly string[]).includes(t.tradeType) ? (t.tradeType as (typeof tradeTypes)[number]) : "Other", email: t.email ?? "", phone: t.phone ?? "", notes: t.notes ?? "" }} />
                  </PanelRow>
                );
              })}
            </PanelList>
          </Panel>
        ) : (
          <EmptyState icon={HardHat} title="No Trade Contacts Yet" className="rise">
            Add the trades you work with, then put them on projects from each project&apos;s Mail page.
          </EmptyState>
        )}
      </div>
    </>
  );
}
