import { ArrowUpRight, CalendarDays, History, Rss, SlidersHorizontal, type LucideIcon } from "lucide-react";
import type { Metadata } from "next";
import { after } from "next/server";
import Link from "next/link";
import type { ReactNode } from "react";
import { smallAction } from "@/components/projects/workspace/ui";
import { SectionTabs } from "@/components/section/section-tabs";
import { SettingsCard, StatusItem, StatusStrip } from "@/components/settings/kit";
import { SettingsGrid, SettingsHeader, SettingsPage } from "@/components/settings/page-parts";
import { BriefCard } from "@/components/trends/brief-card";
import { BriefActions, BriefStatus, MakeBriefButton, Momentum, RefreshWhileMaking, ThemeList, type ThemeView } from "@/components/trends/brief-panel";
import { SourceList, type SourceView } from "@/components/trends/source-list";
import { SourceLogos } from "@/components/trends/source-mark";
import { TrendSettingsForm } from "@/components/trends/trend-settings-form";
import { EmptyState } from "@/components/ui/panel";
import { requirePermission } from "@/lib/auth/session";
import type { SignalGroup, ThemeEvidence } from "@/lib/db/schema/trends";
import { formatDateTime } from "@/lib/format";
import { resolveTab, tabHref } from "@/lib/section/tabs";
import { costText, TYPICAL_BRIEF_USD } from "@/lib/trends/cost";
import { momentumTable } from "@/lib/trends/history";
import { ensureSources, evidenceDetails, getTrendSettings, listBriefs, listSources, themesOf } from "@/lib/trends/queries";
import { trendsReady } from "@/lib/trends/ready";
import { fetchSourceLogos, loadSourceLogos, type SourceLogoIndex } from "@/lib/trends/source-logo";
import { activeBrief, monthLabel, monthOf, strengthLabels, STRENGTH_CAP, themeKindLabels } from "@/lib/trends/rules";
import { describeCounts } from "@/lib/trends/signal-counts";
import { isSeedKey } from "@/lib/trends/sources";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Trends" };

const tabs = ["month", "sources", "history", "use"] as const;
type Tab = (typeof tabs)[number];
const tabLabels: Record<Tab, { label: string; icon: LucideIcon }> = {
  month: { label: "This Month", icon: CalendarDays },
  sources: { label: "Sources", icon: Rss },
  history: { label: "History", icon: History },
  use: { label: "How It Is Used", icon: SlidersHorizontal },
};

const intro = "Keep up with interior design trends month by month, and choose whether they may gently guide product and finish picks.";

function SignalLines({ label, group }: { label: string; group: SignalGroup }) {
  const parts = [group.styles.length ? `Styles: ${describeCounts(group.styles.slice(0, 4))}` : null, group.materials.length ? `Materials: ${describeCounts(group.materials.slice(0, 4))}` : null, group.colours.length ? `Colours: ${describeCounts(group.colours.slice(0, 4))}` : null].filter(Boolean);
  return (
    <div className="grid min-w-0 gap-0.5 border-t border-border/60 pt-3">
      <p className="flex items-baseline justify-between gap-3 text-sm font-medium">
        <span className="min-w-0">{label}</span>
        <span className="shrink-0 text-[13px] font-normal text-muted-foreground">{group.total}</span>
      </p>
      <p className="text-[13px] leading-relaxed break-words text-muted-foreground">{parts.length ? parts.join(". ") : "Nothing in the last 60 days."}</p>
    </div>
  );
}

const upperFirst = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** The two columns of the This Month and Sources tabs: the main card, and a side column that never gets squeezed. */
const twoColumns = "grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(17rem,20rem)]";

export default async function TrendsSettingsPage({ searchParams }: { searchParams: Promise<{ tab?: string; brief?: string }> }) {
  const [ctx, params] = await Promise.all([requirePermission("studio.manage_team"), searchParams]);
  const tab = resolveTab(params.tab, tabs);
  const header = <SettingsHeader title="Trends" intro={intro} route="/settings/trends" />;

  if (!(await trendsReady())) {
    return (
      <SettingsPage>
        {header}
        <SettingsGrid>
          <SettingsCard title="Not Ready Yet" line="Trends needs a database update before it can be used." status={{ tone: "waiting", text: "Not Set Up" }} guide="trends.not-ready">
            <p className="text-sm leading-relaxed text-muted-foreground">Everything else works as usual. Trends is off by default, so nothing changes in your schemes, suggestions or costs until a studio admin turns it on here.</p>
          </SettingsCard>
        </SettingsGrid>
      </SettingsPage>
    );
  }

  const studioId = ctx.studio.id;
  await ensureSources(studioId);
  // Any source without a logo yet has its site icon looked for once the page has been sent, never holding it up.
  // Each site is asked at most once a month (lib/trends/source-logo.ts), and nothing happens before the migration.
  after(() => fetchSourceLogos(studioId));
  const [settings, briefs, logos] = await Promise.all([getTrendSettings(studioId), listBriefs(studioId), tab === "month" || tab === "sources" ? loadSourceLogos(studioId) : Promise.resolve<SourceLogoIndex>({ logos: {}, ids: {} })]);
  const active = activeBrief(briefs);
  const thisMonth = monthOf(new Date());

  const tabBar = (
    <SectionTabs
      label="Trends settings"
      current={tab}
      sticky={false}
      className="mb-6"
      items={tabs.map((key) => {
        const { label, icon: Icon } = tabLabels[key];
        return { key, label, href: tabHref("/settings/trends", key, tabs), icon: <Icon /> };
      })}
    />
  );

  const strip = (
    <StatusStrip label="Trends at a glance">
      <StatusItem label="Monthly Briefs" state={settings.collect ? "On" : "Off"} tone={settings.collect ? "good" : "attention"} />
      <StatusItem label="Products" state={settings.useProducts ? "Uses Trends" : "Off"} tone={settings.useProducts ? "good" : "attention"} />
      <StatusItem label="Finishes" state={settings.useFinishes ? "Uses Trends" : "Off"} tone={settings.useFinishes ? "good" : "attention"} />
      <StatusItem label="Approved Brief" state={active ? monthLabel(active.month) : "None Yet"} tone={active ? "good" : "attention"} />
    </StatusStrip>
  );

  let body: ReactNode = null;

  if (tab === "month") {
    const asked = params.brief ? briefs.find((b) => b.id === params.brief) : null;
    const brief = asked ?? briefs[0] ?? null;
    const themes = brief ? await themesOf(studioId, [brief.id]) : [];
    // Each cited article's source id (so its stored logo shows) and date. Briefs made before these were kept have
    // only the source's name, so they are read from the collected item, then from the source's name.
    const details = await evidenceDetails(studioId, themes.flatMap((t) => t.evidence.items.map((i) => i.url ?? "")));
    const withDetails = (evidence: ThemeEvidence): ThemeEvidence => ({
      ...evidence,
      items: evidence.items.map((i) => {
        const found = i.url ? details.get(i.url) : undefined;
        return { ...i, sourceId: i.sourceId ?? found?.sourceId ?? logos.ids[i.source.trim().toLowerCase()] ?? null, date: i.date ?? found?.date ?? null };
      }),
    });
    const views: ThemeView[] = themes.map((t) => ({ id: t.id, kind: t.kind, name: t.name, description: t.description, colourHex: t.colourHex, momentum: t.momentum, confidence: t.confidence, evidence: withDetails(t.evidence), attributes: t.attributes, edited: t.edited }));
    const making = briefs.some((b) => b.status === "making");
    body = (
      <div className={twoColumns}>
        <div className="grid min-w-0 gap-6">
          <RefreshWhileMaking active={making} />
          {!brief ? (
            <EmptyState title="No Brief Yet" action={<MakeBriefButton primary />}>
              <p className="max-w-xl text-sm leading-relaxed text-muted-foreground">Make the first brief now, or switch on Collect Monthly Trend Briefs under How It Is Used. A brief is a draft until you approve it, and nothing else changes until you also switch on its use.</p>
            </EmptyState>
          ) : (
            <BriefCard
              title={`Trend Brief, ${monthLabel(brief.month)}`}
              status={<BriefStatus status={brief.status} />}
              line={
                brief.status === "approved"
                  ? `Approved${brief.approvedByName ? ` by ${brief.approvedByName}` : ""}${brief.approvedAt ? ` on ${formatDateTime(brief.approvedAt)}` : ""}.${active?.id === brief.id ? " This is the brief that can guide selection." : " A newer approved brief is the one in use."}`
                  : brief.status === "draft"
                    ? "Review the themes, change or remove any, then approve it. Only the latest approved brief can guide selection."
                    : brief.status === "making"
                      ? `${brief.progress ?? "Being made"}. This takes a minute or two.`
                      : (brief.error ?? "This brief could not be made.")
              }
              action={<BriefActions briefId={brief.id} status={brief.status} themes={views.length} />}
            >
              {brief.summary ? <p className="mb-5 max-w-3xl text-[15px] leading-relaxed">{brief.summary}</p> : null}
              {views.length ? (
                <div className={brief.summary ? "border-t border-border/60 pt-4" : undefined}>
                  <ThemeList briefId={brief.id} themes={views} editable={brief.status === "draft"} />
                </div>
              ) : brief.status === "draft" ? (
                <ThemeList briefId={brief.id} themes={[]} editable />
              ) : null}
            </BriefCard>
          )}
        </div>
        <div className="grid min-w-0 gap-6">
          <SettingsCard title="Make a Brief" line={brief && brief.month === thisMonth && brief.status !== "failed" ? "Make it again to start this month's draft afresh. An approved brief is kept." : "Read the feeds now and draft this month's themes."}>
            <div className="grid gap-3">
              <MakeBriefButton className="w-full" />
              <dl className="grid gap-1 text-[13px] leading-5">
                <div className="flex items-baseline justify-between gap-3">
                  <dt className="text-muted-foreground">Each Brief</dt>
                  <dd className="font-medium">{upperFirst(costText(TYPICAL_BRIEF_USD))}</dd>
                </div>
                {brief?.estimatedCostUsd != null ? (
                  <div className="flex items-baseline justify-between gap-3">
                    <dt className="text-muted-foreground">This One</dt>
                    <dd className="text-right font-medium">{upperFirst(costText(brief.costUsd ?? brief.estimatedCostUsd))}</dd>
                  </div>
                ) : null}
                <div className="flex items-baseline justify-between gap-3">
                  <dt className="text-muted-foreground">Reading the Feeds</dt>
                  <dd className="font-medium">Free</dd>
                </div>
              </dl>
            </div>
          </SettingsCard>
          {brief?.signals ? (
            <SettingsCard title="Your Own Signals" line="From your studio's records in the 60 days before this brief." explain={<p>New catalogue arrivals are read from each product&apos;s profile. Picks are options your designers selected. Saves are inspiration they added. Pins come from Pinterest boards linked to your projects. A change such as up 1.6 times compares with the six months before.</p>}>
              <div className="grid min-w-0 gap-3">
                <p className="text-[13px] leading-5 break-words text-muted-foreground">
                  {brief.signals.feedItems} headlines from {brief.signals.sources} {brief.signals.sources === 1 ? "source" : "sources"}, {brief.signals.notes} {brief.signals.notes === 1 ? "note" : "notes"}, {brief.signals.forecasts} {brief.signals.forecasts === 1 ? "forecast" : "forecasts"}.
                </p>
                <SignalLines label="New in Your Catalogue" group={brief.signals.catalogue} />
                <SignalLines label="Your Designers' Picks" group={brief.signals.chosen} />
                <SignalLines label="Saved as Inspiration" group={brief.signals.inspiration} />
                <SignalLines label="Synced Pinterest Pins" group={brief.signals.pinterest} />
              </div>
            </SettingsCard>
          ) : null}
        </div>
      </div>
    );
  }

  if (tab === "sources") {
    const sources = await listSources(studioId);
    const views: SourceView[] = sources.map((s) => ({
      id: s.id,
      name: s.name,
      region: s.region,
      kind: s.kind,
      website: s.website,
      hasFeed: Boolean(s.feedUrl),
      enabled: s.enabled,
      notes: s.notes,
      own: !isSeedKey(s.key),
      items: s.items,
      forecasts: s.forecasts,
      lastCollected: s.lastCollectedAt ? formatDateTime(s.lastCollectedAt) : null,
      lastError: s.lastError,
      lastNote: s.lastNote?.text ?? null,
    }));
    const feeds = sources.filter((s) => s.feedUrl && s.enabled).length;
    body = (
      <div className={twoColumns}>
        <SettingsCard title="Sources" className="min-w-0" line={`${feeds} official ${feeds === 1 ? "feed is" : "feeds are"} switched on. Reference links are followed by notes and forecasts you add.`}>
          <SourceList sources={views} />
        </SettingsCard>
        <SettingsCard
          title="What Is Collected"
          line="Only what each publisher offers in its own feed."
          explain={
            <div className="grid gap-2">
              <p>Each month the official RSS or Atom feed of every switched on source is read. From each item only five things are kept: the headline, the link, the date, the source and the short summary the feed itself gives.</p>
              <p>Articles are never copied, websites are never scraped, and no article pictures are stored. Each site&apos;s robots.txt is read first and followed. A site that says no is skipped.</p>
              <p>One small logo per source is stored: the site icon its home page names, read once and kept here. Nothing else is taken from its site. Your screens show our stored copy, never a picture from the publisher. A source with no logo shows its initials.</p>
              <p>A forecast you upload is read once into a short note of its palettes and colours. The file is not kept.</p>
            </div>
          }
        />
      </div>
    );
  }

  if (tab === "history") {
    const shown = briefs.filter((b) => b.status === "approved" || b.status === "draft");
    const themes = await themesOf(studioId, shown.slice(0, 18).map((b) => b.id));
    const ordered = [...shown].sort((a, b) => b.month.localeCompare(a.month) || Number(b.status === "approved") - Number(a.status === "approved") || b.createdAt.getTime() - a.createdAt.getTime());
    const table = momentumTable(ordered.map((b) => ({ id: b.id, month: b.month, themes: themes.filter((t) => t.briefId === b.id) })));
    body = (
      <div className="grid gap-6">
        <SettingsCard title="Momentum Across Months" line="Each theme, and how it moved in each month's brief. An approved brief is shown for a month when there is one." guide="trends.history">
          {table.rows.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[36rem] text-sm">
                <caption className="sr-only">Theme momentum by month</caption>
                <thead>
                  <tr className="border-b border-border text-left text-muted-foreground">
                    <th scope="col" className="py-2 pr-4 font-medium">
                      Theme
                    </th>
                    {table.months.map((m) => (
                      <th key={m} scope="col" className="py-2 pr-4 font-medium whitespace-nowrap">
                        {monthLabel(m)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {table.rows.map((row) => (
                    <tr key={row.name} className="border-b border-border/60">
                      <th scope="row" className="py-2 pr-4 text-left font-medium">
                        {row.name}
                        <span className="block text-[12px] font-normal text-muted-foreground">{themeKindLabels[row.kind]}</span>
                      </th>
                      {row.cells.map((cell, i) => (
                        <td key={i} className="py-2 pr-4">
                          {cell ? <Momentum momentum={cell.momentum} /> : <span className="text-[13px] text-muted-foreground">Not Seen</span>}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">No briefs yet. Momentum shows here once there are two or more months to compare.</p>
          )}
        </SettingsCard>
        <SettingsCard title="Past Briefs" line="Every brief, newest first. Open one to read it.">
          {briefs.length ? (
            <ul className="divide-y divide-border/60">
              {briefs.map((b) => {
                return (
                  <li key={b.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 py-2.5">
                    <div className="min-w-0">
                      <p className="text-sm font-medium">{monthLabel(b.month)}</p>
                      <p className="text-[13px] text-muted-foreground">
                        {b.themes} {b.themes === 1 ? "theme" : "themes"}, made {formatDateTime(b.createdAt)}
                        {b.madeByName ? ` by ${b.madeByName}` : " by the monthly job"}
                        {b.approvedByName ? `, approved by ${b.approvedByName}` : ""}
                      </p>
                    </div>
                    <span className="flex items-center gap-3">
                      <BriefStatus status={b.status} />
                      <Link href={`/settings/trends?brief=${b.id}`} className={smallAction} aria-label={`Open the ${monthLabel(b.month)} brief`}>
                        <ArrowUpRight aria-hidden />
                        Open
                      </Link>
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">No briefs yet.</p>
          )}
        </SettingsCard>
      </div>
    );
  }

  if (tab === "use") {
    body = (
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <SettingsCard title="How It Is Used" line="Every switch is off until you turn it on." guide="trends.switches" status={settings.useProducts || settings.useFinishes ? { tone: "good", text: "In Use" } : { tone: "neutral", text: "Off" }}>
          <TrendSettingsForm initial={settings} />
        </SettingsCard>
        <div className="grid gap-6">
          <SettingsCard
            title="What Changes When It Is On"
            line="A small nudge, never a new rule."
            explain={
              <div className="grid gap-2">
                <p>Only the latest approved brief is used. Each product or finish is compared with its themes, by look and by its materials, colours and styles, and rising themes count most.</p>
                <p>
                  The trend part of a score is capped at {Math.round(STRENGTH_CAP.subtle * 100)}% ({strengthLabels.subtle}), {Math.round(STRENGTH_CAP.balanced * 100)}% ({strengthLabels.balanced}) or {Math.round(STRENGTH_CAP.strong * 100)}% ({strengthLabels.strong}), so the brief, inspiration, fit, budget and filters always lead. A trend never adds a product that does not fit the filters, the room or the budget.
                </p>
                <p>A pick that leans to a theme shows a small On Trend chip on your studio&apos;s screens. Clients never see trends.</p>
              </div>
            }
          />
          <SettingsCard title="For One Project" line="On any project's Details page, choose Studio Default, On or Off. Some clients want timeless rather than trendy." />
        </div>
      </div>
    );
  }

  return (
    <SettingsPage>
      {header}
      <div className="mb-6">{strip}</div>
      {tabBar}
      <SourceLogos logos={logos}>{body}</SourceLogos>
    </SettingsPage>
  );
}
