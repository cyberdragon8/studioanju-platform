import type { ProjectGroup, ProjectTab } from "@/components/projects/workspace/project-chrome";

// A project's navigation: its areas and the pages in each. Pure, so the layout only has to place it and the tests
// can check that every page of a project has exactly one home. A new folder under app/(app)/projects/[projectId]
// needs a page here (or a place in an existing page's `match`).
//
// A count shows only when it means something is waiting on the studio, and always in words, such as "12 to choose".
// Plain totals, such as how many rooms there are, are never shown in the menu.

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export type ProjectNavigationCounts = {
  /** Ordering and invoices show trade cost, so they are only for people allowed to see costs. */
  showCosts: boolean;
  /** Selection items with no product chosen yet. */
  itemsToChoose: number;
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
 * Whether the menu's second row shows an area's small sets as dropdown buttons, such as Set Up and Ideas. An area
 * with one set, or with four pages or fewer, shows its pages as buttons instead.
 */
export function showsSetMenus(pages: ProjectTab[]): boolean {
  return pages.length > 4 && pageSections(pages).length > 1;
}

/** Names the small set some pages belong to, such as "Ideas". The menu puts a divider between sets. */
const section = (name: string, pages: ProjectTab[]): ProjectTab[] => pages.map((p) => ({ ...p, section: name }));

/** Progress waits on the studio until every room has a render, and says so as "3 of 14 rendered". */
function roomProgress(rooms: ProjectNavigationCounts["rooms"]) {
  if (!rooms?.total) return {};
  const { total, rendered } = rooms;
  // Rooms are not items, so these words stay beside Progress and are not added into the Design area's total.
  return { ...needs(total - rendered, `${rendered} of ${total} rendered`, `${rendered} of ${plural(total, "room", "rooms")} rendered`, "All rooms rendered"), ownLine: true };
}

/** The plan's status beside Timeline: At Risk in clay, kept out of the area's total, or On Track in sage. */
function planStatus(plan: ProjectNavigationCounts["plan"]) {
  if (plan?.state === "at_risk") return { count: Math.max(1, plan.risks), countShort: "At Risk", countText: `At risk, ${plural(Math.max(1, plan.risks), "item", "items")} may arrive after installation`, ownLine: true };
  if (plan?.state === "on_track") return { clearText: "On Track" };
  return {};
}

/** What a count means, as the short words shown beside a page, and the longer words read out by screen readers. */
function needs(count: number, short: string, long: string, clear?: string) {
  return count > 0 ? { count, countShort: short, countText: long } : clear ? { clearText: clear } : {};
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
        // In the order a designer works, in four small sets: set up, ideas, choose, then show the client.
        ...section("Set Up", [
          { key: "brief", label: "Brief", icon: "brief", description: "What the client wants.", href: `${base}/brief`, match: ["brief"] },
          { key: "rooms", label: "Rooms", icon: "rooms", description: "Each room, its size and budget.", href: `${base}/rooms`, match: ["rooms"] },
          { key: "progress", label: "Progress", icon: "progress", description: "Where each room is up to.", href: `${base}/progress`, match: ["progress"], ...roomProgress(c.rooms) },
          { key: "plans", label: "Plans", icon: "plans", description: "Floor plans and layouts.", href: `${base}/plans`, match: ["plans"] },
          ...(c.sitePhotos === false ? [] : [{ key: "photos", label: "Site Photos", icon: "photos", description: "The home as it is now.", href: `${base}/photos`, match: ["photos"] }]),
        ]),
        ...section("Ideas", [
          { key: "inspiration", label: "Inspiration", icon: "inspiration", description: "Pictures and ideas for the look.", href: `${base}/inspiration`, match: ["inspiration"] },
          { key: "moodboard", label: "Moodboard", icon: "moodboard", description: "A board of the look.", href: `${base}/moodboard`, match: ["moodboard"] },
          { key: "schemes", label: "Schemes", icon: "schemes", description: "Ways to furnish each room.", href: `${base}/schemes`, match: ["schemes"] },
        ]),
        ...section("Choose", [
          {
            key: "selections",
            label: "Selections",
            icon: "selections",
            description: "What each room needs.",
            href: `${base}/schedule`,
            match: ["schedule"],
            ...needs(c.itemsToChoose, `${c.itemsToChoose} to choose`, plural(c.itemsToChoose, "item to choose", "items to choose"), "Nothing to choose"),
          },
          { key: "finishes", label: "Finishes", icon: "finishes", description: "Paint, floors, stone and fabric.", href: `${base}/finishes`, match: ["finishes"] },
          { key: "samples", label: "Samples", icon: "samples", description: "Samples out and back.", href: `${base}/samples`, match: ["samples"] },
          { key: "fit", label: "Fit Check", icon: "fit", description: "Will each piece fit.", href: `${base}/fit`, match: ["fit"] },
        ]),
        ...section("Show", [
          { key: "renders", label: "Renders", icon: "renders", description: "Pictures of each finished room.", href: `${base}/renders`, match: ["renders"] },
          ...(c.photoTour === false ? [] : [{ key: "tour", label: "Photo Tour", icon: "tour", description: "Walk through each room in 360.", href: `${base}/tour`, match: ["tour"] }]),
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
        ...section("Present", [
          { key: "presentations", label: "Presentations", icon: "presentations", description: "Show the client the design.", href: `${base}/presentations`, match: ["presentations"] },
          {
            key: "approvals",
            label: "Approvals",
            icon: "approvals",
            description: "The proposal and approvals.",
            href: `${base}/approvals`,
            match: ["approvals", "proposal"],
            ...needs(c.approvalsWaiting, `${c.approvalsWaiting} waiting`, plural(c.approvalsWaiting, "item waiting on the client", "items waiting on the client"), "Nothing waiting"),
          },
        ]),
        ...section("Talk", [
          { key: "portal", label: "Portal", icon: "portal", description: "What the client can see.", href: `${base}/portal`, match: ["portal"] },
          {
            key: "messages",
            label: "Messages",
            icon: "messages",
            description: "Talk with the client.",
            href: `${base}/messages`,
            match: ["messages"],
            ...needs(c.unreadMessages, `${c.unreadMessages} unread`, plural(c.unreadMessages, "unread message", "unread messages"), "All read"),
          },
          { key: "meetings", label: "Meeting Notes", icon: "meetings", description: "Notes and actions.", href: `${base}/meetings`, match: ["meetings"] },
        ]),
      ],
    },
    {
      key: "budget",
      href: `${base}/finances`,
      match: ["finances"],
      label: "Budget",
      icon: "budget",
      pages: [
        { key: "budget", label: "Budget", icon: "budget", description: "The budget by room.", href: `${base}/budget`, match: ["budget"] },
        ...(c.showCosts ? [{ key: "invoices", label: "Invoices", icon: "invoices", description: "Invoices, bills and payments.", href: `${base}/money`, match: ["money"] }] : []),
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
            key: "mail",
            label: "Supplier Mail",
            icon: "mail",
            description: "Email with suppliers.",
            href: `${base}/mail`,
            match: ["mail"],
            ...needs(c.unreadMail, `${c.unreadMail} unread`, plural(c.unreadMail, "unread conversation", "unread conversations"), "All read"),
          },
          {
            key: "alerts",
            label: "Price Alerts",
            icon: "alerts",
            description: "Price and stock changes.",
            href: `${base}/alerts`,
            match: ["alerts"],
            ...needs(c.openAlerts, `${c.openAlerts} to check`, plural(c.openAlerts, "price alert to check", "price alerts to check"), "No changes"),
          },
        ]),
        ...section("On Site", [
          { key: "deliveries", label: "Deliveries", icon: "deliveries", description: "Arrivals and the calendar.", href: `${base}/receiving`, match: ["receiving", "calendar"] },
          { key: "visits", label: "Site Visits", icon: "visits", description: "Measures and site photos.", href: `${base}/visits`, match: ["visits", "visit"] },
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
        { key: "details", label: "Details", icon: "details", description: "Name, client, dates and pricing.", href: `${base}/edit`, match: ["edit"] },
        {
          key: "tasks",
          label: "Tasks",
          icon: "tasks",
          description: "What needs doing, and by whom.",
          href: `${base}/tasks`,
          match: ["tasks"],
          ...needs(c.overdueTasks, `${c.overdueTasks} overdue`, plural(c.overdueTasks, "overdue task", "overdue tasks"), "None overdue"),
        },
        { key: "timeline", label: "Timeline", icon: "timeline", description: "Phases and tasks across the calendar.", href: `${base}/timeline`, match: ["timeline"], ...planStatus(c.plan) },
        { key: "documents", label: "Documents", icon: "documents", description: "Contracts and files.", href: `${base}/documents`, match: ["documents"] },
        { key: "team", label: "Team", icon: "team", description: "Who works on the project.", href: `${base}/team`, match: ["team"] },
        { key: "settings", label: "Settings", icon: "settings", description: "Stage and pricing.", href: `${base}/settings`, match: ["settings"] },
        { key: "activity", label: "Activity", icon: "activity", description: "Everything that has happened.", href: `${base}/activity`, match: ["activity"] },
      ],
    },
  ];
}

