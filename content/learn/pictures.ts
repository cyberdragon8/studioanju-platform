import type { CaptureSettings } from "./types";

// Pictures that are not part of a Learn lesson, taken by pnpm learn:capture for help articles. Each is a screen in
// the demo studio with one element ringed. Help steps use them by id, just like a Learn step id.

export type PictureTarget = {
  id: string;
  /** The page, as an app route pattern. */
  route: string;
  /** The data-guide anchor to ring. */
  target: string;
  markers?: string[];
  capture: CaptureSettings;
};

const still = (state: string, more: Partial<CaptureSettings> = {}): CaptureSettings => ({ state, themes: ["light", "dark"], kind: "still", ...more });
const top = (state: string) => still(state, { scroll: "top" });

export const pictures: PictureTarget[] = [
  // Studio pages.
  { id: "pic.settings-clipper", route: "/catalogue/clipper", target: "page.title", markers: ["catalogue.clipper"], capture: top("Web Clipper page") },
  { id: "pic.tasks", route: "/tasks", target: "tasks.list", capture: still("My tasks") },
  { id: "pic.time", route: "/time", target: "time.entry", capture: still("My time with the timer") },
  { id: "pic.clients", route: "/clients", target: "page.title", capture: top("Clients list") },
  { id: "pic.reports", route: "/reports", target: "page.title", capture: top("Reports") },
  { id: "pic.finishes", route: "/finishes", target: "page.actions", capture: top("Finishes library") },
  { id: "pic.samples", route: "/finishes/samples", target: "page.actions", capture: top("Samples") },
  { id: "pic.inbox-email", route: "/inbox/email", target: "mail.list", capture: still("Inbox email tab") },
  { id: "pic.supplier-payments", route: "/supplier-payments", target: "page.title", capture: top("Supplier payments") },
  { id: "pic.reminders", route: "/finance/reminders", target: "reminders.list", capture: still("Payment reminders") },
  // Settings.
  { id: "pic.settings-email", route: "/settings/email", target: "section.title", capture: top("Email settings") },
  { id: "pic.settings-notifications", route: "/settings/notifications", target: "page.title", capture: top("Notification settings") },
  { id: "pic.settings-accounting", route: "/settings/accounting", target: "section.title", capture: top("Accounting settings") },
  { id: "pic.settings-templates", route: "/settings/project-templates", target: "section.title", capture: top("Project templates") },
  { id: "pic.settings-security", route: "/settings/security", target: "security.passkeys", capture: still("Security page") },
  // Project pages.
  { id: "pic.project-tasks", route: "/projects/[projectId]/tasks", target: "section.title", capture: top("Project tasks") },
  { id: "pic.project-calendar", route: "/projects/[projectId]/calendar", target: "section.title", capture: top("Project calendar") },
  { id: "pic.project-meetings", route: "/projects/[projectId]/meetings", target: "section.title", capture: top("Meeting notes") },
  { id: "pic.project-visits", route: "/projects/[projectId]/visits", target: "section.title", capture: top("Site visits") },
  { id: "pic.project-finishes", route: "/projects/[projectId]/finishes", target: "section.title", capture: top("Project finishes") },
  { id: "pic.project-samples", route: "/projects/[projectId]/samples", target: "section.title", capture: top("Project samples") },
  { id: "pic.project-variations", route: "/projects/[projectId]/variations", target: "section.actions", capture: top("Variations") },
  { id: "pic.project-time", route: "/projects/[projectId]/time", target: "section.title", capture: top("Project time") },
  { id: "pic.project-documents", route: "/projects/[projectId]/documents", target: "documents.upload", capture: still("Project documents") },
  { id: "pic.project-plans", route: "/projects/[projectId]/plans", target: "plans.list", capture: still("Floor plans") },
  { id: "pic.project-moodboard", route: "/projects/[projectId]/moodboard", target: "moodboard.canvas", capture: still("Moodboard") },
  { id: "pic.project-fit", route: "/projects/[projectId]/fit", target: "section.title", capture: top("Fit check") },
  { id: "pic.project-alerts", route: "/projects/[projectId]/alerts", target: "section.title", capture: top("Price alerts") },
  { id: "pic.project-brief", route: "/projects/[projectId]/brief", target: "section.title", capture: top("Project brief") },
  { id: "pic.project-budget", route: "/projects/[projectId]/budget", target: "section.title", capture: top("Project budget") },
  { id: "pic.project-approvals", route: "/projects/[projectId]/approvals", target: "section.title", capture: top("Project approvals") },
  { id: "pic.project-settings", route: "/projects/[projectId]/settings", target: "section.title", capture: top("Project settings") },
  { id: "pic.project-team", route: "/projects/[projectId]/team", target: "section.title", capture: top("Project team") },
  { id: "pic.project-portal", route: "/projects/[projectId]/portal", target: "section.title", capture: top("Client portal access") },
  { id: "pic.project-mail", route: "/projects/[projectId]/mail", target: "projectmail.list", capture: still("Project email") },
  { id: "pic.project-receiving", route: "/projects/[projectId]/receiving", target: "receiving.list", capture: still("Project receiving") },
  { id: "pic.area-design", route: "/projects/[projectId]/design", target: "project.area", capture: still("Design area") },
  { id: "pic.area-client", route: "/projects/[projectId]/client", target: "project.area", capture: still("Client area") },
  { id: "pic.area-delivery", route: "/projects/[projectId]/delivery", target: "project.area", capture: still("Delivery area") },
  { id: "pic.area-finances", route: "/projects/[projectId]/finances", target: "project.area", capture: still("Finances area") },
  { id: "pic.area-project", route: "/projects/[projectId]/project", target: "project.area", capture: still("Project area") },
  // Catalogue pages. Captured last: catalogue search is still changing.
  { id: "pic.catalogue-favourites", route: "/catalogue/favourites", target: "page.title", capture: top("Favourites") },
  { id: "pic.catalogue-alerts", route: "/catalogue/alerts", target: "page.title", capture: top("Price alerts") },
  { id: "pic.catalogue-import", route: "/catalogue/import", target: "page.title", capture: top("Price list import") },
];
