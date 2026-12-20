"use client";

import {
  Activity,
  BellRing,
  BookOpen,
  Calendar,
  Camera,
  ChartGantt,
  Check,
  ChevronDown,
  ClipboardCheck,
  Clock,
  FileText,
  Files,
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
import { Menu } from "@base-ui/react/menu";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Breadcrumbs } from "@/components/shell/breadcrumbs";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { pageSections, showsSetMenus } from "@/lib/projects/navigation";
import { cn } from "@/lib/utils";

/**
 * One page of a project. `match` lists the first part of the address after the project that belongs to the page,
 * with "" for the project's own page. A count is set only when something on the page is waiting on the studio: it
 * shows as quiet words, such as "12 to choose", and `countText` is read out in full by screen readers. `section` names
 * the small set the page belongs to within its area, such as "Ideas": the menu shows each set as a dropdown button,
 * and the All Pages panel and the area's page show the name as a small heading. `ownLine` keeps a page's words out of the area's total,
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
  deliveries: Calendar,
  mail: Mail,
  visits: MapPin,
  alerts: BellRing,
  invoices: Receipt,
  variations: SquarePen,
  time: Clock,
  details: PencilRuler,
  tasks: ListTodo,
  timeline: ChartGantt,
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

const pill = "inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-[13px] transition-colors pointer-coarse:h-10";
const quietPill = "bg-card text-muted-foreground ring-1 ring-inset ring-border hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground";
const herePill = "bg-foreground font-medium text-background";

/**
 * One page as a line with its icon in a small tile, its name, what is waiting on it (or that nothing is) and a short
 * line on what it is for. The same line is used in a set's dropdown and in the big panel, so both read alike. The
 * status sits straight after the name; when the two would not fit on one line (`room` is the width the words have,
 * in pixels), it starts the second line instead. The short line is cut to fit, with the whole line as a tooltip. The
 * current page has a tick.
 */
function PageLine({ tab, here, needs, room = 200 }: { tab: ProjectTab; here: boolean; needs: NeedsWords; room?: number }) {
  const words = needs.short ?? tab.clearText;
  const status = needs.short ? (
    <span className="shrink-0 whitespace-nowrap text-[12px] font-medium text-clay">
      <span aria-hidden>{needs.short}</span>
      {needs.text ? <span className="sr-only">, {needs.text}</span> : null}
    </span>
  ) : tab.clearText ? (
    <span className="shrink-0 whitespace-nowrap text-[12px] text-sage">{tab.clearText}</span>
  ) : null;
  // A rough width for the name and the status, from the sizes they are set in, to tell whether they share a line.
  const together = !words || tab.label.length * 7.6 + 8 + words.length * 6.5 <= room - (here ? 28 : 0);
  return (
    <>
      <span aria-hidden className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg", here ? "bg-foreground text-background" : "bg-background text-foreground/80 ring-1 ring-border")}>
        <ProjectIcon name={tab.icon} className="size-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-baseline gap-2">
          <span className="truncate text-[14px] font-medium text-foreground">{tab.label}</span>
          {together ? status : null}
        </span>
        <span title={tab.description} className="flex min-w-0 items-baseline gap-1.5 text-[12.5px] leading-snug text-muted-foreground">
          {together ? null : status}
          <span className="truncate">{tab.description}</span>
        </span>
      </span>
      {here ? <Check aria-hidden className="size-4 shrink-0 text-foreground/70" strokeWidth={2} /> : null}
    </>
  );
}

type RowProps = { isActive: (t: ProjectTab) => boolean; current: (t: ProjectTab) => "page" | "true" | undefined; needsFor: (t: ProjectTab) => NeedsWords };

/**
 * One small set of pages, such as Ideas, as a compact button that opens a dropdown of its pages. When the current
 * page is in the set, the button is filled and names the page, such as "Ideas: Inspiration". What is waiting in the
 * set shows after it in clay, such as "66 to choose".
 */
function SetMenu({ name, pages, needs, isActive, current, needsFor }: RowProps & { name: string; pages: ProjectTab[]; needs: NeedsWords }) {
  const here = pages.find(isActive);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger data-set-opener data-current-set={here ? "" : undefined} className={cn(pill, focusRing, here ? herePill : quietPill)}>
        {here ? <ProjectIcon name={here.icon} className="size-3.5 opacity-90" /> : null}
        <span>
          {name}
          {here ? `: ${here.label}` : null}
        </span>
        <ChevronDown aria-hidden className="size-3.5 opacity-70" strokeWidth={2} />
        <Needs short={needs.short} text={needs.text} className={here ? "text-background/80" : "font-medium text-clay"} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" sideOffset={6} className="w-80 max-w-[calc(100vw-1.5rem)] p-1.5">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="px-2.5 pb-1.5 pt-1">{name}</DropdownMenuLabel>
          {pages.map((tab) => (
            <Menu.LinkItem
              key={tab.key}
              closeOnClick
              render={<Link href={tab.href} scroll={false} aria-current={current(tab)} />}
              className={cn("flex h-14 items-center gap-3 rounded-lg px-2.5 outline-none transition-colors hover:bg-muted focus:bg-muted", isActive(tab) && "bg-muted/70")}
            >
              <PageLine tab={tab} here={isActive(tab)} needs={needsFor(tab)} room={220} />
            </Menu.LinkItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// The big panel lays an area out in equal columns: one for each small set, or, for an area with no sets, its pages
// spread evenly over two or three. A column is 256px wide when there is room and never under 184px; when the
// window is too narrow for every column, they go two (then one) across.
const panelColumn = { wide: 256, least: 184 };
const panelPad = 24;
type PanelColumn = { name?: string; pages: ProjectTab[] };
type PanelSize = { cols: number; width: number };

function panelColumns(group: ProjectGroup): PanelColumn[] {
  const sets = pageSections(group.pages);
  if (sets.length > 1) return sets;
  const per = Math.ceil(group.pages.length / (group.pages.length <= 4 ? 2 : 3));
  return Array.from({ length: Math.ceil(group.pages.length / per) }, (_, i) => ({ pages: group.pages.slice(i * per, (i + 1) * per) }));
}

/** How many columns go across and how wide the panel is, kept 16px inside each side of the window. */
function panelSize(group: ProjectGroup, viewport: number): PanelSize {
  const room = viewport - 32;
  let cols = panelColumns(group).length;
  while (cols > 1 && cols * panelColumn.least + 2 * panelPad > room) cols = cols > 2 ? 2 : 1;
  return { cols, width: Math.min(cols * panelColumn.wide + 2 * panelPad, room) };
}

/**
 * The big menu: every page of an area in one panel, in equal columns split by thin lines, one for each small set
 * under its name and page count. Every row is the same height, so rows line up across the columns. Each page has its
 * icon, what is waiting and a line on what it is for; the current page has a tick. The header has the area's name
 * and a link to its own page of picture tiles, lined up with the columns. Opened by hovering an area's tab, or on a
 * touch screen by All Pages at the end of the second row.
 */
function AreaPanel({ group, size, onLanding, onPick, title, isActive, current, needsFor }: RowProps & { group: ProjectGroup; size: PanelSize; onLanding: boolean; onPick: () => void; title?: ReactNode }) {
  const columns = panelColumns(group);
  const named = columns.some((c) => c.name);
  const colWidth = (size.width - 2 * panelPad) / size.cols;
  // The words in a row have the column less its padding, the row's padding, the icon tile and the gap after it.
  const room = colWidth - 24 - 20 - 36 - 12;
  return (
    <div className="grid gap-4">
      <div className="flex items-center justify-between gap-3 px-3">
        <span className="pl-2.5">{title ?? <p className="text-[15px] font-semibold">{group.label}</p>}</span>
        <Link href={group.href} scroll={false} onClick={onPick} aria-current={onLanding ? "page" : undefined} className={cn("rounded-md px-2.5 py-0.5 text-[13px] font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline", focusRing)}>
          Open the {group.label} Page
        </Link>
      </div>
      <div className="grid" style={{ gridTemplateColumns: `repeat(${size.cols}, minmax(0, 1fr))` }}>
        {columns.map((column, i) => (
          <section
            key={column.name ?? i}
            aria-label={column.name ?? `${group.label} pages`}
            className={cn("min-w-0 px-3", i % size.cols !== 0 && "border-l border-border/70", i >= size.cols && "mt-4 border-t border-t-border/70 pt-4")}
          >
            {named ? (
              <p className="flex h-8 items-center gap-1.5 px-2.5 font-sans text-[12px] font-medium text-muted-foreground">
                {column.name}
                {column.name ? <span className="font-normal text-muted-foreground/70">{column.pages.length}</span> : null}
              </p>
            ) : null}
            <ul className="grid auto-rows-[3.5rem] gap-0.5">
              {column.pages.map((tab) => (
                <li key={tab.key} className="flex">
                  <Link
                    href={tab.href}
                    scroll={false}
                    aria-current={current(tab)}
                    onClick={onPick}
                    className={cn("flex min-w-0 flex-1 items-center gap-3 rounded-lg px-2.5 transition-colors hover:bg-muted", focusRing, isActive(tab) && "bg-muted ring-1 ring-inset ring-foreground/10")}
                  >
                    <PageLine tab={tab} here={isActive(tab)} needs={needsFor(tab)} room={room} />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

/** All Pages at the end of the second row, for touch screens, where an area's tab cannot be hovered. */
function AllPages({ group, onLanding, ...row }: RowProps & { group: ProjectGroup; onLanding: boolean }) {
  const [size, setSize] = useState<PanelSize | null>(null);
  return (
    <Popover open={!!size} onOpenChange={(open) => setSize(open ? panelSize(group, document.documentElement.clientWidth) : null)}>
      <PopoverTrigger data-guide="project.all-pages" className={cn(pill, focusRing, quietPill)}>
        <LayoutGrid aria-hidden className="size-3.5 opacity-80" strokeWidth={1.7} />
        All Pages
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={6} style={{ width: size?.width }} className="max-h-(--available-height) max-w-none overflow-y-auto overflow-x-hidden p-6">
        {size ? <AreaPanel group={group} size={size} onLanding={onLanding} onPick={() => setSize(null)} title={<PopoverTitle className="text-[15px] font-semibold">{group.label}: All Pages</PopoverTitle>} {...row} /> : null}
      </PopoverContent>
    </Popover>
  );
}

/**
 * The second row: the current area's pages. An area with small sets, such as Design, shows each set as a dropdown
 * button (Set Up, Ideas, Choose, Show). An area with one set, or four pages or fewer, shows its pages as buttons.
 * All Pages sits at the end on touch screens. Nothing scrolls sideways: on a phone the buttons go onto a second line.
 */
function PageRow({ group, onLanding, allPages, needsOf, compact, ...row }: RowProps & { group: ProjectGroup; onLanding: boolean; allPages: boolean; needsOf: (pages: ProjectTab[]) => NeedsWords; compact?: boolean }) {
  const sets = pageSections(group.pages);
  const asMenus = showsSetMenus(group.pages);
  // A long row of buttons drops its icons until there is room, so it stays on one line on a laptop.
  const long = group.pages.length > 4;
  return (
    <div data-page-row data-guide="project.page-menu" className="flex min-h-12 flex-wrap items-center gap-1.5 py-2">
      <ul aria-label={`${group.label} pages`} className="flex flex-wrap items-center gap-1.5">
        {asMenus
          ? sets.map((set) => (
              <li key={set.name ?? "pages"} className="flex">
                <SetMenu name={set.name ?? group.label} pages={set.pages} needs={needsOf(set.pages)} {...row} />
              </li>
            ))
          : group.pages.map((tab) => {
              const here = row.isActive(tab);
              const needs = row.needsFor(tab);
              return (
                <li key={tab.key} className="flex">
                  <Link href={tab.href} scroll={false} aria-current={row.current(tab)} className={cn(pill, focusRing, here ? herePill : quietPill)}>
                    <ProjectIcon name={tab.icon} className={cn("size-3.5", here ? "opacity-90" : "opacity-80", long && "hidden xl:block")} />
                    {tab.label}
                    <Needs short={needs.short} text={needs.text} className={cn(here ? "text-background/80" : "font-medium text-clay", compact && "hidden xl:inline")} />
                  </Link>
                </li>
              );
            })}
      </ul>
      {allPages ? (
        // A mouse opens the same panel by hovering the area's tab, so All Pages is only for touch screens.
        <div className="ml-auto flex pointer-fine:hidden">
          <AllPages group={group} onLanding={onLanding} {...row} />
        </div>
      ) : null}
    </div>
  );
}

/**
 * A project's navigation, under its header. It stays at the top of the screen while scrolling.
 *
 * The first row has the project's areas as single tabs, each with an icon and what is waiting in it. The current area
 * has a filled background, and the row scrolls sideways on a phone. The second row holds the current area's pages:
 * each small set as a dropdown button, or the pages themselves when the area is small, then All Pages, which opens
 * every page of the area in one big panel. On an area with one page, such as Overview, it holds shortcuts instead.
 * The second row never scrolls sideways.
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
  // What is waiting across some pages, for an area's tab or a set's button. Words that count something else, such as
  // rooms rendered, are left out of a total, but show on their own when nothing else is waiting.
  const needsOf = (list: ProjectTab[], ownLines = false): NeedsWords => {
    const shown = list.filter((p) => !hidden(p) && p.count && p.countShort);
    const items = shown.filter((p) => !p.ownLine);
    const waiting = items.length || !ownLines ? items : shown;
    if (!waiting.length) return {};
    if (waiting.length === 1) return { short: waiting[0].countShort, text: waiting[0].countText };
    return { short: `${waiting.reduce((n, p) => n + (p.count ?? 0), 0)} waiting`, text: waiting.map((p) => p.countText).join(", ") };
  };
  const groupNeeds = (group: ProjectGroup) => needsOf(group.pages);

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

  // The big panel of an area's pages, opened by resting the mouse on its tab or by the Down arrow on it. It sits under
  // the tab, inside the bar, so it is never cut off by the row of tabs scrolling sideways on a narrow window.
  const [panel, setPanel] = useState<{ key: string; left: number; top: number; arrow: number; size: PanelSize } | null>(null);
  const panelBox = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wait = (ms: number, then: () => void) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(then, ms);
  };
  const stopWaiting = () => void (timer.current && clearTimeout(timer.current));
  const closePanel = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    setPanel(null);
  }, []);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);
  // The panel lines up with the left edge of the row of areas, moving left only as far as it must to stay 16px inside
  // the window. A small arrow points up at the tab it belongs to.
  const openPanel = (key: string, tab: HTMLElement) => {
    const nav = bar.current;
    const group = groups.find((g) => g.key === key);
    if (!nav || !group) return;
    const viewport = document.documentElement.clientWidth;
    const size = panelSize(group, viewport);
    const from = nav.getBoundingClientRect();
    const at = tab.getBoundingClientRect();
    const rowLeft = nav.querySelector('[aria-label="Project areas"]')?.getBoundingClientRect().left ?? from.left;
    const left = Math.max(16, Math.min(rowLeft, viewport - 16 - size.width));
    const arrow = Math.max(20, Math.min(at.left + at.width / 2 - left, size.width - 20));
    setPanel({ key, left: left - from.left, top: at.bottom - from.top, arrow, size });
  };
  // A new window size would need the panel placed again, so it closes instead.
  useEffect(() => {
    if (!panel) return;
    window.addEventListener("resize", closePanel);
    return () => window.removeEventListener("resize", closePanel);
  }, [panel, closePanel]);
  // A click anywhere else, or Escape, closes the panel. Escape hands focus back to the area's tab.
  useEffect(() => {
    if (!panel) return;
    const onDown = (e: PointerEvent) => {
      const inside = e.target instanceof Node && (panelBox.current?.contains(e.target) || bar.current?.querySelector(`[data-area="${panel.key}"]`)?.contains(e.target));
      if (!inside) closePanel();
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const tab = bar.current?.querySelector<HTMLElement>(`[data-area="${panel.key}"]`);
      if (panelBox.current?.contains(document.activeElement) || tab === document.activeElement) tab?.focus();
      closePanel();
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [panel, closePanel]);
  // Arrow keys move through the panel's pages. Down from an area's tab goes into its panel.
  const onPanelKey = (e: KeyboardEvent<HTMLElement>) => {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
    const links = [...e.currentTarget.querySelectorAll<HTMLElement>("a")];
    if (!links.length) return;
    e.preventDefault();
    const at = links.indexOf(document.activeElement as HTMLElement);
    const next = e.key === "Home" ? 0 : e.key === "End" ? links.length - 1 : e.key === "ArrowDown" ? (at + 1) % links.length : (at - 1 + links.length) % links.length;
    links[next].focus();
  };
  const panelGroup = panel ? groups.find((g) => g.key === panel.key) : undefined;

  // Moving between pages must not make the bar jump. The links do not scroll the page; here, when the bar is
  // pinned to the top, the page is put where the bar first pins, so the new page starts from its beginning
  // with the bar exactly where it was. When the header is still in view nothing moves at all.
  const lastPath = useRef(pathname);
  useEffect(() => {
    if (lastPath.current === pathname) return;
    lastPath.current = pathname;
    setPanel(null);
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
      {/* The areas, one tab each. A tab opens its area's own page, and the row under it shows the area's pages.
          Resting the mouse on a tab, or Down on it, opens the big panel of the area's pages. */}
      <ScrollRow label="Project areas" className="h-13" listClassName="gap-1">
        {groups.map((group) => {
          const active = group === activeGroup;
          const needs = groupNeeds(group);
          const here = active && (group.pages.length === 1 ? isActive(group.pages[0]) : onLanding);
          const hasPanel = group.pages.length > 1;
          const shown = panel?.key === group.key;
          return (
            <li
              key={group.key}
              className="flex shrink-0"
              onPointerEnter={(e) => {
                if (e.pointerType !== "mouse") return;
                const tab = e.currentTarget;
                if (!hasPanel) return panel ? wait(150, closePanel) : stopWaiting();
                // Once a panel is open, moving along the tabs swaps it straight away.
                if (panel) {
                  stopWaiting();
                  if (!shown) openPanel(group.key, tab);
                } else wait(150, () => openPanel(group.key, tab));
              }}
              onPointerLeave={(e) => {
                if (e.pointerType !== "mouse") return;
                // A short grace time lets the mouse cross from the tab into the panel.
                if (panel) wait(200, closePanel);
                else stopWaiting();
              }}
            >
              <Link
                href={group.pages.length === 1 ? group.pages[0].href : group.href}
                scroll={false}
                aria-current={here ? "page" : active ? "true" : undefined}
                aria-expanded={hasPanel ? shown : undefined}
                aria-controls={shown ? "project-area-panel" : undefined}
                data-area={group.key}
                data-guide={`project.menu.${group.key}`}
                onClick={closePanel}
                onKeyDown={(e) => {
                  if (e.key !== "ArrowDown" || !hasPanel) return;
                  e.preventDefault();
                  openPanel(group.key, e.currentTarget);
                  requestAnimationFrame(() => panelBox.current?.querySelector<HTMLElement>("a")?.focus());
                }}
                className={areaClass(active)}
              >
                <ProjectIcon name={group.icon} />
                {group.label}
                <Needs short={needs.short} text={needs.text} className={needs.short ? "font-medium text-clay" : undefined} />
              </Link>
            </li>
          );
        })}
      </ScrollRow>

      {panelGroup && panel ? (
        <div
          ref={panelBox}
          id="project-area-panel"
          role="region"
          aria-label={`${panelGroup.label} pages`}
          onKeyDown={onPanelKey}
          onPointerEnter={stopWaiting}
          onPointerLeave={(e) => e.pointerType === "mouse" && wait(200, closePanel)}
          onBlur={(e) => {
            const to = e.relatedTarget as Node | null;
            if (!to || (!e.currentTarget.contains(to) && !bar.current?.querySelector(`[data-area="${panel.key}"]`)?.contains(to))) closePanel();
          }}
          style={{ left: panel.left, top: panel.top, width: panel.size.width }}
          // The clear band along its top keeps the mouse inside while it moves down from the tab.
          className="absolute z-30 pt-2 duration-100 animate-in fade-in-0 slide-in-from-top-1"
        >
          <span aria-hidden style={{ left: panel.arrow - 6 }} className="absolute top-[3px] z-10 size-3 rotate-45 rounded-tl-[3px] border-l border-t border-foreground/10 bg-popover" />
          <div className="max-h-[calc(100dvh-var(--tabs-top,0px)-7rem)] overflow-y-auto overflow-x-hidden rounded-xl bg-popover p-6 text-popover-foreground shadow-lg ring-1 ring-foreground/10">
            <AreaPanel group={panelGroup} size={panel.size} onLanding={panelGroup === activeGroup && onLanding} onPick={closePanel} isActive={isActive} current={current} needsFor={needsFor} />
          </div>
        </div>
      ) : null}

      {/* The current area's pages in their sets, or shortcuts on an area with one page. */}
      <div className="border-t border-border/60">
        <PageRow
          key={rowGroup.key}
          group={rowGroup}
          onLanding={onLanding}
          allPages={rowGroup === activeGroup}
          compact={rowGroup !== activeGroup}
          needsOf={(list) => needsOf(list, true)}
          isActive={isActive}
          current={current}
          needsFor={needsFor}
        />
      </div>
    </nav>
  );
}
