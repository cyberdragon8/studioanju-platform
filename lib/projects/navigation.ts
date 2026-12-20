import type { ProjectGroup, ProjectTab } from "@/components/projects/workspace/project-chrome";

// A project's navigation: its areas and the pages in each. Pure, so the layout only has to place it and the tests
// can check that every page of a project has exactly one home. A new folder under app/(app)/projects/[projectId]
// needs a page here (or a place in an existing page's `match`).
//
// A count shows only when it means something is waiting on the studio, and always in words that say what it counts,
// such as "54 of 66 items chosen". Each has a one sentence tooltip. Plain totals, such as how many rooms there are,
// are never shown in the menu.

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export type ProjectNavigationCounts = {
  /** Ordering and invoices show trade cost, so they are only for people allowed to see costs. */
  showCosts: boolean;
  /** Selection items with no product chosen yet. */
  itemsToChoose: number;
  /** Every item in the selections schedule. Nothing is shown beside Selections when not given or when there are none. */
  itemsTotal?: number;
  unreadMessages: number;
  unreadMail: number;
  openAlerts: number;
  /** Open tasks past their due date. */
  overdueTasks: number;
  /** Items in published presentations the client has not answered yet. */
  approvalsWaiting: number;
  /** False until the photo tour's tables exist. Shown when not given. */
  photoTour?: boolean;
  /** Rooms in the project and how many have a render. Nothing is shown beside Progress when not given or when there are no rooms. */
  rooms?: { total: number; rendered: number };
  /** False until the site photo and listing tables exist. Shown when not given. */
  sitePhotos?: boolean;
  /** The project's plan, as on the overview's status line: On Track, or At Risk with how many items. Nothing is shown when not given. */
  plan?: { state: "on_track" | "at_risk" | "no_date"; risks: number };
};

/** An area's pages in their small sets, in order. Pages with no set are one set with no name. */
export function pageSections(pages: ProjectTab[]): { name?: string; pages: ProjectTab[] }[] {
  const out: { name?: string; pages: ProjectTab[] }[] = [];
  for (const page of pages) {
    const last = out.at(-1);
    if (last && last.name === page.section) last.pages.push(page);
    else out.push({ name: page.section, pages: [page] });
  }
  return out;
}

/**
 * The page that owns an address under the project, by its key. `rest` is the address after the project, split at
 * each "/", such as ["rooms", "r1", "schemes"]. A page can claim a deeper address with a pattern, such as
 * "rooms/*\/schemes", and a pattern wins over a page that claims only the first part.
 */
export function owningPage(pages: ProjectTab[], rest: string[]): string | undefined {
  const fits = (pattern: string) => {
    const parts = pattern.split("/");
    return parts.length <= rest.length && parts.every((part, i) => part === "*" || part === rest[i]);
  };
  const deep = pages.find((p) => p.match.some((m) => m.includes("/") && fits(m)));
  return (deep ?? pages.find((p) => p.match.includes(rest[0] ?? "")))?.key;
}

/**
 * Whether the menu's second row shows an area's small sets as dropdown buttons, such as The Space and The Look. An
 * area with one set, or with four pages or fewer, shows its pages as plain buttons instead.
 */
export function showsSetMenus(pages: ProjectTab[]): boolean {
  return pages.length > 4 && pageSections(pages).length > 1;
}

/** Names the small set some pages belong to, such as "The Look". The menu puts a divider and the name before each set. */
const section = (name: string, pages: ProjectTab[]): ProjectTab[] => pages.map((p) => ({ ...p, section: name }));

/** Progress waits on the studio until every room has a render, and says so as "3 of 14 rendered". */
function roomProgress(rooms: ProjectNavigationCounts["rooms"]) {
  if (!rooms?.total) return {};
  const { total, rendered } = rooms;
  // Rooms are not items, so these words stay beside Progress and are not added into the Design area's total.
  const words = `${rendered} of ${plural(total, "room", "rooms")} rendered`;
  return { ...needs(total - rendered, words, words, "All rooms rendered", "Rooms with at least one finished render."), ownLine: true };
}

/** The plan's status beside Timeline: At Risk in clay, kept out of the area's total, or On Track in sage. */
function planStatus(plan: ProjectNavigationCounts["plan"]) {
  const hint = "Whether everything on order should arrive before the installation day.";
  if (plan?.state === "at_risk") return { count: Math.max(1, plan.risks), countShort: "At Risk", countText: `At risk, ${plural(Math.max(1, plan.risks), "item", "items")} may arrive after installation`, countHint: hint, ownLine: true };
  if (plan?.state === "on_track") return { clearText: "On Track", countHint: hint };
  return {};
}

/** Selections waits on the studio until every item has a product, and says so as "54 of 66 items chosen". */
function itemsChosen(toChoose: number, total: number | undefined) {
  if (!total) return {};
  const chosen = Math.max(0, total - toChoose);
  const words = `${chosen} of ${plural(total, "item", "items")} chosen`;
  return { ...needs(toChoose, words, words, `All ${plural(total, "item", "items")} chosen`, "Items in the Selections schedule with a product chosen."), countTab: `${chosen} of ${total} chosen` };
}

/**
 * What a count means: the short words shown beside a page, the longer words read out by screen readers, the words
 * shown when nothing is waiting, and a one sentence tooltip on what is counted.
 */
function needs(count: number, short: string, long: string, clear: string | undefined, hint: string) {
  return count > 0 ? { count, countShort: short, countText: long, countHint: hint } : clear ? { clearText: clear, countHint: hint } : {};
}

export function projectNavigation(base: string, c: ProjectNavigationCounts): ProjectGroup[] {
  return [
    {
      key: "overview",
      label: "Overview",
      icon: "overview",
      href: base,
      match: [],
      pages: [{ key: "overview", label: "Overview", icon: "overview", description: "Where it stands and what is next.", href: base, match: [""] }],
    },
    {
      key: "design",
      href: `${base}/design`,
      match: ["design"],
      label: "Design",
      icon: "design",
      pages: [
        // In the order a designer works, in four small sets: the space, the look, the products, then seeing it.
        ...section("The Space", [
          { key: "brief", label: "Brief", icon: "brief", description: "What the client wants.", href: `${base}/brief`, match: ["brief"] },
          { key: "rooms", label: "Rooms", icon: "rooms", description: "Each room, its size and budget.", href: `${base}/rooms`, match: ["rooms"] },
          { key: "progress", label: "Progress", icon: "progress", description: "Where each room is up to.", href: `${base}/progress`, match: ["progress"], ...roomProgress(c.rooms) },
          { key: "plans", label: "Floor Plans", icon: "plans", description: "Floor plans and layouts.", href: `${base}/plans`, match: ["plans"] },
          ...(c.sitePhotos === false ? [] : [{ key: "photos", label: "Site Photos", icon: "photos", description: "The home as it is now.", href: `${base}/photos`, match: ["photos"] }]),
        ]),
        ...section("The Look", [
          { key: "inspiration", label: "Inspiration", icon: "inspiration", description: "Pictures and ideas for the look.", href: `${base}/inspiration`, match: ["inspiration"] },
          { key: "moodboard", label: "Moodboard", icon: "moodboard", description: "A board of the look.", href: `${base}/moodboard`, match: ["moodboard"] },
          { key: "schemes", label: "Schemes", icon: "schemes", description: "Ways to furnish each room.", href: `${base}/schemes`, match: ["schemes", "rooms/*/schemes"] },
        ]),
        ...section("The Products", [
          {
            key: "selections",
            label: "Selections",
            icon: "selections",
            description: "What each room needs.",
            href: `${base}/schedule`,
            match: ["schedule"],
            ...itemsChosen(c.itemsToChoose, c.itemsTotal),
          },
          { key: "finishes", label: "Finishes", icon: "finishes", description: "Paint, floors, stone and fabric.", href: `${base}/finishes`, match: ["finishes"] },
          { key: "samples", label: "Samples", icon: "samples", description: "Samples out and back.", href: `${base}/samples`, match: ["samples"] },
          { key: "fit", label: "Fit Check", icon: "fit", description: "Will each piece fit.", href: `${base}/fit`, match: ["fit"] },
        ]),
        ...section("See It", [
          { key: "renders", label: "Renders", icon: "renders", description: "Pictures of each finished room.", href: `${base}/renders`, match: ["renders"] },
          ...(c.photoTour === false ? [] : [{ key: "tour", label: "Photo Tour", icon: "tour", description: "Walk through each room in 360.", href: `${base}/tour`, match: ["tour"] }]),
          // Opens the latest floor plan in 3D, or Floor Plans with a note when there is none to show yet.
          { key: "view3d", label: "3D View", icon: "view3d", description: "Walk round the floor plan in 3D.", href: `${base}/3d`, match: ["3d", "plans/*/view"] },
        ]),
      ],
    },
    {
      key: "client",
      href: `${base}/client`,
      match: ["client"],
      label: "Client",
      icon: "client",
      pages: [
        ...section("Share", [
          { key: "presentations", label: "Presentations", icon: "presentations", description: "Show the client the design.", href: `${base}/presentations`, match: ["presentations"] },
          { key: "proposal", label: "Proposal and Agreement", icon: "proposal", description: "The proposal and the signed agreement.", href: `${base}/proposal`, match: ["proposal"] },
          {
            key: "approvals",
            label: "Approvals",
            icon: "approvals",
            description: "What the client has approved.",
            href: `${base}/approvals`,
            match: ["approvals"],
            ...needs(
              c.approvalsWaiting,
              `${plural(c.approvalsWaiting, "approval", "approvals")} waiting`,
              plural(c.approvalsWaiting, "item waiting on the client", "items waiting on the client"),
              "No approvals waiting",
              "Items in sent presentations the client has not answered yet.",
            ),
          },
        ]),
        ...section("Talk", [
          { key: "portal", label: "Portal", icon: "portal", description: "What the client can see.", href: `${base}/portal`, match: ["portal"] },
          {
            key: "messages",
            label: "Messages",
            icon: "messages",
            description: "Chat with the client in the portal.",
            href: `${base}/messages`,
            match: ["messages"],
            ...needs(c.unreadMessages, `${c.unreadMessages} unread`, plural(c.unreadMessages, "unread message", "unread messages"), "All read", "Client messages in the portal you have not read yet."),
          },
          {
            key: "mail",
            label: "Project Mail",
            icon: "mail",
            description: "Email with the client, suppliers and trades.",
            href: `${base}/mail`,
            match: ["mail"],
            ...needs(c.unreadMail, `${c.unreadMail} unread`, plural(c.unreadMail, "unread conversation", "unread conversations"), "All read", "Email conversations about this project you have not opened yet."),
          },
          { key: "meetings", label: "Meeting Notes", icon: "meetings", description: "Notes and actions.", href: `${base}/meetings`, match: ["meetings"] },
        ]),
      ],
    },
    {
      key: "budget",
      href: `${base}/finances`,
      // The area's tab opens the Budget page itself. Its page of tiles is still linked from the hover panel.
      primary: `${base}/budget`,
      match: ["finances"],
      label: "Budget",
      icon: "budget",
      pages: [
        { key: "budget", label: "Budget", icon: "budget", description: "The budget by room.", href: `${base}/budget`, match: ["budget"] },
        ...(c.showCosts ? [{ key: "invoices", label: "Invoices and Bills", icon: "invoices", description: "Invoices, bills and payments.", href: `${base}/money`, match: ["money"] }] : []),
        { key: "variations", label: "Variations", icon: "variations", description: "Changes to scope.", href: `${base}/variations`, match: ["variations"] },
        { key: "time", label: "Time", icon: "time", description: "Hours logged.", href: `${base}/time`, match: ["time"] },
      ],
    },
    {
      key: "delivery",
      href: `${base}/delivery`,
      match: ["delivery"],
      label: "Delivery",
      icon: "delivery",
      pages: [
        ...section("Order", [
          ...(c.showCosts ? [{ key: "orders", label: "Orders", icon: "orders", description: "Stock checks and orders.", href: `${base}/orders`, match: ["orders"] }] : []),
          {
            key: "alerts",
            label: "Price Alerts",
            icon: "alerts",
            description: "Price and stock changes.",
            href: `${base}/alerts`,
            match: ["alerts"],
            ...needs(
              c.openAlerts,
              `${plural(c.openAlerts, "change", "changes")} to check`,
              plural(c.openAlerts, "price or stock change to check", "price or stock changes to check"),
              "No changes",
              "Price or stock changes on chosen products that you have not checked.",
            ),
          },
        ]),
        ...section("On Site", [
          { key: "deliveries", label: "Deliveries", icon: "deliveries", description: "Tick off what arrives.", href: `${base}/receiving`, match: ["receiving"] },
          { key: "calendar", label: "Calendar", icon: "calendar", description: "Deliveries, installs and trade bookings.", href: `${base}/calendar`, match: ["calendar"] },
          { key: "visits", label: "Site Visits", icon: "visits", description: "Measures, notes and checklists.", href: `${base}/visits`, match: ["visits", "visit"] },
        ]),
      ],
    },
    {
      key: "project",
      href: `${base}/project`,
      match: ["project"],
      label: "Project",
      icon: "project",
      pages: [
        // Settings was its own page; its address now opens the pricing part of Details.
        { key: "details", label: "Details", icon: "details", description: "Name, client, dates and pricing.", href: `${base}/edit`, match: ["edit", "settings"] },
        {
          key: "tasks",
          label: "Tasks",
          icon: "tasks",
          description: "What needs doing, and by whom.",
          href: `${base}/tasks`,
          match: ["tasks"],
          ...needs(c.overdueTasks, `${plural(c.overdueTasks, "task", "tasks")} overdue`, plural(c.overdueTasks, "task overdue", "tasks overdue"), "No tasks overdue", "Open tasks past their due date."),
        },
        { key: "timeline", label: "Timeline", icon: "timeline", description: "Phases and tasks across the calendar.", href: `${base}/timeline`, match: ["timeline"], ...planStatus(c.plan) },
        { key: "documents", label: "Import", icon: "documents", description: "Bring in a proposal or specification.", href: `${base}/documents`, match: ["documents"] },
        { key: "team", label: "Team", icon: "team", description: "Who works on the project.", href: `${base}/team`, match: ["team"] },
        { key: "activity", label: "Activity", icon: "activity", description: "Everything that has happened.", href: `${base}/activity`, match: ["activity"] },
      ],
    },
  ];
}

