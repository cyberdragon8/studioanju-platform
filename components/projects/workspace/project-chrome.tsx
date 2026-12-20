"use client";

import {
  Activity,
  BellRing,
  BookOpen,
  Calendar,
  Camera,
  ClipboardCheck,
  Clock,
  FileText,
  Files,
  FolderKanban,
  Image as ImageIcon,
  LayoutDashboard,
  LayoutGrid,
  LayoutTemplate,
  ListChecks,
  ListTodo,
  Mail,
  MapPin,
  MessageSquare,
  MonitorSmartphone,
  NotebookPen,
  Package,
  Palette,
  PencilRuler,
  Presentation,
  Rotate3d,
  Route,
  Receipt,
  Ruler,
  Scan,
  ScrollText,
  Settings,
  Sofa,
  SquarePen,
  SwatchBook,
  Truck,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Breadcrumbs } from "@/components/shell/breadcrumbs";
import { cn } from "@/lib/utils";

/**
 * One page of a project. `match` lists the first part of the address after the project that belongs to the page,
 * with "" for the project's own page. A count is set only when something on the page is waiting on the studio: it
 * shows as quiet words, such as "12 to choose", and `countText` is read out in full by screen readers. `section` names
 * the small set the page belongs to within its area, such as "Ideas": the menu row puts a divider between sets, and
 * the area's panel and page show the name as a small heading. `ownLine` keeps a page's words out of the area's total,
 * for words that count something else, such as rooms rendered.
 */
export type ProjectTab = { key: string; label: string; icon: string; description: string; href: string; match: string[]; count?: number; countShort?: string; countText?: string; clearText?: string; section?: string; ownLine?: boolean };


/**
 * A named set of project pages, such as Design. `href` is the area's own landing page, which shows its pages as
 * tiles; `match` names its folder. A group with one page is a plain link with no second row.
 */
export type ProjectGroup = { key: string; label: string; icon: string; href: string; match: string[]; pages: ProjectTab[] };

// Icons are named in the navigation (which is built on the server) and drawn here.
const icons: Record<string, LucideIcon> = {
  overview: LayoutDashboard,
  design: Palette,
  client: Users,
  delivery: Truck,
  budget: Wallet,
  project: FolderKanban,
  brief: ScrollText,
  rooms: LayoutTemplate,
  progress: Route,
  inspiration: ImageIcon,
  moodboard: LayoutGrid,
  schemes: Sofa,
  selections: ListChecks,
  renders: Camera,
  plans: Ruler,
  tour: Rotate3d,
  finishes: SwatchBook,
  samples: Package,
  fit: Scan,
  presentations: Presentation,
  approvals: ClipboardCheck,
  portal: MonitorSmartphone,
  messages: MessageSquare,
  meetings: NotebookPen,
  orders: FileText,
  deliveries: Calendar,
  mail: Mail,
  visits: MapPin,
  alerts: BellRing,
  invoices: Receipt,
  variations: SquarePen,
  time: Clock,
  details: PencilRuler,
  tasks: ListTodo,
  documents: Files,
  team: Users,
  settings: Settings,
  activity: Activity,
  learn: BookOpen,
};

export function ProjectIcon({ name, className }: { name: string; className?: string }) {
  const Shape = icons[name] ?? LayoutDashboard;
  return <Shape aria-hidden className={cn("size-4 shrink-0", className)} strokeWidth={1.7} />;
}

// The part of the address after the project, such as "renders", or "" on the project's own page.
function useSection(base: string): string {
  const pathname = usePathname() ?? "";
  if (!pathname.startsWith(base)) return "";
  return pathname.slice(base.length).split("/").filter(Boolean)[0] ?? "";
}

/** Projects, then the project. The project name links back to its overview from every other tab. */
export function ProjectCrumbs({ base, name }: { base: string; name: string }) {
  const onOverview = useSection(base) === "";
  return <Breadcrumbs className="mb-2.5" items={[{ label: "Projects", href: "/projects" }, { label: name, href: onOverview ? undefined : base }]} />;
}

/**
 * The project name. On the overview it is the page's main heading. On the other tabs each page has its own main
 * heading, such as Selections, so the name is shown the same way but is not a heading.
 */
export function ProjectTitle({ base, name }: { base: string; name: string }) {
  const Tag = useSection(base) === "" ? "h1" : "p";
  return <Tag className="min-w-0 break-words font-heading text-[1.5rem] font-normal leading-[1.15] tracking-[-0.01em] sm:text-[1.875rem]">{name}</Tag>;
}

/** Shows its children on the project overview only. */
export function OnOverview({ base, children }: { base: string; children: ReactNode }) {
  return useSection(base) === "" ? <>{children}</> : null;
}

/** Shows its children on every project page except the overview, which has its own key numbers. */
export function OffOverview({ base, children }: { base: string; children: ReactNode }) {
  return useSection(base) === "" ? null : <>{children}</>;
}

// What is waiting beside a page or group name, as quiet words, with the full words for screen readers.
function Needs({ short, text, className }: { short?: string; text?: string; className?: string }) {
  if (!short) return null;
  return (
    <>
      <span aria-hidden className={cn("whitespace-nowrap text-[12px] font-normal text-muted-foreground", className)}>
        {short}
      </span>
      {text ? <span className="sr-only">, {text}</span> : null}
    </>
  );
}

const focusRing = "outline-none focus-visible:ring-2 focus-visible:ring-ring/60";

type NeedsWords = { short?: string; text?: string };

/**
 * A row that scrolls sideways when it does not fit, with its edges fading where there is more to see. The current
 * item is brought into view when it starts off the edge, without moving the page itself.
 */
function ScrollRow({ label, children, className, listClassName, guide, watch }: { label: string; children: ReactNode; className?: string; listClassName?: string; guide?: string; watch?: string }) {
  const scroller = useRef<HTMLDivElement>(null);
  const [fade, setFade] = useState({ start: false, end: false });
  const measure = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    const start = el.scrollLeft > 2;
    const end = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
    setFade((f) => (f.start === start && f.end === end ? f : { start, end }));
  }, []);
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const here = el.querySelector<HTMLElement>("[aria-current]");
    if (here && (here.offsetLeft < el.scrollLeft || here.offsetLeft + here.offsetWidth > el.scrollLeft + el.clientWidth)) el.scrollLeft = here.offsetLeft - 24;
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [watch, measure]);

  const edge = "2rem";
  const mask = fade.start || fade.end ? `linear-gradient(to right, ${fade.start ? "transparent" : "black"}, black ${fade.start ? edge : "0px"}, black calc(100% - ${fade.end ? edge : "0px"}), ${fade.end ? "transparent" : "black"})` : undefined;

  return (
    <div
      ref={scroller}
      data-guide={guide}
      onScroll={measure}
      style={mask ? { maskImage: mask, WebkitMaskImage: mask } : undefined}
      className="-mx-1 overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      <ul aria-label={label} className={cn("flex w-max items-center px-1", className, listClassName)}>
        {children}
      </ul>
    </div>
  );
}

/**
 * The pages of the current area as a row of compact buttons, the only list of pages in the menu. The current page is
 * filled; the others are quiet. A thin line starts each small set of pages, such as Ideas after Set Up. What is
 * waiting shows as small clay words, and All Pages at the end opens the area's own page of picture tiles.
 */
function PageMenu({ group, isActive, current, needsFor, allPages }: { group: ProjectGroup; isActive: (t: ProjectTab) => boolean; current: (t: ProjectTab) => "page" | "true" | undefined; needsFor: (t: ProjectTab) => NeedsWords; allPages?: { href: string; here: boolean } }) {
  const pill = "inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-[13px] transition-colors pointer-coarse:h-10";
  const quietPill = "bg-card text-muted-foreground ring-1 ring-inset ring-border hover:bg-muted hover:text-foreground";
  return (
    <div data-page-row>
      <ScrollRow label={`${group.label} pages`} guide="project.page-menu" className="h-12" listClassName="gap-1.5" watch={group.key}>
        {group.pages.map((tab, i) => {
          const here = isActive(tab);
          const needs = needsFor(tab);
          const newSet = i > 0 && tab.section !== group.pages[i - 1].section;
          return (
            <li key={tab.key} className={cn("flex", newSet && "ml-1.5 border-l border-border pl-3")}>
              <Link href={tab.href} scroll={false} aria-current={current(tab)} className={cn(pill, focusRing, here ? "bg-foreground font-medium text-background" : quietPill)}>
                <ProjectIcon name={tab.icon} className={cn("size-3.5", here ? "opacity-90" : "opacity-80")} />
                {tab.label}
                <Needs short={needs.short} text={needs.text} className={here ? "text-background/80" : "font-medium text-clay"} />
              </Link>
            </li>
          );
        })}
        {allPages ? (
          <li className="ml-1.5 flex border-l border-border pl-3">
            <Link href={allPages.href} scroll={false} aria-current={allPages.here ? "page" : undefined} data-guide="project.all-pages" className={cn(pill, focusRing, allPages.here ? "bg-foreground font-medium text-background" : quietPill)}>
              <LayoutGrid aria-hidden className="size-3.5 opacity-80" strokeWidth={1.7} />
              All Pages
            </Link>
          </li>
        ) : null}
      </ScrollRow>
    </div>
  );
}

/**
 * A project's navigation, under its header. It stays at the top of the screen while scrolling.
 *
 * The first row has the project's areas as single tabs, each with an icon and what is waiting in it. The current area
 * has a filled background. The second row is the only list of pages: the current area's pages as compact buttons in
 * small sets, then All Pages. On an area with one page, such as Overview, it holds shortcuts instead. Both rows scroll
 * sideways when they do not fit, on a phone or a wide screen alike.
 */
export function ProjectTabs({ base, groups }: { base: string; groups: ProjectGroup[] }) {
  const section = useSection(base);
  const pathname = usePathname();
  const bar = useRef<HTMLElement>(null);

  // Opening the Messages page marks the messages read, so the words go once it has been opened, until more arrive.
  const pages = groups.flatMap((g) => g.pages);
  const unread = pages.find((t) => t.key === "messages")?.count ?? 0;
  const [seenUnread, setSeenUnread] = useState(0);
  if (section === "messages" && unread && seenUnread !== unread) setSeenUnread(unread);
  const hidden = (tab: ProjectTab) => tab.key === "messages" && (section === "messages" || seenUnread === unread);
  const needsFor = (tab: ProjectTab): NeedsWords => (hidden(tab) || !tab.count ? {} : { short: tab.countShort, text: tab.countText });
  const groupNeeds = (group: ProjectGroup): NeedsWords => {
    const waiting = group.pages.filter((p) => !hidden(p) && !p.ownLine && p.count && p.countShort);
    if (!waiting.length) return {};
    if (waiting.length === 1) return { short: waiting[0].countShort, text: waiting[0].countText };
    return { short: `${waiting.reduce((n, p) => n + (p.count ?? 0), 0)} waiting`, text: waiting.map((p) => p.countText).join(", ") };
  };

  const isActive = (tab: ProjectTab) => tab.match.includes(section);
  // The link for this exact page is the current page. On a page further in, such as one render, it is the current section.
  const current = (tab: ProjectTab) => (!isActive(tab) ? undefined : pathname === tab.href ? ("page" as const) : ("true" as const));
  const activeGroup = groups.find((g) => g.match.includes(section) || g.pages.some(isActive)) ?? groups[0];
  const onLanding = activeGroup.match.includes(section);
  // The second row is always there, so the bar is the same height on every page and nothing moves between pages.
  // On an area with one page, such as Overview, it holds shortcuts to the pages used most.
  const shortcutKeys = ["brief", "rooms", "selections", "renders", "presentations", "orders", "tasks", "budget"];
  const shortcuts: ProjectGroup = { key: "shortcuts", label: "Shortcut", icon: "overview", href: activeGroup.href, match: [], pages: shortcutKeys.flatMap((k) => pages.filter((p) => p.key === k).map((p) => ({ ...p, section: undefined }))) };
  const rowGroup = activeGroup.pages.length > 1 ? activeGroup : shortcuts;

  // Moving between pages must not make the bar jump. The links do not scroll the page; here, when the bar is
  // pinned to the top, the page is put where the bar first pins, so the new page starts from its beginning
  // with the bar exactly where it was. When the header is still in view nothing moves at all.
  const lastPath = useRef(pathname);
  useEffect(() => {
    if (lastPath.current === pathname) return;
    lastPath.current = pathname;
    const nav = bar.current;
    const mark = nav?.previousElementSibling as HTMLElement | null;
    if (!nav || !mark) return;
    const pinAt = Number.parseFloat(getComputedStyle(nav).top) || 0;
    const pinnedFrom = mark.getBoundingClientRect().bottom + window.scrollY - pinAt + Number.parseFloat(getComputedStyle(nav).marginTop || "0");
    if (window.scrollY > pinnedFrom) window.scrollTo({ top: pinnedFrom, behavior: "instant" });
  }, [pathname]);

  // An area in the first row: icon and name, with a filled background when it is the current area. Hovering only
  // tints it, so it can never be mistaken for the current one.
  const areaClass = (active: boolean) =>
    cn(
      "inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-lg px-3 text-[14px] transition-colors pointer-coarse:h-10",
      focusRing,
      active ? "bg-muted font-semibold text-foreground ring-1 ring-inset ring-foreground/10" : "font-medium text-muted-foreground hover:bg-muted/60 hover:text-foreground",
    );

  return (
    <nav
      ref={bar}
      aria-label="Project sections"
      data-guide="project.menu"
      className="sticky top-(--tabs-top) z-20 -mx-5 mb-6 mt-4 border-b border-border/80 bg-background/90 px-5 backdrop-blur-md supports-[backdrop-filter]:bg-background/85 sm:-mx-10 sm:px-10 xl:-mx-14 xl:px-14"
    >
      {/* The areas, one tab each. A tab opens its area's own page, and the row under it shows the area's pages. */}
      <ScrollRow label="Project areas" className="h-13" listClassName="gap-1">
        {groups.map((group) => {
          const active = group === activeGroup;
          const needs = groupNeeds(group);
          const here = active && (group.pages.length === 1 ? isActive(group.pages[0]) : onLanding);
          return (
            <li key={group.key} className="flex shrink-0">
              <Link href={group.pages.length === 1 ? group.pages[0].href : group.href} scroll={false} aria-current={here ? "page" : active ? "true" : undefined} data-guide={`project.menu.${group.key}`} className={areaClass(active)}>
                <ProjectIcon name={group.icon} />
                {group.label}
                <Needs short={needs.short} text={needs.text} className={needs.short ? "font-medium text-clay" : undefined} />
              </Link>
            </li>
          );
        })}
      </ScrollRow>

      {/* The current area's pages, or shortcuts on an area with one page. */}
      <div className="border-t border-border/60">
        <PageMenu group={rowGroup} isActive={isActive} current={current} needsFor={needsFor} allPages={rowGroup === activeGroup ? { href: activeGroup.href, here: onLanding } : undefined} />
      </div>
    </nav>
  );
}
