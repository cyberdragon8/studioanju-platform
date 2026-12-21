// The Help Centre home: the jobs people come to Help for most. Each one is a tile with an icon, a one line
// description and two buttons: Show Me runs the in-app tour on the real page, and Read Steps opens its help article.
// The same tasks lead the search box's Do It suggestions. Names are Title Case and say what you will do.

import type { HelpIconName } from "@/components/help/icons";

export type HelpTask = {
  /** What you want to do, as a short Title Case name such as "Send a Proposal". */
  title: string;
  /** One short line on what it does. */
  line: string;
  /** A help icon name (components/help/icons.ts). */
  icon: HelpIconName;
  /** The help article that shows how. */
  article: string;
  /** The Learn step where Show Me starts when the article has no how-to of its own. */
  picture: string;
  /** The Learn picture on the task's card, when it should differ from picture (say, picture has no capture yet). */
  cover?: string;
  /** Learn steps for Show Me, when the article's own tour does not fit this job. */
  showMe?: string[];
  /** About how long the job takes, in minutes. */
  minutes: number;
  /** Extra words people might search with. */
  keywords: string[];
  /** Only for studio admins. */
  adminOnly?: boolean;
};

export const popularTasks: HelpTask[] = [
  { title: "Send a Proposal", line: "Send your fee and terms, and get them signed online.", icon: "send", article: "proposals", picture: "proposals.send", minutes: 3, keywords: ["agreement", "sign", "fee", "e-sign", "quote"] },
  { title: "Add Products to a Room", line: "Choose the pieces for a room from your catalogue.", icon: "sofa", article: "selections", picture: "selections.add", minutes: 2, keywords: ["selections", "schedule", "item", "product", "furniture"] },
  { title: "Make a Render", line: "Show the client a picture of the finished room.", icon: "wand-sparkles", article: "renders", picture: "renders.new", minutes: 2, keywords: ["render", "picture", "visual", "image"] },
  { title: "Invite the Client", line: "Give the client their own portal to see the project.", icon: "key-round", article: "clients", picture: "presentations.portal", cover: "pic.project-portal", showMe: ["presentations.portal"], minutes: 1, keywords: ["portal", "access", "client", "invite", "login"] },
  { title: "Order From a Supplier", line: "Send purchase orders for what the client approved.", icon: "package-check", article: "ordering", picture: "orders.send", minutes: 3, keywords: ["purchase order", "po", "order", "supplier"] },
  { title: "Raise an Invoice", line: "Bill the client for a deposit, stage or final amount.", icon: "receipt", article: "invoices-and-bills", picture: "finance.invoices", minutes: 2, keywords: ["invoice", "deposit", "xero", "bill"], adminOnly: true },
  { title: "Add a Lead", line: "Keep a new enquiry in one place until they say yes.", icon: "user-plus", article: "leads", picture: "leads.new", minutes: 1, keywords: ["enquiry", "new client", "lead"] },
  { title: "Add Inspiration", line: "Save pictures and ideas for a project.", icon: "images", article: "inspiration", picture: "inspiration.add", minutes: 2, keywords: ["pinterest", "pictures", "images", "ideas"] },
  { title: "Propose Room Schemes", line: "Get three ways to furnish a room from real products.", icon: "palette", article: "room-schemes", picture: "selections.schemes", minutes: 2, keywords: ["scheme", "furnish", "ideas"] },
  { title: "Share a Presentation", line: "Walk the client through the design and get approvals.", icon: "presentation", article: "presentations", picture: "presentations.share", minutes: 3, keywords: ["present", "client", "link", "approve"] },
  { title: "Track Deliveries", line: "See what is arriving and when.", icon: "truck", article: "delivery-calendar", picture: "orders.calendar", minutes: 1, keywords: ["delivery", "arriving", "calendar", "eta"] },
  { title: "Invite Your Team", line: "Add a designer or an admin to the studio.", icon: "users", article: "team", picture: "team.invite", minutes: 1, keywords: ["team", "designer", "admin", "invite", "staff"], adminOnly: true },
];

/** The four suggestions under the search box before anything is typed, so they fit on one line. Each names a task above. */
export const suggestedTasks = ["Send a Proposal", "Add Products to a Room", "Make a Render", "Invite the Client"];
