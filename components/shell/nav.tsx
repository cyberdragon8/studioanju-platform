"use client";

import { AtSign, Bell, BookOpen, Building2, Calculator, CalendarDays, ChartColumn, Clock, FilePenLine, FolderKanban, HandCoins, Handshake, HelpCircle, House, Inbox, Landmark, LayoutGrid, LayoutTemplate, ListChecks, LogOut, Mail, MessageSquare, PackageCheck, Palette, Presentation, Scissors, ShieldCheck, Sofa, SwatchBook, Truck, Users, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { authClient } from "@/lib/auth/client";
import { cn } from "@/lib/utils";

// Icons are named here so the server can describe the menu without sending components.
const icons = {
  dashboard: LayoutGrid,
  home: House,
  messages: MessageSquare,
  inbox: Inbox,
  mail: Mail,
  leads: Handshake,
  projects: FolderKanban,
  clients: Users,
  calendar: CalendarDays,
  arriving: PackageCheck,
  time: Clock,
  tasks: ListChecks,
  templates: LayoutTemplate,
  presentations: Presentation,
  catalogue: Sofa,
  suppliers: Truck,
  finishes: SwatchBook,
  finance: Landmark,
  reports: ChartColumn,
  supplierPayments: HandCoins,
  team: Building2,
  branding: Palette,
  accounting: Calculator,
  proposals: FilePenLine,
  email: AtSign,
  security: ShieldCheck,
  notifications: Bell,
  clipper: Scissors,
  help: HelpCircle,
  guide: BookOpen,
} satisfies Record<string, LucideIcon>;

/** count: new things behind the link, such as unread mail. Shown as a number, never a dot. */
export type NavItem = { href: string; label: string; icon: keyof typeof icons; group: "Work" | "Planning" | "Sourcing" | "Studio" | "Account" | "Your Project"; count?: number };

/** The number beside a menu link, with words for screen readers. */
export function NavCount({ count, className }: { count?: number; className?: string }) {
  if (!count) return null;
  return (
    <span className={cn("ml-auto rounded-full bg-sidebar-accent px-2 py-0.5 text-[11px] font-semibold tabular-nums text-sidebar-foreground/85", className)}>
      {count > 99 ? "99+" : count}
      <span className="sr-only"> unread</span>
    </span>
  );
}

const isActive = (pathname: string, href: string) => pathname === href || pathname.startsWith(`${href}/`);

export function NavLinks({ items }: { items: NavItem[] }) {
  const pathname = usePathname();
  const groups = [...new Set(items.map((i) => i.group))];
  return (
    <nav aria-label="Main" className="flex flex-col gap-7">
      {groups.map((group) => (
        <div key={group} data-guide={group === "Planning" ? "planning.group" : undefined}>
          <p className="mb-2 px-3 text-[0.68rem] font-semibold uppercase tracking-[0.18em] text-sidebar-foreground/45">{group}</p>
          <ul className="flex flex-col gap-0.5">
            {items
              .filter((i) => i.group === group)
              .map((item) => {
                const active = isActive(pathname, item.href);
                const Icon = icons[item.icon];
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "group flex items-center gap-3 rounded-md px-3 py-2.5 text-[14.5px] transition-colors",
                        active ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground" : "text-sidebar-foreground/70 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground",
                      )}
                    >
                      <Icon aria-hidden className={cn("size-[18px] shrink-0", active ? "text-brand-soft" : "text-sidebar-foreground/50 group-hover:text-sidebar-foreground/80")} strokeWidth={1.6} />
                      {item.label}
                      <NavCount count={item.count} />
                    </Link>
                  </li>
                );
              })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

export function SignOutButton({ className, icon }: { className?: string; icon?: boolean }) {
  const router = useRouter();
  return (
    <button
      type="button"
      title={icon ? "Sign Out" : undefined}
      className={cn(icon ? "flex size-9 pointer-coarse:size-11 shrink-0 items-center justify-center rounded-md transition-colors" : "text-sm underline underline-offset-4", className)}
      onClick={async () => {
        await authClient.signOut();
        router.push("/sign-in");
        router.refresh();
      }}
    >
      {icon ? (
        <>
          <LogOut aria-hidden className="size-[17px]" strokeWidth={1.7} />
          <span className="sr-only">Sign Out</span>
        </>
      ) : (
        "Sign Out"
      )}
    </button>
  );
}

export { icons as navIcons, isActive };
