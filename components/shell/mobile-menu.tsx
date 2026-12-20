"use client";

import { Menu, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { Logo } from "@/components/brand/logo";
import { cn } from "@/lib/utils";
import { ThemeToggle } from "./theme-toggle";
import { isActive, NavCount, navIcons, SignOutButton, type AccountLink, type NavItem } from "./nav";

const accountIcons: Record<string, NavItem["icon"]> = { "/settings/security": "security", "/settings/notifications": "notifications" };

// The menu on phones and upright tablets. A button in the top bar opens a full screen panel with every
// section, who is signed in and Sign Out. It is a native dialog, so focus stays inside it while it is open
// and the back gesture or Escape closes it.
export function MobileMenu({ items: menuItems, accountLinks = [], userName, roleLabel, studioName }: { items: NavItem[]; accountLinks?: AccountLink[]; userName: string; roleLabel: string; studioName: string }) {
  // There is no account menu on a phone, so the person's own settings are listed under Account with Help.
  const items: NavItem[] = [...menuItems, ...accountLinks.map((l) => ({ href: l.href, label: l.label, icon: accountIcons[l.href] ?? "security", group: "Account" as const }))];
  const dialog = useRef<HTMLDialogElement>(null);
  const pathname = usePathname();
  const close = () => dialog.current?.close();

  // Choosing a section closes the menu.
  useEffect(() => {
    dialog.current?.close();
  }, [pathname]);

  return (
    <>
      <button type="button" aria-haspopup="dialog" className="-mr-2 inline-flex h-11 items-center gap-2 px-2 text-[15px] font-medium" onClick={() => dialog.current?.showModal()}>
        <Menu className="size-5" aria-hidden />
        Menu
      </button>
      <dialog ref={dialog} aria-label="Menu" className="m-0 h-dvh max-h-none w-screen max-w-none bg-sidebar p-0 text-sidebar-foreground backdrop:bg-foreground/30 open:flex open:flex-col">
        <div className="flex items-center justify-between border-b border-sidebar-border px-5 py-3">
          <div>
            <Logo tone="light" className="h-7" />
          </div>
          <button type="button" className="-mr-2 inline-flex h-11 items-center gap-2 px-2 text-[15px] font-medium" onClick={close}>
            <X className="size-5" aria-hidden />
            Close
          </button>
        </div>
        <div className="relative min-h-0 flex-1">
          <nav aria-label="Main" className="h-full overflow-y-auto px-5 pb-10 pt-3">
            {[...new Set(items.map((i) => i.group))].map((group) => (
              <div key={group} data-guide={group === "Planning" ? "planning.group" : `nav.${group.toLowerCase().replace(/\s+/g, "-")}`} className="mb-4">
                <p className="mb-1 px-3 text-[0.68rem] font-semibold uppercase tracking-[0.18em] text-sidebar-foreground/45">{group}</p>
                <ul className="grid gap-1">
                  {items
                    .filter((i) => i.group === group)
                    .map((item) => {
                      const active = isActive(pathname, item.href, item.also);
                      const Icon = navIcons[item.icon];
                      return (
                        <li key={item.href}>
                          <Link
                            href={item.href}
                            aria-current={active ? "page" : undefined}
                            onClick={close}
                            className={cn("flex min-h-12 items-center gap-4 rounded-md px-3 text-[18px]", active ? "bg-sidebar-accent text-sidebar-accent-foreground" : "text-sidebar-foreground/75")}
                          >
                            <Icon aria-hidden className={cn("size-5", active ? "text-brand-soft" : "text-sidebar-foreground/50")} strokeWidth={1.6} />
                            {item.label}
                            <NavCount count={item.count} className="mr-1 text-xs" />
                          </Link>
                        </li>
                      );
                    })}
                </ul>
              </div>
            ))}
          </nav>
          {/* A soft fade at the foot of the list shows there is more to scroll to. */}
          <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-sidebar to-transparent" />
        </div>
        <div className="border-t border-sidebar-border px-5 pt-4">
          <ThemeToggle className="w-[132px]" />
        </div>
        <div className="flex items-center justify-between gap-4 px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-sm">
          <p>
            <span className="font-medium">{userName}</span>
            <span className="block text-sidebar-foreground/55">
              {roleLabel}, {studioName}
            </span>
          </p>
          <SignOutButton />
        </div>
      </dialog>
    </>
  );
}
