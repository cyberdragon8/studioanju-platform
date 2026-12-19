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
import { InboxBell } from "@/components/shell/inbox-bell";
import { Sidebar } from "@/components/shell/sidebar";
import { can, roleLabels } from "@/lib/auth/permissions";
import { requireContext, type StudioContext } from "@/lib/auth/session";
import { hasInbox, inboxFeed } from "@/lib/inbox/feed";
import { unreadMailCount } from "@/lib/mail/queries";
import { NO_INDEX } from "@/lib/metadata";
import { canSeeReports } from "@/lib/reports/catalogue";

// Everything behind sign in is kept out of search engines. Shared links show only the platform, never a record.
export const metadata: Metadata = { robots: NO_INDEX };

// The session is read at request time, so the signed-in shell streams in behind a Suspense boundary.
export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<div className="flex min-h-dvh items-center justify-center font-heading text-2xl text-muted-foreground">Studio Anju</div>}>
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
    console.error("Inbox count failed", error);
    return 0;
  }
}

// Unread project mail, counted in the Inbox link's number. A problem reading it never stops the page from showing.
async function mailCount(ctx: StudioContext): Promise<number> {
  try {
    return await unreadMailCount(ctx.studio.id, ctx.user.id, can({ platformRole: ctx.user.platformRole, role: ctx.role }, "studio.manage_team"));
  } catch (error) {
    console.error("Mail count failed", error);
    return 0;
  }
}

async function Shell({ children }: { children: ReactNode }) {
  const [ctx, jar] = await Promise.all([requireContext(), cookies()]);
  const actor = { platformRole: ctx.user.platformRole, role: ctx.role };
  const [unread, mail] = await Promise.all([inboxCount(ctx), can(actor, "projects.manage") ? mailCount(ctx) : 0]);
  const studioItems: NavItem[] = [
    { href: "/dashboard", label: "Dashboard", icon: "dashboard", group: "Work" },
    // One Inbox: what needs you, the activity feed and project email. Its number counts new items and unread email.
    ...(unread !== null ? [{ href: "/inbox", label: "Inbox", icon: "inbox", group: "Work", count: unread + mail } as const] : []),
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
    ...(can(actor, "projects.view_costs") ? [{ href: "/finance", label: "Finance", icon: "finance", group: "Studio" } as const] : []),
    ...(canSeeReports(actor) ? [{ href: "/reports", label: "Reports", icon: "reports", group: "Studio" } as const] : []),
    ...(can(actor, "projects.view_costs") ? [{ href: "/supplier-payments", label: "Supplier Payments", icon: "supplierPayments", group: "Studio" } as const] : []),
    ...(can(actor, "studio.manage_team") ? [{ href: "/settings/team", label: "Team", icon: "team", group: "Studio" } as const] : []),
    ...(can(actor, "studio.manage_team") ? [{ href: "/settings/project-templates", label: "Project Templates", icon: "templates", group: "Studio" } as const] : []),
    ...(can(actor, "studio.manage_branding") ? [{ href: "/settings/branding", label: "Branding", icon: "branding", group: "Studio" } as const] : []),
    ...(can(actor, "studio.manage_accounting") ? [{ href: "/settings/accounting", label: "Accounting", icon: "accounting", group: "Studio" } as const] : []),
    ...(can(actor, "studio.manage_pricing_policy") ? [{ href: "/settings/proposals", label: "Proposal Settings", icon: "proposals", group: "Studio" } as const] : []),
    ...(can(actor, "projects.manage") ? [{ href: "/settings/email", label: "Email", icon: "email", group: "Studio" } as const] : []),
    { href: "/settings/security", label: "Security", icon: "security", group: "Account" },
    ...(can(actor, "projects.manage") ? [{ href: "/settings/notifications", label: "Notifications", icon: "notifications", group: "Account" } as const] : []),
    ...(can(actor, "suppliers.manage") ? [{ href: "/settings/clipper", label: "Web Clipper", icon: "clipper", group: "Account" } as const] : []),
    { href: "/help", label: "Help", icon: "help", group: "Account" },
  ];
  // Clients get a short menu of their own: their home, their messages, help and security.
  const clientItems: NavItem[] = [
    { href: "/portal", label: "Home", icon: "home", group: "Your Project" },
    { href: "/messages", label: "Messages", icon: "messages", group: "Your Project" },
    { href: "/help", label: "Help", icon: "help", group: "Account" },
    { href: "/settings/security", label: "Security", icon: "security", group: "Account" },
  ];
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
    <div className="flex min-h-dvh flex-col lg:flex-row">
      <Sidebar
        items={items}
        userName={ctx.user.name}
        initials={initials}
        roleLabel={roleLabels[ctx.role]}
        studioName={ctx.studio.name}
        email={ctx.user.email}
        initialCollapsed={jar.get(RAIL_COOKIE)?.value === "collapsed"}
        initialClosed={(jar.get(GROUPS_COOKIE)?.value ?? "").split(",").filter(Boolean)}
        inboxCount={unread}
        canSearch={canSearch}
      />

      {/* Phones and upright tablets get a top bar with a menu. Wider screens get the side menu. */}
      <header className="sticky top-0 z-30 flex items-center justify-between bg-sidebar px-5 py-2 text-sidebar-foreground lg:hidden print:hidden">
        <Link href="/dashboard" className="py-2">
          <Logo tone="light" className="h-7" />
        </Link>
        <div className="flex items-center gap-1">
          {unread !== null ? <InboxBell count={unread} placement="topbar" /> : null}
          {canSearch ? <TopBarSearchButton /> : null}
          <MobileMenu items={items} userName={ctx.user.name} roleLabel={roleLabels[ctx.role]} studioName={ctx.studio.name} />
        </div>
      </header>

      <main className="flex min-w-0 flex-1 flex-col px-5 pt-8 sm:px-10 sm:pt-12 xl:px-14 print:p-0">
        <div className="mx-auto w-full max-w-6xl flex-1">{children}</div>
        <AppFooter className="mx-auto mb-8 mt-20 w-full max-w-6xl print:hidden" />
      </main>
      {canSearch ? <CommandPalette /> : null}
    </div>
  );
}
