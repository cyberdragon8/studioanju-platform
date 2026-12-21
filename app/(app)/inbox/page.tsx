import { Inbox } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { InboxEntry } from "@/components/inbox/inbox-entry";
import { InboxTabs } from "@/components/inbox/inbox-tabs";
import { PageHeader } from "@/components/shell/page-header";
import { EmptyState } from "@/components/ui/panel";
import { requirePermission } from "@/lib/auth/session";
import { inboxFeed } from "@/lib/inbox/feed";
import { foldRepeats, isUnread, whenLabel, type InboxItem } from "@/lib/inbox/group";
import { buildNeedsYou } from "@/lib/inbox/needs-you";
import { listThreads } from "@/lib/mail/queries";
import { needsAttention } from "@/lib/tasks/attention";
import { accentText } from "@/lib/ui/accents";
import { cn } from "@/lib/utils";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/shell/page-skeleton";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Inbox" };

function Group({ label, items, seenAt, now, delay, urgent }: { label: string; items: InboxItem[]; seenAt: string | null; now: Date; delay: number; urgent?: boolean }) {
  return (
    <section aria-label={label} className="rise overflow-hidden rounded-2xl bg-card shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]" style={{ animationDelay: `${delay}ms` }}>
      <header className="flex items-baseline justify-between gap-4 border-b border-border/60 px-5 py-3 sm:px-6">
        <h2 className={cn("font-heading text-[1.35rem] leading-none", urgent && accentText.clay)}>{label}</h2>
        <span className="text-xs text-muted-foreground">{items.length === 1 ? "1 item" : `${items.length} items`}</span>
      </header>
      <ul aria-label={label} className="divide-y divide-border/60">
        {foldRepeats(items).map(({ item, count }) => (
          <li key={item.id}>
            <InboxEntry item={item} count={count} when={whenLabel(item.at, now)} unread={isUnread(item, seenAt)} />
          </li>
        ))}
      </ul>
    </section>
  );
}

// The Needs You tab: only what is waiting on you. Replies, drafts to approve, client decisions, new enquiries,
// supplier answers, overdue tasks and goods at risk of arriving after installation. Most urgent first, then newest.
async function InboxPage({ searchParams }: { searchParams: Promise<{ type?: string; project?: string }> }) {
  const query = await searchParams;
  // Filters belonged to the old single Inbox page. They now live on the Activity tab.
  if (query.type || query.project) {
    const q = new URLSearchParams();
    if (query.type) q.set("type", query.type);
    if (query.project) q.set("project", query.project);
    redirect(`/inbox/activity?${q.toString()}`);
  }
  const ctx = await requirePermission("projects.manage");
  const now = new Date();
  const [feed, drafts, attention] = await Promise.all([
    inboxFeed(ctx, { limit: 200, now }),
    listThreads(ctx.studio.id, ctx.user.id, { view: "drafts" }, 50).catch(() => []),
    needsAttention(ctx, { now }).catch(() => []),
  ]);
  const { urgent, rest } = buildNeedsYou({ feed: feed.items, drafts, attention, now });
  const total = urgent.length + rest.length;

  return (
    <>
      <PageHeader title="Inbox" intro="What is waiting on you across your projects, most urgent first." route="/inbox">
        <Link href="/inbox/email?compose=new" className="inline-flex h-11 items-center rounded-md bg-primary px-5 font-medium text-primary-foreground pointer-fine:h-10">
          New Email
        </Link>
      </PageHeader>
      <InboxTabs active="needs" counts={{ needs: total, activity: feed.unreadCount }} />

      {total ? (
        <div data-guide="inbox.list" className="grid max-w-4xl gap-6">
          {urgent.length ? <Group label="Urgent" items={urgent} seenAt={feed.seenAt} now={now} delay={0} urgent /> : null}
          {rest.length ? <Group label="Waiting on You" items={rest} seenAt={feed.seenAt} now={now} delay={60} /> : null}
        </div>
      ) : (
        <EmptyState icon={Inbox} title="Nothing Needs You" className="rise">
          Emails to answer, drafts to approve, client decisions, new enquiries, supplier replies, overdue tasks and late deliveries show here.{" "}
          <Link href="/inbox/activity" className="underline underline-offset-4">
            See all activity
          </Link>
          .
        </EmptyState>
      )}
    </>
  );
}

// The screen's shape shows at once, in the side menu's frame, while its data loads.
export default function Page(props: Parameters<typeof InboxPage>[0]) {
  return (
    <Suspense fallback={<PageSkeleton body="tabs-list" />}>
      <InboxPage {...props} />
    </Suspense>
  );
}
