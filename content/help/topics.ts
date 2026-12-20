import { getArticle, type HelpArticle } from "./registry";

// The Help Centre home's Browse by Topic tiles, and the topic pages at /help/topic/[slug]. Every article sits in
// exactly one topic (tests/help-topics.test.ts checks it). Guides are listed most useful first: the first three
// show on the tile. Pictures are Learn step ids, so pnpm learn:capture keeps them current.

export type HelpTopic = {
  slug: string;
  /** Title Case, two or three words. */
  name: string;
  /** The name clients see, where the studio's name would not make sense to them. */
  clientName?: string;
  /** One short line for the topic page. */
  intro: string;
  /** The Learn step whose picture shows this part of the studio. */
  picture: string;
  /** A Learn icon name, shown before the first capture. */
  icon: string;
  /** Article slugs, most useful first. */
  articles: string[];
};

export const helpTopics: HelpTopic[] = [
  {
    slug: "getting-started",
    name: "Getting Started",
    intro: "Find your way around, sign in and get help.",
    picture: "getting-around.menu",
    icon: "compass",
    articles: ["getting-started", "dashboard", "search", "inbox", "learn", "signing-in", "passkeys", "keyboard-shortcuts", "whats-new", "contacting-support"],
  },
  {
    slug: "projects",
    name: "Projects",
    intro: "Set up a project, plan the work and keep it on track.",
    picture: "brief-plans.brief",
    icon: "folder-plus",
    articles: ["project-setup", "projects", "tasks", "timeline", "planning-and-deadlines", "site-visits", "site-photos", "meeting-notes", "email", "importing-a-document"],
  },
  {
    slug: "inspiration-and-design",
    name: "Inspiration and Design",
    intro: "Collect ideas, build moodboards and show the look.",
    picture: "inspiration.grid",
    icon: "image",
    articles: ["inspiration", "room-schemes", "renders", "style-profiles-and-moodboards", "pinterest-boards"],
  },
  {
    slug: "selections",
    name: "Selections",
    intro: "Choose products for each room and stay on budget.",
    picture: "selections.schedule",
    icon: "layers",
    articles: ["selections", "schedules", "client-pricing", "schedule-views", "best-margin-within-budget", "budget-rebalancer", "fit-check", "price-alerts", "schedule-components", "schedule-fields-and-codes", "schedule-import-export"],
  },
  {
    slug: "suppliers-and-products",
    name: "Suppliers and Products",
    intro: "Set up suppliers and keep your catalogue full.",
    picture: "catalogue.search",
    icon: "package",
    articles: ["catalogue", "suppliers", "add-from-a-link", "importing-products", "trade-pricing", "price-lists", "web-clipper", "finishes", "samples", "find-similar", "favourites-and-templates"],
  },
  {
    slug: "clients-and-proposals",
    name: "Clients and Proposals",
    clientName: "Your Designs",
    intro: "Win the job, present your ideas and get sign off.",
    picture: "proposals.send",
    icon: "handshake",
    articles: ["leads", "proposals", "presentations", "clients", "signatures", "variations", "one-time-links", "client-home", "viewing-a-presentation"],
  },
  {
    slug: "orders-and-deliveries",
    name: "Orders and Deliveries",
    intro: "Order from suppliers and track what is arriving.",
    picture: "orders.orders",
    icon: "truck",
    articles: ["ordering", "delivery-calendar", "receiving", "supplier-deposits"],
  },
  {
    slug: "money",
    name: "Money",
    clientName: "Payments",
    intro: "Invoices, budgets, profit and getting paid.",
    picture: "finance.overview",
    icon: "receipt",
    articles: ["invoices-and-bills", "budgets-and-margin", "finance", "card-payments", "payment-reminders", "cash-flow", "time-tracking", "margin-guardrails", "reports"],
  },
  {
    slug: "team-and-settings",
    name: "Team and Settings",
    intro: "Invite your team and set up the studio your way.",
    picture: "team.team",
    icon: "building",
    articles: ["team", "roles-and-permissions", "studio-branding", "connecting-xero", "project-templates", "weekly-summary", "trends"],
  },
  {
    slug: "plans-and-3d",
    name: "Plans, 3D and Tours",
    intro: "Draw floor plans, walk through in 3D and share a photo tour.",
    picture: "pic.project-plans",
    icon: "camera",
    articles: ["floor-plans", "viewing-in-3d", "photo-tour"],
  },
];

export function getTopic(slug: string) {
  return helpTopics.find((t) => t.slug === slug);
}

/** The topic an article sits in. */
export function topicOf(articleSlug: string) {
  return helpTopics.find((t) => t.articles.includes(articleSlug));
}

/** A topic's name for the person reading. */
export const topicName = (topic: HelpTopic, client: boolean) => (client && topic.clientName) || topic.name;

/** The topics someone can open, each with only the guides they may read, in order. Empty topics are left out. */
export function topicsFor(visible: HelpArticle[]) {
  const allowed = new Set(visible.map((a) => a.slug));
  return helpTopics
    .map((t) => ({ topic: t, guides: t.articles.filter((s) => allowed.has(s)).map((s) => getArticle(s)!) }))
    .filter((t) => t.guides.length > 0);
}
