"use client";

import { Bell, ChevronsUpDown, HelpCircle, ShieldCheck, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { SignOutButton, type AccountLink } from "./nav";
import { ThemeToggle } from "./theme-toggle";

type Props = { userName: string; email: string; initials: string; roleLabel: string; studioName: string; collapsed: boolean; links?: AccountLink[] };

const linkIcons: Record<string, LucideIcon> = { "/settings/security": ShieldCheck, "/settings/notifications": Bell };

/**
 * Who is signed in, as one quiet row at the foot of the side menu. It opens a small menu with the person's own
 * settings (My Security, Notifications), help, the theme and Sign Out, so the menu itself stays clean.
 */
export function AccountMenu({ userName, email, initials, roleLabel, studioName, collapsed, links = [{ href: "/settings/security", label: "My Security" }] }: Props) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const item = "flex h-10 items-center gap-3 rounded-md px-2.5 text-[14px] text-foreground/85 transition-colors hover:bg-muted hover:text-foreground pointer-coarse:h-11";

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        data-guide="nav.account"
        aria-label={`Account menu for ${userName}`}
        title={collapsed ? `${userName}, ${roleLabel}` : undefined}
        className={cn(
          "group flex items-center rounded-md text-left transition-colors hover:bg-sidebar-accent aria-expanded:bg-sidebar-accent",
          collapsed ? "size-11 justify-center" : "w-full gap-3 px-2 py-2",
        )}
      >
        <span aria-hidden className="avatar flex size-8 shrink-0 items-center justify-center rounded-full font-heading text-[14px] text-white">
          {initials}
        </span>
        {collapsed ? null : (
          <>
            <span className="min-w-0 flex-1 leading-tight">
              <span className="block truncate text-[13.5px] font-medium text-sidebar-foreground">{userName}</span>
              <span className="mt-0.5 block truncate text-[11.5px] text-sidebar-foreground/50">{roleLabel}</span>
            </span>
            <ChevronsUpDown aria-hidden className="size-4 shrink-0 text-sidebar-foreground/40 transition-colors group-hover:text-sidebar-foreground/70" strokeWidth={1.8} />
          </>
        )}
      </PopoverTrigger>
      <PopoverContent side="right" align="end" sideOffset={12} className="w-72 gap-0 rounded-lg p-1.5 shadow-lg">
        <div className="flex items-center gap-3 px-2.5 pb-3 pt-2.5">
          <span aria-hidden className="avatar flex size-10 shrink-0 items-center justify-center rounded-full font-heading text-[16px] text-white">
            {initials}
          </span>
          <div className="min-w-0 leading-tight">
            <p className="truncate font-medium">{userName}</p>
            <p className="mt-0.5 truncate text-xs text-muted-foreground">{email}</p>
            <p className="mt-0.5 truncate text-xs text-muted-foreground">
              {roleLabel}, {studioName}
            </p>
          </div>
        </div>
        <div className="border-t border-border/70 py-1.5">
          {links.map((l) => {
            const Icon = linkIcons[l.href] ?? ShieldCheck;
            return (
              <Link key={l.href} href={l.href} onClick={close} className={item}>
                <Icon aria-hidden className="size-4 text-muted-foreground" strokeWidth={1.7} />
                {l.label}
              </Link>
            );
          })}
          <Link href="/help" onClick={close} className={item}>
            <HelpCircle aria-hidden className="size-4 text-muted-foreground" strokeWidth={1.7} />
            Help Centre
          </Link>
        </div>
        <div className="flex items-center justify-between gap-3 border-t border-border/70 px-2.5 py-2.5">
          <span className="text-[14px] text-foreground/85">Theme</span>
          <ThemeToggle surface="card" className="w-[112px]" />
        </div>
        <div className="border-t border-border/70 pt-1.5">
          <SignOutButton className={cn(item, "w-full no-underline")} />
        </div>
      </PopoverContent>
    </Popover>
  );
}
