"use client";

import {
  Activity,
  BellRing,
  BookOpen,
  Box,
  CalendarDays,
  Camera,
  ChartGantt,
  Check,
  ChevronDown,
  ClipboardCheck,
  Clock,
  FileInput,
  FilePenLine,
  FileText,
  FolderKanban,
  House,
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
  PackageCheck,
  Palette,
  PencilRuler,
  Presentation,
  Rotate3d,
  Route,
  Receipt,
  Ruler,
  Scan,
  ScrollText,
  Sofa,
  SquarePen,
  SwatchBook,
  Truck,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { Menu } from "@base-ui/react/menu";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Breadcrumbs } from "@/components/shell/breadcrumbs";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { owningPage, pageSections, showsSetMenus } from "@/lib/projects/navigation";
import { cn } from "@/lib/utils";

/**
 * One page of a project. `match` lists the first part of the address after the project that belongs to the page,
 * with "" for the project's own page, or a deeper pattern such as "rooms/*\/schemes". A count is set only when
 * something on the page is waiting on the studio: it shows as words that say what is counted, such as "54 of 66 items
 * chosen", `countText` is read out in full by screen readers, `countHint` is a one sentence tooltip on what is
 * counted, and `countTab` is a shorter form for the area's tab. `section` names the small set the page belongs to
 * within its area, such as "The Look": the menu shows it as a dropdown button, and the area's page shows it as a
 * small heading. `ownLine` keeps a page's words out of the area's total, for words that count
 * something else, such as rooms rendered.
 */
export type ProjectTab = {
  key: string;
  label: string;
  icon: string;
  description: string;
  href: string;
  match: string[];
  count?: number;
  countShort?: string;
  countText?: string;
  countHint?: string;
  countTab?: string;
  clearText?: string;
  section?: string;
  ownLine?: boolean;
};


/**
 * A named set of project pages, such as Design. `href` is the area's own landing page, which shows its pages as
 * tiles; `match` names its folder. `primary` is set when the area has one main page, such as Budget: the area's tab
 * opens it straight away, and the landing page is linked at the end of the area's second row. A group with one page is a plain link.
 */
export type ProjectGroup = { key: string; label: string; icon: string; href: string; primary?: string; match: string[]; pages: ProjectTab[] };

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
  photos: House,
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
  deliveries: PackageCheck,
  calendar: CalendarDays,
  proposal: FilePenLine,
  view3d: Box,
  mail: Mail,
  visits: MapPin,
  alerts: BellRing,
  invoices: Receipt,
  variations: SquarePen,
  time: Clock,
  details: PencilRuler,
  tasks: ListTodo,
  timeline: ChartGantt,
  documents: FileInput,
  team: Users,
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

// The whole address after the project, split at each "/", such as ["rooms", "r1", "schemes"].
function useRest(base: string): string[] {
  const pathname = usePathname() ?? "";
  if (!pathname.startsWith(base)) return [];
  return pathname.slice(base.length).split("/").filter(Boolean);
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
function Needs({ short, text, hint, className }: { short?: string; text?: string; hint?: string; className?: string }) {
  if (!short) return null;
  return (
    <>
      <span aria-hidden title={hint} className={cn("whitespace-nowrap text-[12px] font-normal text-muted-foreground", className)}>
        {short}
      </span>
      {text ? <span className="sr-only">, {text}</span> : null}
    </>
  );
}

const focusRing = "outline-none focus-visible:ring-2 focus-visible:ring-ring/60";

type NeedsWords = { short?: string; text?: string; hint?: string };

/**
 * A row that scrolls sideways when it does not fit, with its edges fading where there is more to see. The current
 * item is brought into view when it starts off the edge, without moving the page itself.
 */
function ScrollRow({ label, children, className, listClassName, watch }: { label: string; children: ReactNode; className?: string; listClassName?: string; watch?: string }) {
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

// The second row's buttons match the area tabs: 36px high with 14px words, sized to their content.
const pill = "inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-[14px] transition-colors pointer-coarse:h-10";
const quietPill = "bg-card text-muted-foreground ring-1 ring-inset ring-border hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground";
const herePill = "bg-foreground font-medium text-background";
// The second row is 44px on every area: set buttons, page buttons and the Overview's next step are all 36px high, so
// nothing moves between areas.
const rowHeight = "flex min-h-11 items-center py-1";

// Each small set keeps one soft colour, used only for its pages' small icon tiles in its dropdown, so the sets read
// apart at a glance. Areas with no sets use slate. Whole class names, so Tailwind finds them.
const setTiles: Record<string, string> = {
  "The Space": "bg-slate/12 text-slate",
  "The Look": "bg-plum/12 text-plum",
  "The Products": "bg-ochre/12 text-ochre",
  "See It": "bg-olive/12 text-olive",
  Share: "bg-sage/12 text-sage",
  Talk: "bg-clay/12 text-clay",
  Order: "bg-ochre/12 text-ochre",
  "On Site": "bg-olive/12 text-olive",
};
const tileFor = (name?: string) => (name && setTiles[name]) || "bg-slate/12 text-slate";

/**
 * One page in a set's dropdown as a 36px row: its icon in a small tile in its set's soft colour, its name, what is
 * waiting on it in small clay words on the right, and a tick on the current page. What the page is for is in the
 * tooltip.
 */
function PageLine({ tab, here, needs }: { tab: ProjectTab; here: boolean; needs: NeedsWords }) {
  return (
    <>
      <span aria-hidden className={cn("flex size-6 items-center justify-center rounded-md", here ? "bg-foreground text-background" : tileFor(tab.section))}>
        <ProjectIcon name={tab.icon} className="size-3.5" />
      </span>
      <span className={cn("min-w-0 truncate text-[14px] leading-tight text-foreground", here && "font-medium")} title={`${tab.label}. ${needs.text ?? tab.clearText ?? tab.description}${tab.countHint ? ` ${tab.countHint}` : ""}`}>
        {tab.label}
      </span>
      <Needs short={needs.short} text={needs.text} className="max-w-40 truncate text-right font-medium text-clay" />
      {here ? <Check aria-hidden className="size-3.5 text-foreground/70" strokeWidth={2} /> : <span aria-hidden />}
    </>
  );
}

type RowProps = { isActive: (t: ProjectTab) => boolean; current: (t: ProjectTab) => "page" | "true" | undefined; needsFor: (t: ProjectTab) => NeedsWords };

/**
 * One small set of pages, such as The Look, as a one line button as wide as its words. A click, or Enter, Space or
 * the Down arrow, opens a plain dropdown of the set's pages; choosing a page, Escape or a click outside closes it.
 * When the current page is in the set the button is filled and shows that page's name ("The Space · Brief").
 * Otherwise what needs attention in the set shows after its name, such as "54 of 66 items chosen", only when
 * something does.
 */
function SetMenu({ name, pages, needs, open, onOpenChange, isActive, current, needsFor }: RowProps & { name: string; pages: ProjectTab[]; needs: NeedsWords; open: boolean; onOpenChange: (open: boolean) => void }) {
  const here = pages.find(isActive);
  const icon = (here ?? pages[0])?.icon ?? "design";
  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange} modal={false}>
      <DropdownMenuTrigger
        data-set-opener
        data-current-set={here ? "" : undefined}
        title={`${name}: ${pages.map((p) => p.label).join(", ")}`}
        className={cn(pill, "max-w-full gap-2", focusRing, here ? herePill : quietPill)}
      >
        <ProjectIcon name={icon} className={cn("size-4 shrink-0", here ? "opacity-90" : "opacity-80")} />
        <span className="font-medium">{name}</span>
        {here ? (
          <span className="min-w-0 truncate text-background/80">
            <span aria-hidden>· </span>
            {here.label}
          </span>
        ) : (
          <Needs short={needs.short} text={needs.text} hint={needs.hint} className="min-w-0 truncate font-medium text-clay" />
        )}
        <ChevronDown aria-hidden className={cn("size-3.5 shrink-0 opacity-70 transition-transform", open && "rotate-180")} strokeWidth={2} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" sideOffset={6} aria-label={`${name} pages`} className="w-auto min-w-56 max-w-[min(22rem,calc(100vw-1.5rem))] p-1">
        {pages.map((tab) => (
          <Menu.LinkItem
            key={tab.key}
            closeOnClick
            render={<Link href={tab.href} scroll={false} aria-current={current(tab)} />}
            className={cn("grid h-9 grid-cols-[1.5rem_minmax(0,1fr)_auto_0.875rem] items-center gap-2.5 rounded-md px-2 outline-none transition-colors hover:bg-muted focus:bg-muted pointer-coarse:h-10", isActive(tab) && "bg-muted/70")}
          >
            <PageLine tab={tab} here={isActive(tab)} needs={needsFor(tab)} />
          </Menu.LinkItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * The second row: the current area's pages, left aligned with 8px between buttons. An area with small sets, such as
 * Design, shows each set as a compact dropdown button (The Space, The Look, The Products, See It), and only one
 * dropdown is open at a time. An area with one set, or four pages or fewer, shows its pages as buttons of the same
 * height. An area whose tab opens a main page, such as Budget, ends with a button to the area's own page of tiles
 * ("All Budget Pages"), so that page always has a place in the menu. Nothing scrolls sideways: on a phone the buttons
 * go onto a second line.
 */
function PageRow({ group, onLanding, setNeeds, ...row }: RowProps & { group: ProjectGroup; onLanding: boolean; setNeeds: (pages: ProjectTab[]) => NeedsWords }) {
  const sets = pageSections(group.pages);
  const asMenus = showsSetMenus(group.pages);
  const [openSet, setOpenSet] = useState<string | null>(null);
  return (
    <div data-page-row data-guide="project.page-menu" className={cn(rowHeight, "flex-wrap gap-2")}>
      <ul aria-label={`${group.label} pages`} className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
        {asMenus
          ? sets.map((set) => {
              const name = set.name ?? group.label;
              return (
                <li key={name} className="flex min-w-0 max-w-full">
                  <SetMenu
                    name={name}
                    pages={set.pages}
                    needs={setNeeds(set.pages)}
                    open={openSet === name}
                    onOpenChange={(open) => setOpenSet((was) => (open ? name : was === name ? null : was))}
                    {...row}
                  />
                </li>
              );
            })
          : group.pages.map((tab) => {
              const here = row.isActive(tab);
              const needs = row.needsFor(tab);
              return (
                <li key={tab.key} className="flex">
                  <Link href={tab.href} scroll={false} aria-current={row.current(tab)} className={cn(pill, focusRing, here ? herePill : quietPill)}>
                    <ProjectIcon name={tab.icon} className={cn("size-4", here ? "opacity-90" : "opacity-80")} />
                    {tab.label}
                    <Needs short={needs.short} text={needs.text} hint={needs.hint} className={here ? "text-background/80" : "font-medium text-clay"} />
                  </Link>
                </li>
              );
            })}
        {group.primary ? (
          <li className="flex">
            <Link href={group.href} scroll={false} aria-current={onLanding ? "page" : undefined} data-guide="project.area-pages" className={cn(pill, focusRing, onLanding ? herePill : quietPill)}>
              <LayoutGrid aria-hidden className={cn("size-4 shrink-0", onLanding ? "opacity-90" : "opacity-80")} strokeWidth={1.7} />
              All {group.label} Pages
            </Link>
          </li>
        ) : null}
      </ul>
    </div>
  );
}

/**
 * A project's navigation, under its header. It stays at the top of the screen while scrolling.
 *
 * The first row has the project's areas as single tabs, each with an icon and what is waiting in it. The current area
 * has a filled background, and the row scrolls sideways on a phone. The second row holds the current area's pages:
 * each small set as a button that opens a dropdown of its pages when clicked, or the pages themselves when the area
 * is small. Nothing opens on hover. On the Overview it holds `overviewRow`, the next step and Activity, which
 * the layout gets from its @menurow slot so it is drawn on the server with the page.
 * The second row never scrolls sideways.
 */
export function ProjectTabs({ base, groups, overviewRow }: { base: string; groups: ProjectGroup[]; overviewRow?: ReactNode }) {
  const section = useSection(base);
  const rest = useRest(base);
  const pathname = usePathname();
  const bar = useRef<HTMLElement>(null);

  // Opening the Messages page marks the messages read, so the words go once it has been opened, until more arrive.
  const pages = groups.flatMap((g) => g.pages);
  const unread = pages.find((t) => t.key === "messages")?.count ?? 0;
  const [seenUnread, setSeenUnread] = useState(0);
  if (section === "messages" && unread && seenUnread !== unread) setSeenUnread(unread);
  const hidden = (tab: ProjectTab) => tab.key === "messages" && (section === "messages" || seenUnread === unread);
  const needsFor = (tab: ProjectTab): NeedsWords => (hidden(tab) || !tab.count ? {} : { short: tab.countShort, text: tab.countText, hint: tab.countHint });
  // The pages waiting on the studio among some pages. Words that count something else, such as rooms rendered, are
  // left out, but show on their own when nothing else is waiting and `ownLines` is set.
  const waitingIn = (list: ProjectTab[], ownLines: boolean) => {
    const shown = list.filter((p) => !hidden(p) && p.count && p.countShort);
    const items = shown.filter((p) => !p.ownLine);
    return items.length || !ownLines ? items : shown;
  };
  // An area's tab: one page's words in their short form, such as "54 of 66 chosen", or how many pages need the
  // studio, with each page's words in the tooltip. Counts of different things are never added together.
  const groupNeeds = (group: ProjectGroup): NeedsWords => {
    const waiting = waitingIn(group.pages, false);
    if (!waiting.length) return {};
    if (waiting.length === 1) return { short: waiting[0].countTab ?? waiting[0].countShort, text: waiting[0].countText, hint: waiting[0].countHint };
    const each = waiting.map((p) => `${p.label}: ${p.countText}.`).join(" ");
    return { short: `${waiting.length} pages need you`, text: each, hint: each };
  };
  // A set's button: what needs attention in the set, written in full, such as "54 of 66 items chosen".
  const setNeeds = (list: ProjectTab[]): NeedsWords => {
    const waiting = waitingIn(list, true);
    if (!waiting.length) return {};
    const text = waiting.map((p) => p.countText).join(", ");
    return { short: text, text, hint: waiting.map((p) => p.countHint).filter(Boolean).join(" ") };
  };

  // The page that owns this address. A deeper address can belong to another page, such as a room's schemes to Schemes.
  const owner = owningPage(pages, rest);
  const isActive = (tab: ProjectTab) => tab.key === owner;
  // The link for this exact page is the current page. On a page further in, such as one render, it is the current section.
  const current = (tab: ProjectTab) => (!isActive(tab) ? undefined : pathname === tab.href ? ("page" as const) : ("true" as const));
  const activeGroup = groups.find((g) => g.match.includes(section) || g.pages.some(isActive)) ?? groups[0];
  const onLanding = activeGroup.match.includes(section);
  // The second row is always there, so the bar is the same height on every page and nothing moves between pages.
  // On an area with one page, such as Overview, it holds the project's next step.
  const rowGroup = activeGroup.pages.length > 1 ? activeGroup : null;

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
          // An area with a main page, such as Budget, opens it from its tab, and the tab is the current page there.
          const tabHref = group.pages.length === 1 ? group.pages[0].href : (group.primary ?? group.href);
          const here = active && (group.pages.length === 1 ? isActive(group.pages[0]) : group.primary ? pathname === group.primary : onLanding);
          return (
            <li key={group.key} className="flex shrink-0">
              <Link
                href={tabHref}
                scroll={false}
                aria-current={here ? "page" : active ? "true" : undefined}
                data-guide={`project.menu.${group.key}`}
                className={areaClass(active)}
              >
                <ProjectIcon name={group.icon} />
                {group.label}
                <Needs short={needs.short} text={needs.text} hint={needs.hint} className={needs.short ? "font-medium text-clay" : undefined} />
              </Link>
            </li>
          );
        })}
      </ScrollRow>

      {/* The current area's pages in their sets, or the next step on the overview. */}
      <div className="border-t border-border/60">
        {rowGroup ? <PageRow key={rowGroup.key} group={rowGroup} onLanding={onLanding} setNeeds={setNeeds} isActive={isActive} current={current} needsFor={needsFor} /> : (
          <div data-page-row data-guide="project.page-menu" className={rowHeight}>
            {overviewRow}
          </div>
        )}
      </div>
    </nav>
  );
}
