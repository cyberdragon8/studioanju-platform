import { Inbox } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { InboxEntry } from "@/components/inbox/inbox-entry";
import { inboxAccents, inboxIcons } from "@/components/inbox/inbox-item";
import { InboxTabs } from "@/components/inbox/inbox-tabs";
import { MarkSeenButton } from "@/components/inbox/mark-seen-button";
import { PageHeader } from "@/components/shell/page-header";
import { EmptyState } from "@/components/ui/panel";
import { requirePermission } from "@/lib/auth/session";
import { inboxFeed } from "@/lib/inbox/feed";
import { filterItems, foldRepeats, groupByWhen, inboxFilters, isFilterKey, isUnread, whenLabel } from "@/lib/inbox/group";
import { accentSoft, accentText } from "@/lib/ui/accents";
import { cn } from "@/lib/utils";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Inbox Activity" };

const sideLink = "flex h-9 items-center justify-between gap-3 rounded-md px-3 text-[14px] transition-colors pointer-coarse:h-11";

// The Activity tab: everything across the studio's projects, newest first, with filters and Mark All as Seen.
export default async function InboxActivityPage({ searchParams }: { searchParams: Promise<{ type?: string; project?: string }> }) {
  const ctx = await requirePermission("projects.manage");
  const [feed, { type, project }] = await Promise.all([inboxFeed(ctx, { limit: 200 }), searchParams]);
  const active = isFilterKey(type) ? type : null;
  const projectNames = [...new Set(feed.items.map((i) => i.projectName))].sort((a, b) => a.localeCompare(b));
  const activeProject = typeof project === "string" && projectNames.includes(project) ? project : null;
  const inProject = activeProject ? feed.items.filter((i) => i.projectName === activeProject) : feed.items;
  const shown = filterItems(inProject, active);
  const now = new Date();
  const groups = groupByWhen(shown, now);
  const filters = inboxFilters.map((f) => ({ ...f, count: filterItems(inProject, f.key).length })).filter((f) => f.count > 0 || f.key === active);
  const href = (next: { type?: string | null; project?: string | null }) => {
    const q = new URLSearchParams();
    const t = next.type === undefined ? active : next.type;
    const p = next.project === undefined ? activeProject : next.project;
    if (t) q.set("type", t);
    if (p) q.set("project", p);
    const s = q.toString();
    return s ? `/inbox/activity?${s}` : "/inbox/activity";
  };
  const unreadShown = shown.filter((i) => isUnread(i, feed.seenAt)).length;
  const problems = shown.filter((i) => i.problem).length;

  return (
    <>
      <PageHeader title="Inbox" intro="Everything that has happened across your projects, newest first." route="/inbox/activity">
        <MarkSeenButton disabled={feed.unreadCount === 0} />
      </PageHeader>
      <InboxTabs active="activity" counts={{ activity: feed.unreadCount }} />

      <div className="rise -mt-4 mb-6 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
        <p aria-live="polite" className="text-muted-foreground">
          {feed.unreadCount > 0 ? `${feed.unreadCount} new since you last marked the inbox as seen.` : "Nothing new since you last marked the inbox as seen."}
        </p>
        {problems ? <p className="font-medium text-destructive">{problems === 1 ? "1 needs attention" : `${problems} need attention`}</p> : null}
      </div>

      {feed.items.length ? (
        <div className="grid items-start gap-6 lg:grid-cols-[15rem_minmax(0,1fr)]">
          <aside data-guide="inbox.filters" className="rise grid gap-5 lg:sticky lg:top-6">
            <nav aria-label="Filter by type" className="rounded-2xl bg-card p-2 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
              <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">Show</p>
              <Link href={href({ type: null })} aria-current={active ? undefined : "page"} className={cn(sideLink, active ? "text-foreground/80 hover:bg-muted" : "bg-foreground text-background")}>
                All <span className={cn("text-xs tabular-nums", active ? "text-muted-foreground" : "text-background/70")}>{inProject.length}</span>
              </Link>
              {filters.map((f) => {
                const on = f.key === active;
                const Icon = inboxIcons[f.kinds[0]];
                const accent = inboxAccents[f.kinds[0]];
                return (
                  <Link key={f.key} href={href({ type: f.key })} aria-current={on ? "page" : undefined} className={cn(sideLink, on ? "bg-foreground text-background" : "text-foreground/80 hover:bg-muted")}>
                    {f.label}{" "}
                    <span className="flex items-center gap-2">
                      <span className={cn("text-xs tabular-nums", on ? "text-background/70" : "text-muted-foreground")}>{f.count}</span>
                      <span aria-hidden className={cn("flex size-6 items-center justify-center rounded-md", on ? "bg-background/15" : accentSoft[accent])}>
                        <Icon className="size-3.5" strokeWidth={1.8} />
                      </span>
                    </span>
                  </Link>
                );
              })}
            </nav>
            {projectNames.length > 1 ? (
              <nav aria-label="Filter by project" className="rounded-2xl bg-card p-2 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
                <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">Projects</p>
                <Link href={href({ project: null })} aria-current={activeProject ? undefined : "page"} className={cn(sideLink, activeProject ? "text-foreground/80 hover:bg-muted" : "bg-muted font-medium")}>
                  Every Project
                </Link>
                {projectNames.map((name) => (
                  <Link key={name} href={href({ project: name })} aria-current={name === activeProject ? "page" : undefined} className={cn(sideLink, name === activeProject ? "bg-muted font-medium" : "text-foreground/80 hover:bg-muted")}>
                    <span className="truncate">{name}</span>
                    <span className="text-xs tabular-nums text-muted-foreground">{feed.items.filter((i) => i.projectName === name).length}</span>
                  </Link>
                ))}
              </nav>
            ) : null}
          </aside>

          <div data-guide="inbox.list" className="min-w-0">
            {groups.length ? (
              <div className="grid gap-6">
                {groups.map((group, i) => (
                  <section key={group.label} aria-label={`${group.label} items`} className="rise overflow-hidden rounded-2xl bg-card shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]" style={{ animationDelay: `${i * 60}ms` }}>
                    <header className="flex items-baseline justify-between gap-4 border-b border-border/60 px-5 py-3 sm:px-6">
                      <h2 className="font-heading text-[1.35rem] leading-none">{group.label}</h2>
                      <span className="text-xs text-muted-foreground">
                        {group.items.length} {group.items.length === 1 ? "item" : "items"}
                        {i === 0 && unreadShown ? <span className={cn("ml-2 font-semibold", accentText.clay)}>{unreadShown} new</span> : null}
                      </span>
                    </header>
                    <ul aria-label={group.label} className="divide-y divide-border/60">
                      {foldRepeats(group.items).map(({ item, count }) => (
                        <li key={item.id}>
                          <InboxEntry item={item} count={count} when={whenLabel(item.at, now)} unread={isUnread(item, feed.seenAt)} />
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
              </div>
            ) : (
              <EmptyState icon={Inbox} title="Nothing of This Type" className="rise">
                Nothing of this type needs you right now.{" "}
                <Link href="/inbox/activity" className="underline underline-offset-4">
                  Show everything
                </Link>
                .
              </EmptyState>
            )}
          </div>
        </div>
      ) : (
        <EmptyState icon={Inbox} title="All Caught Up" className="rise">
          Client comments and decisions, supplier replies, finished renders and schemes, and overdue invoices show here as they happen.
        </EmptyState>
      )}
    </>
  );
}
