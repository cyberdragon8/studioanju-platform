"use client";

import { ChevronDown, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Logo, LogoMark } from "@/components/brand/logo";
import { cn } from "@/lib/utils";
import { isActive, NavCount, navIcons, type NavItem } from "./nav";
import { InboxBell } from "./inbox-bell";
import { GROUPS_COOKIE, RAIL_COOKIE } from "./nav-cookies";
import { SidebarSearchButton } from "./command-palette";
import { AccountMenu } from "./account-menu";


function remember(name: string, value: string) {
  document.cookie = `${name}=${encodeURIComponent(value)}; path=/; max-age=31536000; samesite=lax`;
}

/**
 * The side menu on wide screens. It folds down to a slim strip of icons, and each section of links opens
 * and closes. Both choices are kept in cookies so the menu looks the same on the next page and next visit.
 */
export function Sidebar({
  items,
  userName,
  initials,
  roleLabel,
  studioName,
  email,
  initialCollapsed,
  initialClosed,
  inboxCount,
  canSearch = false,
}: {
  items: NavItem[];
  userName: string;
  initials: string;
  roleLabel: string;
  studioName: string;
  email: string;
  initialCollapsed: boolean;
  initialClosed: string[];
  /** New items in the inbox, or null for people who have no inbox. */
  inboxCount: number | null;
  /** Studio users get the Search button for the command palette. */
  canSearch?: boolean;
}) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const [closed, setClosed] = useState<string[]>(initialClosed);
  const groups = [...new Set(items.map((i) => i.group))];

  const toggleRail = () => {
    setCollapsed((c) => {
      remember(RAIL_COOKIE, c ? "open" : "collapsed");
      return !c;
    });
  };
  const toggleGroup = (group: string) => {
    setClosed((list) => {
      const next = list.includes(group) ? list.filter((g) => g !== group) : [...list, group];
      remember(GROUPS_COOKIE, next.join(","));
      return next;
    });
  };

  return (
    <aside
      data-collapsed={collapsed || undefined}
      className={cn(
        "sticky top-0 hidden h-dvh shrink-0 flex-col overflow-hidden bg-sidebar py-5 text-sidebar-foreground [@media(max-height:820px)]:py-3 transition-[width] duration-300 ease-out lg:flex",
        collapsed ? "w-[76px] px-3" : "w-[236px] px-3.5",
      )}
    >
      <div className={cn("flex items-center", collapsed ? "flex-col gap-3" : "justify-between gap-2 pl-2")}>
        <Link href="/dashboard" className="block min-w-0">
          {collapsed ? (
            <LogoMark className="size-11" />
          ) : (
            <>
              <Logo tone="light" className="h-[30px]" />
              {/* Whose workspace this is: the studio using the platform. */}
              <span className="mt-1 block truncate pl-0.5 text-[10px] font-medium uppercase tracking-[0.2em] text-sidebar-foreground/55">{studioName}</span>
            </>
          )}
        </Link>
        <div className={cn("flex shrink-0 items-center", collapsed ? "flex-col gap-3" : "gap-0.5")}>
          {inboxCount !== null ? <InboxBell count={inboxCount} placement="sidebar" /> : null}
          <button
            type="button"
            onClick={toggleRail}
            aria-label={collapsed ? "Open the side menu" : "Collapse the side menu"}
            aria-expanded={!collapsed}
            title={collapsed ? "Open the side menu" : "Collapse the side menu"}
            className="flex size-9 pointer-coarse:size-11 shrink-0 items-center justify-center rounded-md text-sidebar-foreground/55 transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground"
          >
            {collapsed ? <PanelLeftOpen aria-hidden className="size-[18px]" strokeWidth={1.6} /> : <PanelLeftClose aria-hidden className="size-[18px]" strokeWidth={1.6} />}
          </button>
        </div>
      </div>

      {canSearch ? (
        <div className="mt-6">
          <SidebarSearchButton collapsed={collapsed} />
        </div>
      ) : null}

      {/* Only the links scroll. The logo, bell and search stay at the top and the account at the foot, however short the screen. */}
      <nav aria-label="Main" className={cn(canSearch ? "mt-6" : "mt-8", "-mx-1 flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-1 [@media(max-height:820px)]:mt-4", collapsed ? "gap-3" : "gap-4 [@media(max-height:820px)]:gap-2")}>
        {groups.map((group, gi) => {
          const open = collapsed || !closed.includes(group);
          const listId = `nav-${group.toLowerCase()}`;
          return (
            <div key={group} data-guide={group === "Planning" ? "planning.group" : undefined}>
              {collapsed ? (
                gi > 0 ? <div aria-hidden className="mx-auto mb-3 h-px w-6 bg-sidebar-border" /> : null
              ) : (
                <button
                  type="button"
                  onClick={() => toggleGroup(group)}
                  aria-expanded={open}
                  aria-controls={listId}
                  className="group/sec flex h-7 pointer-coarse:h-10 w-full items-center justify-between rounded-md px-2.5 text-[0.64rem] font-semibold uppercase tracking-[0.18em] text-sidebar-foreground/45 transition-colors hover:text-sidebar-foreground/80"
                >
                  {group}
                  <ChevronDown aria-hidden className={cn("size-3.5 transition-transform duration-200", !open && "-rotate-90")} strokeWidth={2} />
                </button>
              )}
              <div className={cn("grid transition-[grid-template-rows] duration-300 ease-out", open ? "grid-rows-[1fr]" : "grid-rows-[0fr]")}>
                <ul id={listId} className="flex min-h-0 flex-col gap-0.5 overflow-hidden" inert={!open}>
                  {items
                    .filter((i) => i.group === group)
                    .map((item) => {
                      const active = isActive(pathname, item.href);
                      const Icon = navIcons[item.icon];
                      return (
                        <li key={item.href}>
                          <Link
                            href={item.href}
                            aria-current={active ? "page" : undefined}
                            title={collapsed ? item.label : undefined}
                            className={cn(
                              "group flex items-center rounded-md text-[14px] transition-colors",
                              collapsed ? "mx-auto size-11 justify-center" : "gap-3 px-2.5 py-2 pointer-coarse:min-h-11 [@media(max-height:820px)]:py-1.5",
                              active ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground" : "text-sidebar-foreground/70 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground",
                            )}
                          >
                            <Icon aria-hidden className={cn("size-[18px] shrink-0", active ? "text-brand-soft" : "text-sidebar-foreground/50 group-hover:text-sidebar-foreground/80")} strokeWidth={1.6} />
                            <span className={collapsed ? "sr-only" : undefined}>{item.label}</span>
                            {collapsed ? (item.count ? <span className="sr-only">, {item.count} unread</span> : null) : <NavCount count={item.count} />}
                          </Link>
                        </li>
                      );
                    })}
                </ul>
              </div>
            </div>
          );
        })}
      </nav>

      <div className={cn("mt-4 shrink-0 border-t border-sidebar-border pt-3", collapsed && "flex justify-center")}>
        <AccountMenu userName={userName} email={email} initials={initials} roleLabel={roleLabel} studioName={studioName} collapsed={collapsed} />
      </div>
    </aside>
  );
}
