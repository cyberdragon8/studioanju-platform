"use client";

import {
  Activity,
  BellRing,
  BookOpen,
  Box,
  CalendarDays,
  Camera,
  ChartGantt,
  ArrowRight,
  Check,
  ChevronDown,
  CircleAlert,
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
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Breadcrumbs } from "@/components/shell/breadcrumbs";
import { DropdownMenu, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { owningPage, pageSections, showsSetMenus } from "@/lib/projects/navigation";
import { cn } from "@/lib/utils";

/**
 * One page of a project. `match` lists the first part of the address after the project that belongs to the page,
 * with "" for the project's own page, or a deeper pattern such as "rooms/*\/schemes". A count is set only when
 * something on the page is waiting on the studio: it shows as words that say what is counted, such as "54 of 66 items
 * chosen", `countText` is read out in full by screen readers, `countHint` is one sentence on what is counted,
 * and `countTab` is a shorter form for the area's tab. `section` names the small set the page belongs to
 * within its area, such as "The Look": the menu shows the name before the set's pages, and the hover panel and the
 * area's page show it as a small heading. `ownLine` keeps a page's words out of the area's total, for words that count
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
 * opens it straight away, and the landing page is linked from the hover panel. A group with one page is a plain link.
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

// The second row's buttons match the area tabs: 36px high with 14px words, sized to their content.
const pill = "inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-[14px] transition-colors pointer-coarse:h-10";
const quietPill = "bg-card text-muted-foreground ring-1 ring-inset ring-border hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground";
const herePill = "bg-foreground font-medium text-background";
// The second row is 44px on every area: set buttons, page buttons and the Overview's next step are all 36px high, so
// nothing moves between areas.
const rowHeight = "flex min-h-11 items-center py-1";

// Each small set keeps one soft colour, used for its pages' icon tiles and the thin line along its top, so the sets
// read apart at a glance. Areas with no sets use slate. Whole class names, so Tailwind finds them.
type SetLook = { tile: string; edge: string; about: string };
const setLooks: Record<string, SetLook> = {
  "The Space": { tile: "bg-slate/12 text-slate", edge: "shadow-[inset_0_2px_0_var(--slate)]", about: "Measure and plan" },
  "The Look": { tile: "bg-plum/12 text-plum", edge: "shadow-[inset_0_2px_0_var(--plum)]", about: "Ideas and schemes" },
  "The Products": { tile: "bg-ochre/12 text-ochre", edge: "shadow-[inset_0_2px_0_var(--ochre)]", about: "Choose and check" },
  "See It": { tile: "bg-olive/12 text-olive", edge: "shadow-[inset_0_2px_0_var(--olive)]", about: "Pictures and 3D" },
  Share: { tile: "bg-sage/12 text-sage", edge: "shadow-[inset_0_2px_0_var(--sage)]", about: "Send and sign" },
  Talk: { tile: "bg-clay/12 text-clay", edge: "shadow-[inset_0_2px_0_var(--clay)]", about: "Talk to the client" },
  Order: { tile: "bg-ochre/12 text-ochre", edge: "shadow-[inset_0_2px_0_var(--ochre)]", about: "Order and track prices" },
  "On Site": { tile: "bg-olive/12 text-olive", edge: "shadow-[inset_0_2px_0_var(--olive)]", about: "Arrivals and visits" },
};
const plainLook: SetLook = { tile: "bg-slate/12 text-slate", edge: "shadow-[inset_0_2px_0_var(--slate)]", about: "" };
const lookFor = (name?: string) => (name && setLooks[name]) || plainLook;

/**
 * One page as a row, about 52px high: its icon in a 32px tile in its set's soft colour, its name, and under it what is
 * waiting on it (in clay, with an icon) or, when nothing is, a short line on what it is for. It is used in the big
 * panel. Lines are short enough to fit the panel's width.
 */
const pageRowClass = "grid grid-cols-[2rem_minmax(0,1fr)_auto] items-center gap-3";

function PageLine({ tab, here, needs }: { tab: ProjectTab; here: boolean; needs: NeedsWords }) {
  const look = lookFor(tab.section);
  return (
    <>
      <span aria-hidden className={cn("flex size-8 items-center justify-center rounded-lg", here ? "bg-foreground text-background" : look.tile)}>
        <ProjectIcon name={tab.icon} className="size-4" />
      </span>
      <span className="grid min-w-0 gap-0.5">
        <span className="truncate text-[14px] font-medium leading-tight text-foreground">{tab.label}</span>
        {needs.short ? (
          <span className="flex min-w-0 items-center gap-1 text-[12px] font-medium leading-snug text-clay">
            <CircleAlert aria-hidden className="size-3 shrink-0" strokeWidth={2} />
            <span aria-hidden className="truncate">{needs.short}</span>
            {needs.text ? <span className="sr-only">, {needs.text}</span> : null}
          </span>
        ) : (
          <span className="block min-w-0 truncate text-[12px] leading-snug text-muted-foreground">{tab.description}</span>
        )}
      </span>
      {here ? <Check aria-hidden className="size-4 text-foreground/70" strokeWidth={2} /> : <span aria-hidden />}
    </>
  );
}

type RowProps = { isActive: (t: ProjectTab) => boolean; current: (t: ProjectTab) => "page" | "true" | undefined; needsFor: (t: ProjectTab) => NeedsWords };

/**
 * One small set of pages, such as The Look, as a one line button as wide as its words. Resting the mouse on it (after
 * 120ms), a click, Enter or the Down arrow opens a small plain dropdown of its pages; it waits 200ms before closing so
 * the mouse can move into it. It shows the set's name and how many pages it has, or, when the current page is in the
 * set, that page's name ("The Space · Brief") on a filled button. What needs attention in another set shows after its
 * name, such as "54 of 66 items chosen". The menu shows no tooltips.
 */
function SetMenu({ name, pages, needs, open, onOpenChange, isActive, current, needsFor }: RowProps & { name: string; pages: ProjectTab[]; needs: NeedsWords; open: boolean; onOpenChange: (open: boolean) => void }) {
  const here = pages.find(isActive);
  const icon = (here ?? pages[0])?.icon ?? "design";
  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange} modal={false}>
      <DropdownMenuTrigger
        openOnHover
        delay={120}
        closeDelay={200}
        data-set-opener
        data-current-set={here ? "" : undefined}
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
          <>
            <span aria-hidden className="text-[12px] text-muted-foreground/80">{pages.length}</span>
            <span className="sr-only">, {pages.length} pages</span>
            <Needs short={needs.short} text={needs.text} className="min-w-0 truncate font-medium text-clay" />
          </>
        )}
        <ChevronDown aria-hidden className="size-3.5 shrink-0 opacity-70" strokeWidth={2} />
      </DropdownMenuTrigger>
      {/* A small list, clearly simpler than the area's big panel: a thin heading, then one 36px row per page with a
          small plain icon, no tinted tiles and no coloured lines. It fades and slides 4px in over 120ms. */}
      <Menu.Portal>
        <Menu.Positioner align="start" side="bottom" sideOffset={4} className="isolate z-50 outline-none">
          <Menu.Popup
            aria-label={`${name} pages`}
            className="w-max min-w-[max(15rem,var(--anchor-width))] max-w-[min(20rem,calc(100vw-1.5rem))] origin-(--transform-origin) rounded-lg bg-popover p-2 text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-none transition-[opacity,translate] duration-[120ms] ease-out data-[ending-style]:-translate-y-1 data-[ending-style]:opacity-0 data-[starting-style]:-translate-y-1 data-[starting-style]:opacity-0"
          >
            <div aria-hidden className="mb-1 border-b border-border/70 px-2 pb-1.5 pt-0.5 text-[12px] font-medium text-muted-foreground">
              {name}
            </div>
            {pages.map((tab) => {
              const on = isActive(tab);
              const words = needsFor(tab);
              return (
                <Menu.LinkItem
                  key={tab.key}
                  closeOnClick
                  render={<Link href={tab.href} scroll={false} aria-current={current(tab)} />}
                  className="relative grid h-9 grid-cols-[1rem_minmax(0,1fr)_auto_0.875rem] items-center gap-2.5 rounded-[6px] px-2 text-[14px] text-foreground outline-none transition-colors hover:bg-muted focus:bg-muted data-highlighted:bg-muted"
                >
                  {on ? <span aria-hidden className="absolute inset-y-2 left-0 w-0.5 rounded-full bg-brand" /> : null}
                  <ProjectIcon name={tab.icon} className="size-4 text-muted-foreground" />
                  <span className={cn("min-w-0 truncate", on && "font-medium")}>{tab.label}</span>
                  <Needs short={words.short} text={words.text} className="max-w-36 truncate text-right text-clay" />
                  {on ? <Check aria-hidden className="size-3.5 text-foreground/70" strokeWidth={2} /> : <span aria-hidden />}
                </Menu.LinkItem>
              );
            })}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </DropdownMenu>
  );
}

// The big panel lays an area out in equal columns: one for each small set, or, for an area with no sets, its pages
// spread evenly over two or three. A column is 272px wide when there is room and never under 184px; when the
// window is too narrow for every column, they go two (then one) across.
const panelColumn = { wide: 316, least: 200 };
const panelPad = 20;
const panelGap = 12;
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
  const across = (n: number, each: number) => n * each + (n - 1) * panelGap + 2 * panelPad;
  while (cols > 1 && across(cols, panelColumn.least) > room) cols = cols > 2 ? 2 : 1;
  return { cols, width: Math.min(across(cols, panelColumn.wide), room) };
}

/**
 * The big menu: every page of an area in one panel. Each small set is a soft rounded card of equal width, with a thin
 * line in its colour along the top, its name and a few words on what it is for, then its pages as rows of the same
 * height, so rows line up across the cards. The header has the area's icon and name, and a small button to open the
 * area's own page of picture tiles. Opened by hovering an area's tab, or on a touch screen by All Pages at the end of
 * the second row.
 */
function AreaPanel({ group, size, onLanding, onPick, title, isActive, current, needsFor }: RowProps & { group: ProjectGroup; size: PanelSize; onLanding: boolean; onPick: () => void; title?: ReactNode }) {
  const columns = panelColumns(group);
  const named = columns.some((c) => c.name);
  return (
    <div className="grid gap-3">
      <div className="flex items-center justify-between gap-3">
        <span className="flex min-w-0 items-center gap-2">
          <ProjectIcon name={group.icon} className="size-4 text-muted-foreground" />
          {title ?? <p className="text-[15px] font-semibold">{group.label}</p>}
        </span>
        <Link
          href={group.href}
          scroll={false}
          onClick={onPick}
          aria-current={onLanding ? "page" : undefined}
          className={cn("inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md bg-card px-3 text-[13px] font-medium text-foreground ring-1 ring-inset ring-foreground/15 transition-colors hover:bg-muted hover:ring-foreground/30", focusRing)}
        >
          {group.primary ? `All ${group.label} Pages` : `Open the ${group.label} Page`}
          <ArrowRight aria-hidden className="size-3.5 text-muted-foreground" strokeWidth={1.8} />
        </Link>
      </div>
      <div className="grid" style={{ gridTemplateColumns: `repeat(${size.cols}, minmax(0, 1fr))`, gap: panelGap }}>
        {columns.map((column, i) => {
          const look = lookFor(column.name);
          return (
            <section key={column.name ?? i} aria-label={column.name ?? `${group.label} pages`} className={cn("min-w-0 overflow-hidden rounded-xl bg-muted/45 p-1.5 ring-1 ring-inset ring-border/60", named && look.edge)}>
              {named ? (
                <p className="grid gap-0.5 px-2.5 pb-1.5 pt-2">
                  <span className="text-[13px] font-medium text-foreground">{column.name}</span>
                  {look.about ? <span className="text-[12px] text-muted-foreground">{look.about}</span> : null}
                </p>
              ) : null}
              <ul className="grid auto-rows-[3.25rem] grid-cols-[minmax(0,1fr)] gap-0.5">
                {column.pages.map((tab) => (
                  <li key={tab.key} className="flex min-w-0">
                    <Link
                      href={tab.href}
                      scroll={false}
                      aria-current={current(tab)}
                      onClick={onPick}
                      className={cn(pageRowClass, "min-w-0 flex-1 rounded-lg px-2.5 transition-colors hover:bg-card hover:shadow-[var(--shadow-soft)]", focusRing, isActive(tab) && "bg-card ring-1 ring-inset ring-foreground/10")}
                    >
                      <PageLine tab={tab} here={isActive(tab)} needs={needsFor(tab)} />
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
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
      <PopoverContent align="end" sideOffset={6} style={{ width: size?.width }} className="max-h-(--available-height) max-w-none overflow-y-auto overflow-x-hidden p-5">
        {size ? <AreaPanel group={group} size={size} onLanding={onLanding} onPick={() => setSize(null)} title={<PopoverTitle className="text-[15px] font-semibold">{group.label}: All Pages</PopoverTitle>} {...row} /> : null}
      </PopoverContent>
    </Popover>
  );
}

/**
 * The second row: the current area's pages, left aligned with 8px between buttons. An area with small sets, such as
 * Design, shows each set as a compact dropdown button (The Space, The Look, The Products, See It). An area with one
 * set, or four pages or fewer, shows its pages as buttons of the same height. All Pages sits at the end on touch
 * screens. Nothing scrolls sideways: on a phone the buttons go onto a second line.
 */
function PageRow({ group, onLanding, setNeeds, ...row }: RowProps & { group: ProjectGroup; onLanding: boolean; setNeeds: (pages: ProjectTab[]) => NeedsWords }) {
  const sets = pageSections(group.pages);
  const asMenus = showsSetMenus(group.pages);
  // Only one set's dropdown is open at a time.
  const [openSet, setOpenSet] = useState<string | null>(null);
  return (
    <div data-page-row data-guide="project.page-menu" className={cn(rowHeight, "flex-wrap gap-2")}>
      <ul aria-label={`${group.label} pages`} className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
        {asMenus
          ? sets.map((set) => (
              <li key={set.name ?? "pages"} className="flex min-w-0 max-w-full">
                <SetMenu
                  name={set.name ?? group.label}
                  pages={set.pages}
                  needs={setNeeds(set.pages)}
                  open={openSet === (set.name ?? group.label)}
                  onOpenChange={(open) => {
                    const name = set.name ?? group.label;
                    setOpenSet((was) => (open ? name : was === name ? null : was));
                  }}
                  {...row}
                />
              </li>
            ))
          : group.pages.map((tab) => {
              const here = row.isActive(tab);
              const needs = row.needsFor(tab);
              return (
                <li key={tab.key} className="flex">
                  <Link href={tab.href} scroll={false} aria-current={row.current(tab)} className={cn(pill, focusRing, here ? herePill : quietPill)}>
                    <ProjectIcon name={tab.icon} className={cn("size-4", here ? "opacity-90" : "opacity-80")} />
                    {tab.label}
                    <Needs short={needs.short} text={needs.text} className={here ? "text-background/80" : "font-medium text-clay"} />
                  </Link>
                </li>
              );
            })}
      </ul>
      {/* A mouse opens the same panel by hovering the area's tab, so All Pages is only for touch screens. */}
      <div className="flex pointer-fine:hidden">
        <AllPages group={group} onLanding={onLanding} {...row} />
      </div>
    </div>
  );
}

/**
 * A project's navigation, under its header. It stays at the top of the screen while scrolling.
 *
 * The first row has the project's areas as single tabs, each with an icon and what is waiting in it. The current area
 * has a filled background, and the row scrolls sideways on a phone. The second row holds the current area's pages:
 * each small set as a dropdown button, or the pages themselves when the area is small, then All Pages, which opens
 * every page of the area in one big panel. On the Overview it holds `overviewRow`, the next step and Activity, which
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
  const needsFor = (tab: ProjectTab): NeedsWords => (hidden(tab) || !tab.count ? {} : { short: tab.countShort, text: tab.countText });
  // The pages waiting on the studio among some pages. Words that count something else, such as rooms rendered, are
  // left out, but show on their own when nothing else is waiting and `ownLines` is set.
  const waitingIn = (list: ProjectTab[], ownLines: boolean) => {
    const shown = list.filter((p) => !hidden(p) && p.count && p.countShort);
    const items = shown.filter((p) => !p.ownLine);
    return items.length || !ownLines ? items : shown;
  };
  // An area's tab: one page's words in their short form, such as "54 of 66 chosen", or how many pages need the
  // studio, with each page's words read out to screen readers. Counts of different things are never added together.
  const groupNeeds = (group: ProjectGroup): NeedsWords => {
    const waiting = waitingIn(group.pages, false);
    if (!waiting.length) return {};
    if (waiting.length === 1) return { short: waiting[0].countTab ?? waiting[0].countShort, text: waiting[0].countText };
    const each = waiting.map((p) => `${p.label}: ${p.countText}.`).join(" ");
    return { short: `${waiting.length} pages need you`, text: each };
  };
  // A set's button: what needs attention in the set, written in full, such as "54 of 66 items chosen".
  const setNeeds = (list: ProjectTab[]): NeedsWords => {
    const waiting = waitingIn(list, true);
    if (!waiting.length) return {};
    const text = waiting.map((p) => p.countText).join(", ");
    return { short: text, text };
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
          // An area with a main page, such as Budget, opens it from its tab, and the tab is the current page there.
          const tabHref = group.pages.length === 1 ? group.pages[0].href : (group.primary ?? group.href);
          const here = active && (group.pages.length === 1 ? isActive(group.pages[0]) : group.primary ? pathname === group.primary : onLanding);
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
                href={tabHref}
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
          <div className="max-h-[calc(100dvh-var(--tabs-top,0px)-7rem)] overflow-y-auto overflow-x-hidden rounded-xl bg-popover p-5 text-popover-foreground shadow-lg ring-1 ring-foreground/10">
            <AreaPanel group={panelGroup} size={panel.size} onLanding={panelGroup === activeGroup && onLanding} onPick={closePanel} isActive={isActive} current={current} needsFor={needsFor} />
          </div>
        </div>
      ) : null}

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
