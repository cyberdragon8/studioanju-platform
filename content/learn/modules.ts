import type { CaptureSettings, LearnRole, LessonModule, LessonStep } from "./types";

// Every Learn module and its steps, in the order the studio works. Written for a Year 8 reader: one idea a step,
// short sentences, everyday words, second person. `pnpm learn:check` keeps this honest: every target anchor must
// exist in the code, every help article must exist, captions stay at 15 words or fewer and at a Year 8 level.
//
// Changing what a step shows or says? Bump its version and set `changed` to today, then run pnpm learn:capture.

const both: LearnRole[] = ["studio_admin", "designer"];
const admin: LearnRole[] = ["studio_admin"];

const still = (state: string, more: Partial<CaptureSettings> = {}): CaptureSettings => ({ state, themes: ["light", "dark"], kind: "still", ...more });
const clip = (state: string, actions: CaptureSettings["actions"], more: Partial<CaptureSettings> = {}): CaptureSettings => ({ state, themes: ["light", "dark"], kind: "clip", actions, ...more });

type StepInput = Omit<LessonStep, "id" | "module" | "roles" | "version"> & { roles?: LearnRole[]; version?: number };

function mod(m: Omit<LessonModule, "steps"> & { steps: StepInput[] }): LessonModule {
  return {
    ...m,
    steps: m.steps.map((s) => ({ ...s, id: `${m.id}.${s.slug}`, module: m.id, roles: s.roles ?? m.roles, version: s.version ?? 1 })),
  };
}

export const modules: LessonModule[] = [
  mod({
    id: "getting-around",
    title: "Getting Around",
    summary: "The menu, Search, your inbox and where to get help.",
    icon: "compass",
    roles: both,
    minutes: 3,
    steps: [
      { slug: "menu", title: "The Menu", route: "/dashboard", target: "nav.menu", caption: "This menu on the left takes you to every part of the studio.", line: "Click a heading to fold it away.", help: "getting-started", capture: still("Dashboard with the side menu open") },
      {
        slug: "search",
        title: "Search",
        route: "/dashboard",
        target: "nav.search",
        caption: "Press Cmd K, or click Search, to find anything fast.",
        line: "Type a client, a room or a product.",
        help: "search",
        capture: clip("Search open with a word typed", [{ do: "wait", ms: 400 }, { do: "click", target: "nav.search" }, { do: "wait", ms: 500 }, { do: "type", text: "oak" }, { do: "wait", ms: 1400 }]),
      },
      { slug: "inbox", title: "Your Inbox", route: "/dashboard", target: "nav.inbox", markers: ["dashboard.attention"], caption: "The bell shows things that need you, like client comments.", help: "inbox", capture: still("Dashboard with new inbox items") },
      { slug: "help", title: "Help on Every Page", route: "/dashboard", target: "page.help", caption: "Stuck? Press the ? key, or click Help, on any page.", line: "It shows you how, right on the page.", help: "learn", capture: still("Dashboard, help button in view") },
      { slug: "learn", title: "Come Back to Learn", route: "/dashboard", target: "nav.learn", caption: "Come back to Learn any time you want a quick refresher.", help: "learn", capture: still("Dashboard, Learn in the menu") },
    ],
  }),
  mod({
    id: "leads",
    title: "Leads and Enquiries",
    summary: "Catch every enquiry and move it towards a yes.",
    icon: "handshake",
    roles: both,
    minutes: 4,
    steps: [
      { slug: "board", title: "The Leads Board", route: "/leads", target: "leads.board", caption: "Every new enquiry lands here as a lead.", line: "Each column is one step, from new to won.", help: "leads", capture: still("Leads board with a few leads", { query: "tab=all" }) },
      { slug: "new", title: "Add a Lead", route: "/leads", target: "page.actions", caption: "Click New Lead to add an enquiry by hand.", line: "Website enquiries wait for you at the top of New Lead.", help: "leads", capture: still("Leads board, header buttons in view", { scroll: "top" }), version: 2, changed: "2026-12-20" },
      { slug: "website", title: "New From the Website", route: "/leads/new", target: "leads.waiting", caption: "Website enquiries with no proposal wait here. Click Start Proposal on one.", line: "Their details are filled in, so you never type them twice.", help: "leads", capture: still("New Lead with a website enquiry waiting", { scroll: "top" }), changed: "2026-12-20" },
      { slug: "inbox", title: "Start From the Inbox", roles: admin, route: "/inbox", target: "inbox.enquiry.start", caption: "A new enquiry shows in your Inbox. Click Start Proposal to begin.", line: "Set Up Project is beside it.", help: "inbox", capture: still("Inbox with a new website enquiry"), changed: "2026-12-20" },
      { slug: "email", title: "Make a Lead From an Email", route: "/inbox/email", target: "mail.lead", caption: "Email from someone new? Click Make a Lead to fill in their details.", line: "The email is then marked as handled.", help: "leads", capture: still("An email from someone new open", { query: "view=all&thread=[enquiryThreadId]" }), changed: "2026-12-20" },
      { slug: "open", title: "Open a Lead", route: "/leads/[leadId]", target: "leads.actions", caption: "Open a lead to see the details and what to do next.", line: "No proposal yet? Click Start Proposal at the top.", help: "leads", capture: still("One enquiry lead open"), version: 2, changed: "2026-12-20" },
      { slug: "won", title: "Win the Job", route: "/leads/[leadId]", target: "leads.actions", caption: "When the client says yes, turn the lead into a project.", help: "leads", capture: still("One enquiry lead open, actions in view") },
    ],
  }),
  mod({
    id: "proposals",
    title: "Proposals and E-Sign",
    summary: "Send your fee and terms, and get them signed online.",
    icon: "file-pen",
    roles: both,
    minutes: 3,
    steps: [
      { slug: "proposal", title: "The Proposal", route: "/projects/[projectId]/proposal", target: "proposal.agreements", markers: ["proposal.new"], caption: "Every agreement for the project shows here. Click New Agreement to write one.", line: "It sets out your fee, the scope and your terms.", help: "proposals", capture: still("Hero project proposal"), version: 2, changed: "2026-12-20" },
      { slug: "send", title: "Send to Sign", route: "/proposals/[agreementId]", target: "proposals.agreement", caption: "Open the agreement and send it. The client reads and signs it online.", help: "signatures", capture: still("A sent agreement") },
      { slug: "signed", title: "See When It Is Signed", route: "/projects/[projectId]/proposal", target: "proposal.agreements", caption: "Each agreement shows its status, when it was sent and when it was signed.", help: "signatures", capture: still("Hero project proposal, agreements in view"), version: 2, changed: "2026-12-20" },
      { slug: "settings", title: "Your Standard Terms", roles: admin, route: "/settings/proposals", target: "settings.proposals", caption: "Set your usual fees and terms once, right here.", line: "Every new proposal starts from them.", help: "proposals", capture: still("Proposal settings") },
    ],
  }),
  mod({
    id: "project-setup",
    title: "Setting Up a Project",
    summary: "A few easy steps from a new client to a ready project.",
    icon: "folder-plus",
    roles: both,
    minutes: 3,
    steps: [
      { slug: "start", title: "Start Here", route: "/projects/new", target: "wizard.rail", caption: "Click New Project. The wizard sets it up one short step at a time.", line: "Your answers save after each step.", help: "projects", capture: still("Wizard, first step", { scroll: "top" }) },
      { slug: "client", title: "Choose the Client", route: "/projects/new", target: "wizard.client.form", caption: "Type the client's name, or pick a client you already have.", help: "projects", capture: still("Wizard, client step", { query: "setup=[setupClient]" }) },
      { slug: "project", title: "Name It", route: "/projects/new", target: "wizard.project.name", markers: ["wizard.project.budget"], caption: "Give the project a name, then type the client's budget.", help: "budgets-and-margin", capture: still("Wizard, project step", { query: "setup=[setupProject]" }) },
      { slug: "rooms", title: "Pick the Rooms", route: "/projects/new", target: "wizard.rooms.tiles", caption: "Tap each room you will design. Add sizes now or later.", help: "projects", capture: still("Wizard, rooms step", { query: "setup=[setupRooms]" }) },
      { slug: "brief", title: "Write the Brief", route: "/projects/new", target: "wizard.brief.text", markers: ["wizard.brief.pinterest"], caption: "Write what the client wants, in their words.", line: "You can paste a Pinterest board too.", help: "projects", capture: still("Wizard, brief step", { query: "setup=[setupBrief]" }) },
      { slug: "create", title: "Create the Project", route: "/projects/new", target: "wizard.review.create", caption: "Check the summary, then click Create Project.", help: "projects", capture: still("Wizard, review step", { query: "setup=[setupReview]" }) },
      {
        slug: "timeline",
        title: "The Project Timeline",
        route: "/projects/[projectId]/timeline",
        target: "project.timeline",
        caption: "The Timeline shows each phase and task as a bar across the weeks.",
        line: "Drag a bar to move it. Linked tasks move with it.",
        help: "timeline",
        capture: still("Hero project timeline"),
        changed: "2026-12-20",
      },
    ],
  }),
  mod({
    id: "brief-plans",
    title: "Brief, Documents and Plans",
    summary: "Find your way round a project and capture what the client wants.",
    icon: "clipboard",
    roles: both,
    minutes: 4,
    steps: [
      { slug: "tabs", title: "The Project Menu", route: "/projects/[projectId]", target: "project.menu", markers: ["project.page-menu"], caption: "Hover an area for its panel. Hover a set button for its list of pages.", help: "projects", version: 8, changed: "2026-12-20", capture: still("Hero project overview", { scroll: "top", phone: true }) },
      { slug: "stage", title: "The Stage Bar", route: "/projects/[projectId]", target: "project.stage-bar", markers: ["project.stage-change"], caption: "The bar shows the stage. Press Change or click a stage to move it.", line: "Installation starts by itself once everything on order has arrived.", help: "projects", version: 2, changed: "2026-12-20", capture: still("Hero project overview, stage bar in view", { scroll: "top" }) },
      { slug: "activity", title: "Activity", route: "/projects/[projectId]", target: "project.activity", caption: "Activity shows what changed on the project, by day. Show All opens the full list.", help: "projects", changed: "2026-12-20", capture: still("Hero project overview, Activity button in view", { scroll: "top" }) },
      { slug: "brief", title: "The Brief", route: "/projects/[projectId]", target: "project.brief", caption: "The brief holds what the client wants, in their own words.", line: "Open Brief to change it, with the scope and must haves.", help: "projects", capture: still("Hero project overview, brief in view"), version: 2, changed: "2026-12-20" },
      { slug: "documents", title: "Import a Document", route: "/projects/[projectId]/documents", target: "documents.upload", markers: ["documents.list"], caption: "Open Project, then Import. Upload a proposal and AI drafts the brief.", line: "You check it before it is saved.", help: "importing-a-document", capture: still("Hero project documents"), version: 2, changed: "2026-12-20" },
      { slug: "plans", title: "Floor Plans", route: "/projects/[projectId]/plans", target: "plans.list", markers: ["plans.new"], caption: "Add a plan from the listing, a file or by hand. Then check its rooms.", line: "Place Furniture Automatically sets out each room. 3D View lets you walk through.", help: "floor-plans", capture: still("Hero project plans"), version: 3, changed: "2026-12-21" },
      { slug: "property", title: "The Home", route: "/projects/[projectId]/brief", target: "property.card", caption: "See the home's photos, floor plan and facts at the top of the Brief.", line: "No photos yet? Import Photos and Floor Plan brings them in.", help: "site-photos", capture: still("Hero project brief, The Home in view"), version: 3, changed: "2026-12-20" },
      { slug: "site-photos", title: "Site Photos", route: "/projects/[projectId]/photos", target: "photos.import", markers: ["photos.grid", "photos.visits"], caption: "Check the home's address, then import its listing photos in one click.", line: "Photos from site visits show below, grouped by visit.", help: "site-photos", capture: still("Hero project site photos"), version: 4, changed: "2026-12-20" },
    ],
  }),
  mod({
    id: "inspiration",
    title: "Inspiration and Pinterest",
    summary: "Keep ideas in one place and build a moodboard.",
    icon: "image",
    roles: both,
    minutes: 3,
    steps: [
      { slug: "grid", title: "Your Ideas", route: "/projects/[projectId]/inspiration", target: "inspiration.grid", caption: "Keep a project's pictures here. Hover one to view, move or delete it.", line: "Click a picture to open its full page.", help: "inspiration", capture: still("Hero project inspiration grid, quick buttons on the first picture", { actions: [{ do: "hover", target: "inspiration.grid" }] }), version: 2, changed: "2026-12-20" },
      { slug: "add", title: "Add a Picture", route: "/projects/[projectId]/inspiration", target: "inspiration.add", caption: "Pick a tile to save a picture, a web link or listing photos.", help: "inspiration", capture: still("Inspiration, add control in view", { scroll: "top" }), version: 2, changed: "2026-12-20" },
      { slug: "pinterest", title: "Bring In Pinterest", route: "/projects/[projectId]/inspiration", target: "inspiration.add", caption: "Paste a Pinterest board link to bring in all its pins.", help: "pinterest-boards", capture: still("Inspiration, Pinterest control in view") },
      { slug: "moodboard", title: "Make a Moodboard", route: "/projects/[projectId]/moodboard", target: "moodboard.canvas", markers: ["moodboard.profile"], caption: "Drag pictures and finishes onto a moodboard to show the look.", line: "The style profile below is changed on Inspiration.", help: "style-profiles-and-moodboards", capture: still("Hero project moodboard"), version: 2, changed: "2026-12-20" },
    ],
  }),
  mod({
    id: "catalogue",
    title: "Catalogue, Suppliers and Pricing",
    summary: "Find products, look after suppliers and set client prices.",
    icon: "sofa",
    roles: both,
    minutes: 4,
    steps: [
      { slug: "search", title: "Search Products", route: "/catalogue", target: "catalogue.search", markers: ["catalogue.grid"], caption: "Search every supplier's products from this one box.", line: "Suggestions show the supplier's logo, price, size and stock.", help: "catalogue", capture: still("Catalogue with suggestions open for sofa", { scroll: "top", actions: [{ do: "click", target: "catalogue.search" }, { do: "type", text: "sofa" }, { do: "wait", ms: 900 }] }), version: 3, changed: "2026-12-20" },
      { slug: "find-for-room", title: "Find for a Room", route: "/catalogue", target: "catalogue.room-context", markers: ["catalogue.fit-line"], caption: "Open the catalogue from a room to see what fits and stays in budget.", line: "Show Only What Fits hides the rest.", help: "catalogue", capture: still("Catalogue finding for the Living Room", { query: "project=[projectId]&room=[roomId]", scroll: "top" }), changed: "2026-12-20" },
      { slug: "filters", title: "Narrow It Down", route: "/catalogue", target: "catalogue.filters", markers: ["catalogue.grid"], caption: "Pick colours, materials and a price range, or add your own.", line: "Each choice shows how many products it finds.", help: "catalogue", capture: still("Catalogue with filters"), version: 2, changed: "2026-12-21" },
      { slug: "add-to-room", title: "Add to a Room", route: "/catalogue", target: "catalogue.grid", caption: "Hover a product and click the plus to add it to a room.", line: "It remembers the last project and room you used.", help: "catalogue", capture: still("Catalogue with the quick add open on the first product"), changed: "2026-12-20" },
      { slug: "add-link", title: "Add From a Link", route: "/catalogue/add-from-link", target: "catalogue.add-link", caption: "Paste a link to a product page to add it here.", help: "add-from-a-link", capture: still("Add from a link form") },
      { slug: "clipper", title: "The Web Clipper", route: "/catalogue/clipper", target: "clipper.setup", markers: ["catalogue.clipper", "clipper.connect"], caption: "Download, install and connect the Web Clipper here in three short steps.", line: "Connect takes one click. Version 0.4.0 adds one click import.", help: "web-clipper", version: 3, changed: "2026-12-20", capture: still("Web Clipper page", { scroll: "top" }) },
      { slug: "suppliers", title: "Your Suppliers", route: "/suppliers", target: "suppliers.list", markers: ["suppliers.row"], caption: "Each supplier shows its logo, trade discount and how long it takes.", help: "suppliers", capture: still("Suppliers list"), version: 2, changed: "2026-12-20" },
      { slug: "updates", title: "Supplier Updates", roles: admin, route: "/catalogue", target: "catalogue.updates", markers: ["catalogue.update-all"], caption: "This bar shows the last supplier update. See Details shows progress and each supplier.", line: "When it finishes, a summary goes to your Inbox and by email.", help: "catalogue", version: 4, changed: "2026-12-21", capture: still("Catalogue with the update banner", { scroll: "top" }) },
      { slug: "update-all", title: "Update All Suppliers", roles: admin, route: "/suppliers", target: "suppliers.update-all", markers: ["suppliers.update-mode"], caption: "Click Update All Suppliers to read new and changed products now.", line: "The arrow beside it offers Full Refresh.", help: "suppliers", version: 2, changed: "2026-12-20", capture: still("Suppliers list, Update All in view", { scroll: "top" }) },
      { slug: "pricing", title: "Client Prices", route: "/projects/[projectId]/edit", target: "pricing.policy", caption: "Choose how client prices are worked out for this project.", line: "Retail, cost plus a markup, or a discount.", help: "client-pricing", capture: still("Hero project edit, pricing in view"), version: 2, changed: "2026-12-20" },
    ],
  }),
  mod({
    id: "selections",
    title: "Schemes and Selections",
    summary: "Furnish each room and keep the budget on track.",
    icon: "layers",
    roles: both,
    minutes: 4,
    steps: [
      { slug: "schemes", title: "Room Schemes", route: "/projects/[projectId]/rooms/[roomId]/schemes", target: "schemes.propose", caption: "Ask for three ways to furnish a room with real products.", help: "room-schemes", capture: still("Living room schemes", { scroll: "top" }) },
      { slug: "pick", title: "Pick a Scheme", route: "/projects/[projectId]/rooms/[roomId]/schemes", target: "schemes.options", caption: "Each scheme shows its name, price and room picture, then its products. Choose one.", help: "room-schemes", capture: still("Living room schemes, options in view"), version: 3, changed: "2026-12-21" },
      { slug: "gaps", title: "Fill the Gaps", route: "/projects/[projectId]/rooms/[roomId]/schemes", target: "schemes.products", caption: "A dashed tile means no supplier sells it yet. Find a product or remove it.", help: "room-schemes", capture: still("Living room schemes, products in view"), version: 2, changed: "2026-12-21" },
      { slug: "check", title: "Check the Picture", route: "/projects/[projectId]/rooms/[roomId]/schemes", target: "schemes.impression", caption: "The room picture is only a guide. We check each piece against the real product.", help: "room-schemes", capture: still("Living room schemes, room impression in view"), changed: "2026-12-20" },
      { slug: "schedule", title: "Selections", route: "/projects/[projectId]/schedule", target: "schedule.table", caption: "Each room lists what it needs. Click a room name to fold it away.", help: "selections", capture: still("Hero project selections", { phone: true }), version: 2, changed: "2026-12-21" },
      { slug: "add", title: "Add an Item", route: "/projects/[projectId]/schedule", target: "schedule.add", caption: "Click Add Item to put a product into a room.", help: "selections", capture: still("Hero project selections, add control in view", { scroll: "top" }), version: 2, changed: "2026-12-21" },
      { slug: "at-risk", title: "Find What Needs a Look", route: "/projects/[projectId]/schedule", target: "schedule.quick-filter", caption: "Click At Risk to see items that are late or need ordering soon.", help: "selections", capture: still("Hero project selections, quick filters in view", { scroll: "top" }), changed: "2026-12-21" },
      { slug: "budget", title: "Watch the Budget", route: "/projects/[projectId]/schedule", target: "schedule.totals", caption: "This bar shows how much of the budget you have used.", help: "budgets-and-margin", capture: still("Hero project selections, totals in view", { scroll: "top" }), version: 2, changed: "2026-12-21" },
    ],
  }),
  mod({
    id: "renders",
    title: "Renders",
    summary: "Show the client how a room will look before you buy.",
    icon: "camera",
    roles: both,
    minutes: 3,
    steps: [
      { slug: "gallery", title: "Your Renders", route: "/projects/[projectId]/renders", target: "renders.grid", caption: "Each room's renders show here. Hover one for View, Compare and Refine.", help: "renders", capture: still("Hero project renders"), version: 2, changed: "2026-12-21" },
      { slug: "rail", title: "Pick a Room", route: "/projects/[projectId]/renders", target: "renders.rail", caption: "The room list shows each room's latest render and how many products it has.", help: "renders", capture: still("Hero project renders, room list in view", { scroll: "top" }), changed: "2026-12-21" },
      { slug: "new", title: "Make a Render", route: "/projects/[projectId]/renders", target: "renders.new", caption: "Pick a starting point, the style and the products, then click Make Render.", line: "It shows below straight away and takes about a minute.", help: "renders", capture: still("Hero project renders, new render control in view", { scroll: "top" }), version: 2, changed: "2026-12-21" },
      { slug: "inputs", title: "What Goes In", route: "/projects/[projectId]/renders", target: "renders.inputs", caption: "What Goes In shows exactly what the next render is given.", help: "renders", capture: still("Hero project renders, What Goes In in view", { scroll: "top" }), changed: "2026-12-21" },
      { slug: "share", title: "Use It", route: "/projects/[projectId]/renders", target: "renders.grid", caption: "Click More on a render to swap a product or add it to a presentation.", help: "renders", capture: still("Hero project renders"), version: 2, changed: "2026-12-21" },
    ],
  }),
  mod({
    id: "presentations",
    title: "Presentations and Approvals",
    summary: "Walk the client through the design and get a yes.",
    icon: "presentation",
    roles: both,
    minutes: 3,
    steps: [
      { slug: "list", title: "Presentations", route: "/projects/[projectId]/presentations", target: "presentations.list", markers: ["presentations.access"], caption: "A presentation walks the client through your design.", line: "Who can see it is set on the Portal page.", help: "presentations", capture: still("Hero project presentations"), version: 2, changed: "2026-12-20" },
      { slug: "new", title: "Make One", route: "/projects/[projectId]/presentations", target: "presentations.new", caption: "Click New Presentation to build one from your selections.", help: "presentations", capture: still("Hero project presentations, new control in view", { scroll: "top" }) },
      { slug: "portal", title: "Give the Client Access", route: "/projects/[projectId]/portal", target: "portal.access", markers: ["portal.invite"], caption: "On Portal, type their name and email, check the email preview, then click Send Invite.", line: "The email on the right is exactly what they get.", help: "clients", capture: still("Hero project portal"), version: 2, changed: "2026-12-20" },
      { slug: "share", title: "Share a Link", route: "/projects/[projectId]/presentations/[presentationId]", target: "presentation.share", caption: "Send the client a private link so they can view it.", help: "one-time-links", capture: still("A shared presentation") },
      { slug: "approvals", title: "Approvals", route: "/projects/[projectId]/presentations/[presentationId]", target: "presentation.approvals", caption: "The client's approvals and comments show up here.", help: "presentations", capture: still("A presentation with approvals") },
    ],
  }),
  mod({
    id: "orders",
    title: "Orders, Deliveries and Project Mail",
    summary: "Order what was approved and follow it to the door.",
    icon: "truck",
    roles: both,
    minutes: 4,
    steps: [
      { slug: "orders", title: "Orders", route: "/projects/[projectId]/orders", target: "orders.list", markers: ["orders.order-by"], caption: "Approved items turn into orders, one for each supplier.", line: "Order By Dates below shows the last day to order each item.", help: "ordering", capture: still("Hero project orders"), version: 2, changed: "2026-12-20" },
      { slug: "send", title: "Send an Order", route: "/projects/[projectId]/orders", target: "orders.new", caption: "Check a draft order, then email it to the supplier.", help: "ordering", capture: still("Hero project orders, create control in view", { scroll: "top" }) },
      { slug: "calendar", title: "The Calendar", route: "/calendar", target: "calendar.view", caption: "The calendar shows what will arrive, and when.", help: "delivery-calendar", capture: still("Studio calendar with deliveries") },
      { slug: "arriving", title: "What Is Arriving", route: "/arriving", target: "arriving.list", caption: "Tick off each item when it arrives, and note any damage.", help: "receiving", capture: still("Arriving list") },
      { slug: "mail", title: "Project Mail", route: "/inbox/email", target: "mail.list", caption: "Email with clients, suppliers and trades lands in the Inbox, sorted by project.", help: "email", capture: still("Mail with conversations"), version: 2, changed: "2026-12-20" },
    ],
  }),
  mod({
    id: "finance",
    title: "Finance and Cash Flow",
    summary: "Invoices, profit, GST and the money ahead.",
    icon: "landmark",
    roles: admin,
    minutes: 4,
    steps: [
      { slug: "overview", title: "Finance", route: "/finance", target: "finance.figures", caption: "Finance shows your profit, your GST and who owes what.", help: "finance", capture: still("Finance overview", { scroll: "top" }) },
      { slug: "period", title: "Pick a Period", route: "/finance", target: "finance.period", caption: "Pick a month or a quarter to change all the figures.", help: "finance", capture: still("Finance, period picker in view", { scroll: "top" }) },
      { slug: "invoices", title: "Invoice the Client", route: "/projects/[projectId]/money", target: "money.invoices", markers: ["money.new"], caption: "Send the client an invoice from the project's Invoices and Bills page.", line: "Invoiced Margin here counts invoices less supplier bills.", help: "invoices-and-bills", capture: still("Hero project money"), version: 3, changed: "2026-12-20" },
      { slug: "cash-flow", title: "Cash Flow", route: "/finance/cash-flow", target: "cashflow.chart", caption: "Cash flow shows the money coming in and going out.", help: "cash-flow", capture: still("Cash flow chart") },
      { slug: "reminders", title: "Reminders", route: "/finance/reminders", target: "reminders.list", caption: "Friendly reminders go to clients when an invoice is late.", help: "payment-reminders", capture: still("Payment reminders") },
    ],
  }),
  mod({
    id: "team",
    title: "Team, Security and Settings",
    summary: "Your people, safe sign in and the studio's look.",
    icon: "building",
    roles: admin,
    minutes: 3,
    steps: [
      { slug: "team", title: "Your Team", route: "/settings/team", target: "team.list", caption: "Team lists everyone in the studio and what they can do.", help: "team", capture: still("Team page") },
      { slug: "invite", title: "Invite Someone", route: "/settings/team", target: "team.invite", caption: "Invite a designer or an admin with their email address.", help: "team", capture: still("Team page, invite in view", { scroll: "top" }) },
      { slug: "training", title: "Training Progress", route: "/settings/team", target: "team.learning", caption: "See how far each person has come in Learn.", help: "team", capture: still("Team page, training progress in view") },
      { slug: "security", title: "Passkeys", route: "/settings/security", target: "security.passkeys", caption: "Add a passkey to sign in with your face or fingerprint.", help: "passkeys", capture: still("Security page") },
      { slug: "branding", title: "Your Logo", route: "/settings/branding", target: "branding.logo", caption: "Add your logo. It shows on all you send to clients.", help: "studio-branding", capture: still("Branding page") },
    ],
  }),
];

/**
 * The areas of Learn, in the order the studio works. The Learn home draws them as Your Path and groups All Lessons
 * under them. Every module sits in exactly one area.
 */
export const areas: { id: string; title: string; icon: string; modules: string[] }[] = [
  { id: "start", title: "Getting Started", icon: "compass", modules: ["getting-around"] },
  { id: "work", title: "Winning Work", icon: "handshake", modules: ["leads", "proposals"] },
  { id: "projects", title: "Projects", icon: "folder-plus", modules: ["project-setup", "brief-plans"] },
  { id: "design", title: "Design", icon: "layers", modules: ["inspiration", "catalogue", "selections", "renders"] },
  { id: "client", title: "Client", icon: "presentation", modules: ["presentations"] },
  { id: "ordering", title: "Ordering", icon: "truck", modules: ["orders"] },
  { id: "money", title: "Money", icon: "landmark", modules: ["finance"] },
  { id: "admin", title: "Admin", icon: "building", modules: ["team"] },
];

export const allSteps: LessonStep[] = modules.flatMap((m) => m.steps);

export function getModule(id: string) {
  return modules.find((m) => m.id === id);
}

export function getStep(id: string) {
  return allSteps.find((s) => s.id === id);
}

/** The modules and steps one role sees, in order. Modules left with no steps are dropped. */
export function modulesFor(role: string): LessonModule[] {
  if (role !== "studio_admin" && role !== "designer") return [];
  return modules
    .filter((m) => m.roles.includes(role))
    .map((m) => ({ ...m, steps: m.steps.filter((s) => s.roles.includes(role)) }))
    .filter((m) => m.steps.length > 0);
}
