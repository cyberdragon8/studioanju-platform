import { AppLoader } from "@/components/brand/app-loader";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { Suspense, type ReactNode } from "react";
import { CommandPalette, TopBarSearchButton } from "@/components/shell/command-palette";
import { MobileMenu } from "@/components/shell/mobile-menu";
import { AppFooter } from "@/components/shell/app-footer";
import { type NavItem } from "@/components/shell/nav";
import { GROUPS_COOKIE, RAIL_COOKIE } from "@/components/shell/nav-cookies";
import { Sidebar } from "@/components/shell/sidebar";
import { SessionKeepAlive } from "@/components/shell/session-keep-alive";
import { LiveInboxBell, ShellCountsProvider, type ShellCounts } from "@/components/shell/shell-counts";
import { StuckPanel } from "@/components/learn/stuck-panel";
import { GuideTour } from "@/components/learn/tour";
import { can, roleLabels } from "@/lib/auth/permissions";
import { requireContext, type StudioContext } from "@/lib/auth/session";
import { hasInbox, inboxFeed } from "@/lib/inbox/feed";
import { unreadMailCount } from "@/lib/mail/queries";
import { NO_INDEX } from "@/lib/metadata";
import { canSeeReports } from "@/lib/reports/catalogue";
import { settingsFor, settingsSections } from "@/lib/settings/sections";
import { accountSettings, allowed } from "@/lib/shell/settings";
import { safeError } from "@/lib/log/safe-error";

// Everything behind sign in is kept out of search engines. Shared links show only the platform, never a record.
export const metadata: Metadata = { robots: NO_INDEX };

// The session is read at request time, so the signed-in shell streams in behind a Suspense boundary.
export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<AppLoader full />}>
      <Shell>{children}</Shell>
    </Suspense>
  );
}

// How many inbox items are new, for the bell. A problem reading it never stops the page from showing.
async function inboxCount(ctx: StudioContext): Promise<number | null> {
  if (!hasInbox(ctx)) return null;
  try {
    return (await inboxFeed(ctx, { limit: 1 })).unreadCount;
  } catch (error) {
    console.error("Inbox count failed", safeError(error));
    return 0;
  }
}

// Unread project mail, counted in the Inbox link's number. A problem reading it never stops the page from showing.
async function mailCount(ctx: StudioContext): Promise<number> {
  try {
    return await unreadMailCount(ctx.studio.id, ctx.user.id, can({ platformRole: ctx.user.platformRole, role: ctx.role }, "studio.manage_team"));
  } catch (error) {
    console.error("Mail count failed", safeError(error));
    return 0;
  }
}

async function Shell({ children }: { children: ReactNode }) {
  const [ctx, jar] = await Promise.all([requireContext(), cookies()]);
  const actor = { platformRole: ctx.user.platformRole, role: ctx.role };
  const inbox = hasInbox(ctx);
  // The counts are not awaited: the side menu and the page show straight away and the numbers fill in after.
  const counts: Promise<ShellCounts> = Promise.all([inboxCount(ctx), can(actor, "projects.manage") ? mailCount(ctx) : 0]).then(([unread, mail]) => ({ inbox: unread, mail }));
  const studioItems: NavItem[] = [
    { href: "/dashboard", label: "Dashboard", icon: "dashboard", group: "Work" },
    // One Inbox: what needs you, the activity feed and project email. Its number counts new items and unread email.
    ...(inbox ? [{ href: "/inbox", label: "Inbox", icon: "inbox", group: "Work", liveCount: true } as const] : []),
    ...(can(actor, "projects.manage")
      ? [
          { href: "/leads", label: "Leads", icon: "leads", group: "Work" } as const,
          { href: "/projects", label: "Projects", icon: "projects", group: "Work" } as const,
          { href: "/clients", label: "Clients", icon: "clients", group: "Work" } as const,
          { href: "/tasks", label: "Tasks", icon: "tasks", group: "Planning" } as const,
          { href: "/calendar", label: "Calendar", icon: "calendar", group: "Planning" } as const,
          { href: "/arriving", label: "Arriving", icon: "arriving", group: "Planning" } as const,
          { href: "/time", label: "My Time", icon: "time", group: "Planning" } as const,
        ]
      : []),
    ...(can(actor, "suppliers.manage")
      ? [
          { href: "/catalogue", label: "Catalogue", icon: "catalogue", group: "Sourcing" } as const,
          { href: "/suppliers", label: "Suppliers", icon: "suppliers", group: "Sourcing" } as const,
          { href: "/finishes", label: "Finishes", icon: "finishes", group: "Sourcing" } as const,
        ]
      : []),
    // Supplier Payments lives in Finance. Its own address still works.
    ...(can(actor, "projects.view_costs") ? [{ href: "/finance", label: "Finance", icon: "finance", group: "Money" } as const] : []),
    ...(canSeeReports(actor) ? [{ href: "/reports", label: "Reports", icon: "reports", group: "Money" } as const] : []),
    // The studio's setup sits behind one Settings item, for anyone who may open at least one of its pages.
    ...(settingsFor(actor).length ? [{ href: "/settings", label: "Settings", icon: "settings", group: "Studio", also: settingsSections.map((s) => s.href) } as const] : []),
    // Learn and Help sit apart at the foot of the side menu.
    { href: "/learn", label: "Learn", icon: "learn", group: "Account" },
    { href: "/help", label: "Help", icon: "help", group: "Account" },
  ];
  // Clients get a short menu of their own: their home, their messages and help. Security is in the account menu.
  const clientItems: NavItem[] = [
    { href: "/portal", label: "Home", icon: "home", group: "Your Project" },
    { href: "/messages", label: "Messages", icon: "messages", group: "Your Project" },
    { href: "/help", label: "Help", icon: "help", group: "Account" },
  ];
  // A person's own settings: in the account menu at the foot of the side menu, and under Account in the phone menu.
  const accountLinks = allowed(accountSettings, (a) => can(actor, a)).map((l) => ({ href: l.href, label: l.label }));
  const items = ctx.role === "client" ? clientItems : studioItems;
  // The command palette is for the studio. Clients never see it.
  const canSearch = can(actor, "projects.manage");
  const initials = ctx.user.name
    .split(/\s+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <ShellCountsProvider counts={counts}>
    <div className="flex min-h-dvh flex-col lg:flex-row">
      <Sidebar
        items={items}
        accountLinks={accountLinks}
        userName={ctx.user.name}
        initials={initials}
        roleLabel={roleLabels[ctx.role]}
        studioName={ctx.studio.name}
        email={ctx.user.email}
        initialCollapsed={jar.get(RAIL_COOKIE)?.value === "collapsed"}
        initialClosed={(jar.get(GROUPS_COOKIE)?.value ?? "").split(",").filter(Boolean)}
        hasInbox={inbox}
        canSearch={canSearch}
      />

      {/* Phones and upright tablets get a top bar with a menu. Wider screens get the side menu. */}
      <header className="sticky top-0 z-30 flex items-center justify-between bg-sidebar px-5 py-2 text-sidebar-foreground lg:hidden print:hidden">
        <Link href="/dashboard" className="py-2">
          <Logo tone="light" className="h-7" />
        </Link>
        <div className="flex items-center gap-1">
          {inbox ? <LiveInboxBell placement="topbar" /> : null}
          {canSearch ? <TopBarSearchButton /> : null}
          <MobileMenu items={items} accountLinks={accountLinks} userName={ctx.user.name} roleLabel={roleLabels[ctx.role]} studioName={ctx.studio.name} />
        </div>
      </header>

      <main className="relative flex min-w-0 flex-1 flex-col px-5 pt-8 sm:px-10 sm:pt-12 xl:px-14 print:p-0">
        <div className="mx-auto w-full max-w-6xl flex-1">{children}</div>
        <AppFooter className="mx-auto mb-8 mt-20 w-full max-w-6xl print:hidden" />
      </main>
      {canSearch ? <CommandPalette pages={items.map(({ href, label }) => ({ href, label }))} firstName={ctx.user.name.split(/\s+/)[0] ?? ""} finance={can(actor, "studio.manage_accounting")} learnRole={ctx.role === "client" ? null : ctx.role} /> : null}
      {ctx.role !== "client" ? (
        <>
          <StuckPanel role={ctx.role} />
          <GuideTour />
        </>
      ) : null}
      <SessionKeepAlive />
    </div>
    </ShellCountsProvider>
  );
}
