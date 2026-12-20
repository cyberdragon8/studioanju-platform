// Visual how-tos: the top of a help article, made of pictures and one short sentence a step. Written for a Year 8
// reader: everyday words, one idea a step, 15 words or fewer, no em or en dashes. pnpm learn:check enforces it, and
// fails when a step has no picture. Pictures are Learn steps (content/learn/modules.ts), so pnpm learn:capture keeps
// them current, and Show Me runs that Learn step's tour on the real page.
//
// The article's MDX stays as the "More Detail" section, so nothing is lost and every address still works.

export type HowToStep = {
  /** What to do, in one sentence of 15 words or fewer. */
  text: string;
  /** The Learn step whose picture shows it. Its first marker rings the exact button. */
  picture: string;
};

export type HowTo = {
  /** The help article this sits on top of. */
  slug: string;
  /** One sentence: what this is for. */
  purpose: string;
  steps: HowToStep[];
  /** Learn steps for the Show Me tour, in order. Defaults to the pictures' steps. */
  showMe?: string[];
  /** Common problems, one line each. */
  problems: { q: string; a: string }[];
  /** Related articles, shown as picture tiles. */
  related: string[];
};

export const howTos: HowTo[] = [
  {
    slug: "leads",
    purpose: "Keep every enquiry in one place and move it towards a yes.",
    steps: [
      { text: "Open Leads from the menu on the left.", picture: "leads.board" },
      { text: "Click New Lead to add an enquiry by hand.", picture: "leads.new" },
      { text: "Website enquiries wait at the top. Click Start Proposal on one.", picture: "leads.website" },
      { text: "Email from someone new? Click Make a Lead on the email.", picture: "leads.email" },
      { text: "Open a lead to see the details and what to do next.", picture: "leads.open" },
      { text: "When the client says yes, start the project from the lead.", picture: "leads.won" },
    ],
    problems: [
      { q: "Where do website enquiries go?", a: "They arrive as new leads on their own. They also wait at the top of New Lead." },
      { q: "The client said no. What now?", a: "Open the lead and click Mark as Lost." },
      { q: "I added the same person twice.", a: "Open the extra lead and mark it as lost." },
    ],
    related: ["proposals", "project-setup", "inbox"],
  },
  {
    slug: "proposals",
    purpose: "Send your fee, scope and terms, and get them signed online.",
    steps: [
      { text: "Open the project, then click Proposal in its menu.", picture: "proposals.proposal" },
      { text: "Open the agreement, check it, then send it to the client.", picture: "proposals.send" },
      { text: "The client reads it and signs online. You see the day they signed.", picture: "proposals.signed" },
      { text: "Set your usual fees and terms once in Proposal Settings.", picture: "proposals.settings" },
    ],
    problems: [
      { q: "The client did not get the email.", a: "Check the address, then send it again." },
      { q: "I need to change the fee after sending.", a: "Make a new version. The old link stops working." },
      { q: "Can the client sign on a phone?", a: "Yes. The signing page works on any phone." },
    ],
    related: ["signatures", "leads", "invoices-and-bills"],
  },
  {
    slug: "project-setup",
    purpose: "Set up a new project in a few short steps.",
    steps: [
      { text: "Click New Project. Pick a lead, a document, or start fresh.", picture: "project-setup.start" },
      { text: "Type the client's name, or pick a client you already have.", picture: "project-setup.client" },
      { text: "Give the project a name, then type the budget.", picture: "project-setup.project" },
      { text: "Tap each room you will design.", picture: "project-setup.rooms" },
      { text: "Write the brief, then click Create Project.", picture: "project-setup.create" },
    ],
    problems: [
      { q: "I stopped halfway. Is it lost?", a: "No. Click Continue beside it on the New Project page." },
      { q: "I do not know the budget yet.", a: "Leave it blank. Add it later from the project." },
    ],
    related: ["projects", "leads", "importing-a-document"],
  },
  {
    slug: "inspiration",
    purpose: "Keep the pictures and ideas for a project in one place.",
    steps: [
      { text: "Open the project, then click Inspiration in its menu.", picture: "inspiration.grid" },
      { text: "Paste a web link, upload a photo, or describe a look.", picture: "inspiration.add" },
      { text: "Drag the best pictures onto the moodboard.", picture: "inspiration.moodboard" },
    ],
    problems: [
      { q: "A link will not add.", a: "Some sites block this. Save the picture and upload it." },
      { q: "Can the client see these?", a: "Only the ones you put in a presentation." },
    ],
    related: ["pinterest-boards", "style-profiles-and-moodboards", "room-schemes"],
  },
  {
    slug: "pinterest-boards",
    purpose: "Bring every pin from a client's Pinterest board into the project.",
    steps: [
      { text: "Open the project, then click Inspiration in its menu.", picture: "inspiration.grid" },
      { text: "Choose Pinterest Board, paste the board link, then click Link Board.", picture: "inspiration.pinterest" },
    ],
    problems: [
      { q: "The board will not link.", a: "The board must be public. Ask the client to change it." },
      { q: "New pins are missing.", a: "New pins come in each night, or click Check for New Pins." },
    ],
    related: ["inspiration", "style-profiles-and-moodboards"],
  },
  {
    slug: "room-schemes",
    purpose: "Get three ways to furnish a room from your suppliers' real products.",
    steps: [
      { text: "Open the room, then click Propose Schemes.", picture: "selections.schemes" },
      { text: "Compare the three schemes and their prices.", picture: "selections.pick" },
      { text: "Click Choose This Scheme. Its pieces go into Selections.", picture: "selections.schedule" },
    ],
    problems: [
      { q: "None of the schemes suit.", a: "Type a few words to steer them, then propose again." },
      { q: "A piece is wrong.", a: "Click Open and Fine Tune, then swap that piece." },
    ],
    related: ["selections", "renders", "catalogue"],
  },
  {
    slug: "selections",
    purpose: "List what each room needs, and choose a product for each piece.",
    steps: [
      { text: "Open the project, then click Selections in its menu.", picture: "selections.schedule" },
      { text: "Click Add Item to put a new piece in a room.", picture: "selections.add" },
      { text: "Watch the figures at the top to stay inside the budget.", picture: "selections.budget" },
    ],
    problems: [
      { q: "An item says Not Chosen.", a: "Click Choose, then pick a product for it." },
      { q: "We are over budget.", a: "Open Budget Tools to find cheaper options." },
      { q: "The client must not see my cost.", a: "They never do. Clients only see client prices." },
    ],
    related: ["room-schemes", "catalogue", "budgets-and-margin"],
  },
  {
    slug: "renders",
    purpose: "Show the client how a room will look before anything is bought.",
    steps: [
      { text: "Open the project, then click Renders in its menu.", picture: "renders.gallery" },
      { text: "Pick a room and a starting point, then make the render.", picture: "renders.new" },
      { text: "Hover a render for View, Compare and Refine, or click More for the rest.", picture: "renders.share" },
    ],
    problems: [
      { q: "The render looks wrong.", a: "Refine it with a note, swap a product, or make another version." },
      { q: "How long does it take?", a: "About a minute. You can keep working meanwhile." },
    ],
    related: ["room-schemes", "presentations"],
  },
  {
    slug: "presentations",
    purpose: "Walk the client through your design and collect their approvals.",
    steps: [
      { text: "Open the project, then click Presentations in its menu.", picture: "presentations.list" },
      { text: "Click New Presentation and add the rooms to show.", picture: "presentations.new" },
      { text: "Click Publish to Clients so the client can open it.", picture: "presentations.share" },
      { text: "Client approvals and comments show up here.", picture: "presentations.approvals" },
    ],
    problems: [
      { q: "The client cannot open it.", a: "Check it is published, then send the link again." },
      { q: "I changed something after they approved.", a: "It shows as Changed Since Approval. Ask them again." },
    ],
    related: ["viewing-a-presentation", "one-time-links", "renders"],
  },
  {
    slug: "ordering",
    purpose: "Order approved pieces from each supplier by email.",
    steps: [
      { text: "Open the project, then click Ordering in its menu.", picture: "orders.orders" },
      { text: "Start a request for a supplier, check it, then send it.", picture: "orders.send" },
      { text: "Supplier replies land in Mail, sorted by project.", picture: "orders.mail" },
    ],
    problems: [
      { q: "The supplier replied by phone.", a: "Click Record a Reply You Received Elsewhere." },
      { q: "An item is on back order.", a: "Mark it On Back Order and add the new date." },
    ],
    related: ["delivery-calendar", "receiving", "supplier-deposits"],
  },
  {
    slug: "delivery-calendar",
    purpose: "See when each order will arrive, all in one place.",
    steps: [
      { text: "Click Calendar in the menu on the left.", picture: "orders.calendar" },
      { text: "Open Arriving to see what comes in the next few days.", picture: "orders.arriving" },
    ],
    problems: [
      { q: "A delivery has no date.", a: "Ask the supplier, then add the date to the order." },
      { q: "Can I see this on my phone calendar?", a: "Yes. Create your calendar link and subscribe to it." },
    ],
    related: ["receiving", "ordering"],
  },
  {
    slug: "receiving",
    purpose: "Tick off what arrives, and record any damage.",
    steps: [
      { text: "Click Arriving in the menu on the left.", picture: "orders.arriving" },
      { text: "Click Receive when an item arrives in good shape.", picture: "orders.arriving" },
    ],
    problems: [
      { q: "Something arrived damaged.", a: "Choose Damaged, add photos, and a claim is started." },
      { q: "I ticked the wrong item.", a: "Click Undo straight away." },
    ],
    related: ["delivery-calendar", "ordering"],
  },
  {
    slug: "invoices-and-bills",
    purpose: "Invoice the client and record what you owe suppliers.",
    steps: [
      { text: "Open the project, then click Money in its menu.", picture: "finance.invoices" },
      { text: "Click New Invoice, check the amount, then send it to Xero.", picture: "finance.invoices" },
      { text: "See every invoice and bill for the studio in Finance.", picture: "finance.overview" },
    ],
    problems: [
      { q: "A payment is not showing.", a: "Click Check Xero for Payments." },
      { q: "Xero is not connected.", a: "An admin connects it in Accounting settings." },
    ],
    related: ["finance", "card-payments", "payment-reminders"],
  },
  {
    slug: "finance",
    purpose: "See your profit, your GST and who owes what.",
    steps: [
      { text: "Click Finance in the menu on the left.", picture: "finance.overview" },
      { text: "Pick a month or a quarter to change every figure.", picture: "finance.period" },
    ],
    problems: [
      { q: "A figure looks wrong.", a: "Drafts and voided invoices are not counted." },
      { q: "I need GST for my BAS.", a: "Pick the quarter, then click Download GST CSV." },
    ],
    related: ["cash-flow", "invoices-and-bills", "payment-reminders"],
  },
  {
    slug: "cash-flow",
    purpose: "See the money coming in and going out over the weeks ahead.",
    steps: [
      { text: "Open Finance, then click Cash Flow.", picture: "finance.cash-flow" },
      { text: "Set the date you expect each late payment.", picture: "finance.cash-flow" },
    ],
    problems: [
      { q: "The forecast looks too low.", a: "Add your bank balance so it starts from today." },
    ],
    related: ["finance", "invoices-and-bills"],
  },
  {
    slug: "inbox",
    purpose: "See everything that needs you in one list.",
    steps: [
      { text: "Click the bell at the top of the menu.", picture: "getting-around.inbox" },
      { text: "Open an item to go straight to it.", picture: "getting-around.inbox" },
    ],
    problems: [
      { q: "The number on the bell will not go away.", a: "Click Mark All as Seen." },
    ],
    related: ["getting-started", "search"],
  },
  {
    slug: "catalogue",
    purpose: "Find products from every supplier and add them to a room.",
    steps: [
      { text: "Click Catalogue, then type what you need in the search box.", picture: "catalogue.search" },
      { text: "Use the filters to show one type, price or supplier.", picture: "catalogue.filters" },
      { text: "Paste a product link to add something new.", picture: "catalogue.add-link" },
    ],
    problems: [
      { q: "I cannot find a product.", a: "Try fewer words, or a size like 120cm." },
      { q: "A price looks old.", a: "Open the supplier and click Import Now." },
    ],
    related: ["suppliers", "selections", "add-from-a-link"],
  },
  {
    slug: "suppliers",
    purpose: "Keep each supplier's discount, lead time and order email.",
    steps: [
      { text: "Click Suppliers in the menu on the left.", picture: "catalogue.suppliers" },
      { text: "Open a supplier to change its discount or lead time.", picture: "catalogue.suppliers" },
    ],
    problems: [
      { q: "Orders go to the wrong email.", a: "Open the supplier and fix its order email." },
    ],
    related: ["catalogue", "trade-pricing", "ordering"],
  },
  {
    slug: "team",
    purpose: "Add designers and admins, and see who can do what.",
    steps: [
      { text: "Click Team in the menu on the left.", picture: "team.team" },
      { text: "Type their name and email, pick a role, then invite them.", picture: "team.invite" },
      { text: "See how far each person has come in Learn.", picture: "team.training" },
    ],
    problems: [
      { q: "They did not get the invite.", a: "Click Resend Invite beside their name." },
      { q: "Someone left the studio.", a: "Open them and click Remove From Studio." },
    ],
    related: ["roles-and-permissions", "passkeys"],
  },
  {
    slug: "studio-branding",
    purpose: "Put your logo and colours on everything clients see.",
    steps: [
      { text: "Open Settings, then Branding.", picture: "team.branding" },
      { text: "Upload your logo, pick your colours, then save.", picture: "team.branding" },
    ],
    problems: [
      { q: "My logo looks blurry.", a: "Upload a bigger PNG, at least 600 pixels wide." },
    ],
    related: ["team", "presentations"],
  },
  // Batch 2: getting around, projects and planning.
  {
    slug: "getting-started",
    purpose: "A quick tour of where everything lives.",
    steps: [
      { text: "The menu on the left takes you to every part of the studio.", picture: "getting-around.menu" },
      { text: "Press Cmd K, or click Search, to find anything fast.", picture: "getting-around.search" },
      { text: "The bell shows what needs you today.", picture: "getting-around.inbox" },
      { text: "Stuck? Press the ? key or click Help on any page.", picture: "getting-around.help" },
    ],
    problems: [
      { q: "I cannot see Finance or Team.", a: "Those are for studio admins. Ask an admin for access." },
      { q: "The menu is folded away.", a: "Click the panel button at the top to open it." },
    ],
    related: ["learn", "search", "dashboard"],
  },
  {
    slug: "dashboard",
    purpose: "See what needs doing today and how the studio is going.",
    steps: [
      { text: "Click Dashboard at the top of the menu.", picture: "getting-around.menu" },
      { text: "The tabs show today, your projects, money and the studio.", picture: "getting-around.help" },
    ],
    problems: [
      { q: "A number looks wrong.", a: "Practice projects are left out on purpose." },
    ],
    related: ["inbox", "tasks", "finance"],
  },
  {
    slug: "search",
    purpose: "Find a project, client, product or answer from one box.",
    steps: [
      { text: "Press Cmd K, or click Search at the top of the menu.", picture: "getting-around.search" },
      { text: "Type a few words, then press Enter on the result you want.", picture: "getting-around.search" },
    ],
    problems: [
      { q: "Nothing comes up.", a: "Try fewer words, or just one." },
      { q: "Can I ask a question?", a: "Yes. Type it in full and choose Ask." },
    ],
    related: ["getting-started", "catalogue", "keyboard-shortcuts"],
  },
  {
    slug: "learn",
    purpose: "Short picture lessons for every part of the studio.",
    steps: [
      { text: "Click Learn in the menu on the left.", picture: "getting-around.learn" },
      { text: "Pick a stop on the path, or any lesson card.", picture: "getting-around.learn" },
    ],
    problems: [
      { q: "A lesson says Updated.", a: "The screen changed. Take the 30 second refresher." },
    ],
    related: ["getting-started", "projects"],
  },
  {
    slug: "roles-and-permissions",
    purpose: "Know what admins, designers and clients can each do.",
    steps: [
      { text: "Open Team to see each person's role.", picture: "team.team" },
      { text: "Change a person's role from the list.", picture: "team.team" },
    ],
    problems: [
      { q: "Can clients see my costs?", a: "Never. Clients only see client prices." },
      { q: "A designer cannot see Team.", a: "Only studio admins manage the team." },
    ],
    related: ["team", "passkeys"],
  },
  {
    slug: "projects",
    purpose: "Find your way round a project, from brief to complete.",
    steps: [
      { text: "Each project has its own menu along the top.", picture: "brief-plans.tabs" },
      { text: "The overview shows the brief and what to do next.", picture: "brief-plans.brief" },
      { text: "Each area groups its pages, like Design or Delivery.", picture: "pic.area-design" },
    ],
    problems: [
      { q: "I cannot find a page.", a: "Open the area in the project menu to see all its pages." },
      { q: "How do I change the stage?", a: "Click a stage on the stage bar at the top of the Overview, then confirm the move." },
    ],
    related: ["project-setup", "budgets-and-margin", "tasks"],
  },
  {
    slug: "importing-a-document",
    purpose: "Turn a client's document into a draft brief, budget and rooms.",
    steps: [
      { text: "Open Project, then Import, then upload or paste the text.", picture: "brief-plans.documents" },
      { text: "AI reads it. Check the draft, then click Apply to Project.", picture: "pic.project-documents" },
    ],
    problems: [
      { q: "Nothing was found.", a: "Scanned pictures of text may not read. Paste the text." },
      { q: "Is anything saved without me?", a: "No. Nothing changes until you apply it." },
    ],
    related: ["project-setup", "projects"],
  },
  {
    slug: "site-visits",
    purpose: "Capture photos, notes and sizes at the client's home.",
    steps: [
      { text: "Open Site Visits in the project, then start a visit.", picture: "pic.project-visits" },
      { text: "Add photos, voice notes and sizes as you walk round.", picture: "pic.project-visits" },
    ],
    problems: [
      { q: "There is no signal on site.", a: "Keep going. It uploads when you are back online." },
    ],
    related: ["meeting-notes", "projects"],
  },
  {
    slug: "meeting-notes",
    purpose: "Record a meeting, then accept the notes and tasks AI drafts.",
    steps: [
      { text: "Open Meeting Notes in the project, then start a new one.", picture: "pic.project-meetings" },
      { text: "Check the summary and tasks, then accept the ones you want.", picture: "pic.project-meetings" },
    ],
    problems: [
      { q: "Did the client agree to recording?", a: "Always ask first. Tick that they agreed." },
    ],
    related: ["tasks", "site-visits"],
  },
  {
    slug: "tasks",
    purpose: "Keep track of what needs doing on every project.",
    steps: [
      { text: "Click Tasks in the menu to see your own tasks.", picture: "pic.tasks" },
      { text: "Open a project's Tasks page to add tasks for it.", picture: "pic.project-tasks" },
    ],
    problems: [
      { q: "A task is overdue.", a: "Open it and change the due date, or mark it done." },
    ],
    related: ["timeline", "project-templates", "planning-and-deadlines"],
  },
  {
    slug: "timeline",
    purpose: "See a project's phases and tasks against the calendar.",
    steps: [
      { text: "Open the project, choose Project, then Timeline.", picture: "project-setup.timeline" },
      { text: "Drag a bar to change its dates.", picture: "project-setup.timeline" },
    ],
    problems: [
      { q: "Later tasks did not move.", a: "Only tasks set to come after it move with it." },
    ],
    related: ["tasks", "planning-and-deadlines"],
  },
  {
    slug: "planning-and-deadlines",
    purpose: "Know when to order each piece so it arrives in time.",
    steps: [
      { text: "Open the project calendar to see the key dates and what arrives when.", picture: "pic.project-calendar" },
      { text: "Open Arriving to see what may come late.", picture: "orders.arriving" },
    ],
    problems: [
      { q: "An item is at risk.", a: "Order it now, or pick one with a shorter lead time." },
    ],
    related: ["delivery-calendar", "tasks", "ordering"],
  },
  {
    slug: "project-templates",
    purpose: "Start each project with a ready made list of phases and tasks.",
    steps: [
      { text: "Open Settings, then Project Templates.", picture: "pic.settings-templates" },
      { text: "Make a template, then pick it when you set up a project.", picture: "pic.settings-templates" },
    ],
    problems: [
      { q: "Dates look wrong.", a: "Due dates count from the project's start date." },
    ],
    related: ["tasks", "project-setup"],
  },
  {
    slug: "weekly-summary",
    purpose: "Each Monday, see what moved on every project and what to chase.",
    steps: [
      { text: "Turn the Monday email on or off in Notifications.", picture: "pic.settings-notifications" },
    ],
    problems: [
      { q: "I did not get the email.", a: "Check Notifications, and check your junk folder." },
    ],
    related: ["tasks", "dashboard"],
  },
  {
    slug: "budgets-and-margin",
    purpose: "See how the budget, GST and your margin fit together.",
    steps: [
      { text: "Open the project's Budget page to see the client budget.", picture: "pic.project-budget" },
      { text: "Watch the figures in Selections as you choose products.", picture: "selections.budget" },
    ],
    problems: [
      { q: "Does the budget include GST?", a: "Tick This Budget Includes GST if it does." },
    ],
    related: ["selections", "client-pricing", "margin-guardrails"],
  },
  {
    slug: "clients",
    purpose: "Keep client details and give clients access to their portal.",
    steps: [
      { text: "Click Clients in the menu on the left.", picture: "pic.clients" },
      { text: "Open a client to see their projects and give portal access.", picture: "pic.clients" },
    ],
    problems: [
      { q: "The client cannot sign in.", a: "Open the client and click Resend Invite." },
    ],
    related: ["leads", "presentations"],
  },
  {
    slug: "email",
    purpose: "Send and receive project email, filed by project.",
    steps: [
      { text: "Open the Inbox, then the Email tab.", picture: "pic.inbox-email" },
      { text: "Open a project's Email page to see only its mail.", picture: "pic.project-mail" },
      { text: "Set your sending address and signature in Email Settings.", picture: "pic.settings-email" },
    ],
    problems: [
      { q: "An email is in Needs Sorting.", a: "Pick the project it belongs to." },
    ],
    related: ["ordering", "inbox"],
  },
  {
    slug: "time-tracking",
    purpose: "Log your time and see how much of the fee it has used.",
    steps: [
      { text: "Click My Time, then start the timer for a project.", picture: "pic.time" },
      { text: "Open the project's Time page to see the fee used.", picture: "pic.project-time" },
    ],
    problems: [
      { q: "I forgot to start the timer.", a: "Add the time by hand on My Time." },
    ],
    related: ["variations", "invoices-and-bills"],
  },
  {
    slug: "variations",
    purpose: "Get the client's okay before changing approved work.",
    steps: [
      { text: "Open the project's Variations page, then raise a variation.", picture: "pic.project-variations" },
      { text: "Send it for signature. The change waits for their okay.", picture: "pic.project-variations" },
    ],
    problems: [
      { q: "The client agreed by phone.", a: "Click Record an Approval and note how they agreed." },
    ],
    related: ["selections", "invoices-and-bills", "signatures"],
  },
  // Batch 3: selections, sourcing, money and settings.
  {
    slug: "client-pricing",
    purpose: "Choose how the prices your client sees are worked out.",
    steps: [
      { text: "Open the project's Details, then find Budget and Pricing.", picture: "catalogue.pricing" },
      { text: "Pick retail, cost plus a markup, or a discount off retail.", picture: "catalogue.pricing" },
      { text: "Set an exact price on any one item in Selections.", picture: "selections.schedule" },
    ],
    problems: [
      { q: "Can clients see my cost?", a: "Never. They only see client prices." },
    ],
    related: ["budgets-and-margin", "trade-pricing", "best-margin-within-budget"],
  },
  {
    slug: "style-profiles-and-moodboards",
    purpose: "Turn your inspiration into a clear look and a moodboard.",
    steps: [
      { text: "Open the project's Moodboard.", picture: "pic.project-moodboard" },
      { text: "Drag pictures and finishes onto the board, then arrange them.", picture: "inspiration.moodboard" },
    ],
    problems: [
      { q: "I moved something by mistake.", a: "Press Cmd Z to undo." },
      { q: "Can I send it to the client?", a: "Download it as a PDF, or add it to a presentation." },
    ],
    related: ["inspiration", "presentations"],
  },
  {
    slug: "trade-pricing",
    purpose: "See what each product costs you and what you keep.",
    steps: [
      { text: "Open Suppliers and set each supplier's trade discount.", picture: "catalogue.suppliers" },
      { text: "Your cost and margin show beside each item in Selections.", picture: "selections.schedule" },
    ],
    problems: [
      { q: "A cost says unknown.", a: "Add the supplier's discount or a trade price." },
    ],
    related: ["suppliers", "client-pricing", "price-lists"],
  },
  {
    slug: "importing-products",
    purpose: "Bring a supplier's products and prices in for you.",
    steps: [
      { text: "Open Suppliers, then open the supplier.", picture: "catalogue.suppliers" },
      { text: "Set how often to import, then click Import Products Now.", picture: "catalogue.suppliers" },
    ],
    problems: [
      { q: "An import failed.", a: "Open Import History to see why, then try again." },
    ],
    related: ["suppliers", "price-lists", "catalogue"],
  },
  {
    slug: "price-lists",
    purpose: "Upload a supplier's price list as a spreadsheet.",
    steps: [
      { text: "Open Catalogue, then Import a Price List.", picture: "pic.catalogue-import" },
      { text: "Upload the file, check it, then import the products.", picture: "pic.catalogue-import" },
    ],
    problems: [
      { q: "The file will not read.", a: "Download the template and copy your rows into it." },
    ],
    related: ["importing-products", "catalogue"],
  },
  {
    slug: "add-from-a-link",
    purpose: "Add a product from any website by pasting its link.",
    steps: [
      { text: "Open Catalogue, then Add From a Link.", picture: "catalogue.add-link" },
      { text: "Paste the link, check what was found, then save it.", picture: "catalogue.add-link" },
    ],
    problems: [
      { q: "Some details are missing.", a: "Type them in before you save." },
    ],
    related: ["web-clipper", "catalogue"],
  },
  {
    slug: "web-clipper",
    purpose: "Save a product from any website while you look at it.",
    steps: [
      { text: "Go to the Web Clipper tab in the catalogue and download it.", picture: "catalogue.clipper" },
      { text: "Connect it with your token, then click it on any product page.", picture: "pic.settings-clipper" },
    ],
    problems: [
      { q: "It says not connected.", a: "Create a new token and paste it in again." },
    ],
    related: ["add-from-a-link", "catalogue"],
  },
  {
    slug: "schedule-views",
    purpose: "Change how Selections looks: layout, groups, filters and columns.",
    steps: [
      { text: "Use the buttons above the table to change the view.", picture: "selections.schedule" },
      { text: "Save a view to use it again later.", picture: "selections.schedule" },
    ],
    problems: [
      { q: "Columns are missing.", a: "Click Columns and tick the ones you want." },
    ],
    related: ["selections", "schedules"],
  },
  {
    slug: "schedule-fields-and-codes",
    purpose: "Give each item a code and add the details builders need.",
    steps: [
      { text: "Open an item in Selections to see its code and details.", picture: "selections.schedule" },
    ],
    problems: [
      { q: "Some items have no code.", a: "Use Number Items Without a Code in Schedule Tools." },
    ],
    related: ["selections", "schedule-views"],
  },
  {
    slug: "schedule-components",
    purpose: "Price a made to order piece from its parts.",
    steps: [
      { text: "Open the item in Selections, then add its parts.", picture: "selections.schedule" },
    ],
    problems: [
      { q: "The total looks too high.", a: "Check the same item is not counted in two rooms." },
    ],
    related: ["selections", "schedule-fields-and-codes"],
  },
  {
    slug: "schedule-import-export",
    purpose: "Bring a schedule in from a spreadsheet, or send one out.",
    steps: [
      { text: "Open the project, go to Selections, then click Schedule Tools.", picture: "selections.schedule" },
      { text: "Import a file and match each row to a product.", picture: "selections.schedule" },
    ],
    problems: [
      { q: "A row did not match.", a: "Search for the product and pick it by hand." },
    ],
    related: ["selections", "schedules"],
  },
  {
    slug: "schedules",
    purpose: "Download a neat schedule for the client, the studio or the builder.",
    steps: [
      { text: "Go to Selections in the project, then click Download Schedule.", picture: "selections.schedule" },
      { text: "Pick the client, studio or trade copy.", picture: "selections.schedule" },
    ],
    problems: [
      { q: "Supplier names show on the client copy.", a: "Untick that choice before you download." },
    ],
    related: ["selections", "schedule-import-export"],
  },
  {
    slug: "best-margin-within-budget",
    purpose: "Let the studio pick the mix that earns most within budget.",
    steps: [
      { text: "Open Selections, then Budget Tools.", picture: "selections.budget" },
      { text: "Check the changes, then apply them or keep your own.", picture: "selections.budget" },
    ],
    problems: [
      { q: "It changed a piece the client loves.", a: "Lock that item first, then run it again." },
    ],
    related: ["budget-rebalancer", "client-pricing"],
  },
  {
    slug: "budget-rebalancer",
    purpose: "Swap pieces for cheaper ones that keep the look.",
    steps: [
      { text: "In Selections, click Budget Tools, then pick the rebalance tool.", picture: "selections.budget" },
      { text: "Accept each swap you like, one at a time.", picture: "selections.budget" },
    ],
    problems: [
      { q: "The client already approved an item.", a: "Changing it may need a variation." },
    ],
    related: ["best-margin-within-budget", "variations"],
  },
  {
    slug: "finishes",
    purpose: "Keep paints, tiles, floors and fabrics as swatches.",
    steps: [
      { text: "Click Finishes in the menu to see your library.", picture: "pic.finishes" },
      { text: "Add finishes to a room on the project's Finishes page.", picture: "pic.project-finishes" },
    ],
    problems: [
      { q: "The client wants a change.", a: "Swap the finish, then mark it approved again." },
    ],
    related: ["samples", "selections"],
  },
  {
    slug: "samples",
    purpose: "Keep track of samples you ask for and lend out.",
    steps: [
      { text: "Open Finishes, then Samples.", picture: "pic.samples" },
      { text: "See each project's samples on its Samples page.", picture: "pic.project-samples" },
    ],
    problems: [
      { q: "A sample is late back.", a: "Open it to see who has it and when it is due." },
    ],
    related: ["finishes"],
  },
  {
    slug: "find-similar",
    purpose: "Find products like one you already have, or like a photo.",
    steps: [
      { text: "Open Catalogue, then search with a product or a photo.", picture: "catalogue.search" },
    ],
    problems: [
      { q: "Results look too different.", a: "Use the filters for size, price or type." },
    ],
    related: ["catalogue", "favourites-and-templates"],
  },
  {
    slug: "favourites-and-templates",
    purpose: "Star the products you love, and reuse whole rooms.",
    steps: [
      { text: "Go to the Catalogue, then open Favourites to see the ones you saved.", picture: "pic.catalogue-favourites" },
    ],
    problems: [
      { q: "A favourite is gone.", a: "It may be discontinued. Find something similar." },
    ],
    related: ["catalogue", "find-similar"],
  },
  {
    slug: "price-alerts",
    purpose: "Know when a chosen product changes price or stock.",
    steps: [
      { text: "Open Price Alerts from the catalogue or the project.", picture: "pic.catalogue-alerts" },
      { text: "Accept the new price, swap the item, or dismiss it.", picture: "pic.project-alerts" },
    ],
    problems: [
      { q: "Why did the margin drop?", a: "A supplier price went up. Check the alert." },
    ],
    related: ["selections", "catalogue"],
  },
  {
    slug: "fit-check",
    purpose: "Check each piece can get through the doors and up the stairs.",
    steps: [
      { text: "Open the project's Fit Check page.", picture: "pic.project-fit" },
      { text: "Add door, hall, stair and lift sizes for the home.", picture: "pic.project-fit" },
    ],
    problems: [
      { q: "A piece says No Size on File.", a: "Add its size in the catalogue." },
    ],
    related: ["floor-plans", "selections"],
  },
  {
    slug: "floor-plans",
    purpose: "Add a floor plan and place furniture at true size.",
    steps: [
      { text: "Open the project's Plans page, then add a plan.", picture: "brief-plans.plans" },
      { text: "Check the walls and scale, then place furniture.", picture: "pic.project-plans" },
    ],
    problems: [
      { q: "The plan read wrong.", a: "Fix the walls by hand, or draw the plan yourself." },
    ],
    related: ["viewing-in-3d", "fit-check"],
  },
  {
    slug: "viewing-in-3d",
    purpose: "Walk through the plan in 3D with your furniture in place.",
    steps: [
      { text: "Open a plan, then click View in 3D.", picture: "pic.project-plans" },
    ],
    problems: [
      { q: "Furniture is missing.", a: "Only placed pieces show. Place them on the plan first." },
    ],
    related: ["floor-plans", "renders"],
  },
  {
    slug: "one-time-links",
    purpose: "Share a presentation with a private link that works once.",
    steps: [
      { text: "Open the presentation, then make a one time link.", picture: "presentations.share" },
    ],
    problems: [
      { q: "The link stopped working.", a: "It works once on one device. Make a new one." },
    ],
    related: ["presentations"],
  },
  {
    slug: "supplier-deposits",
    purpose: "Track what each supplier needs paid, and when.",
    steps: [
      { text: "Open Finance, then Supplier Payments.", picture: "pic.supplier-payments" },
    ],
    problems: [
      { q: "Can I order before the client pays?", a: "Yes, but you must say why." },
    ],
    related: ["ordering", "finance"],
  },
  {
    slug: "connecting-xero",
    purpose: "Link Xero so invoices and bills go there.",
    steps: [
      { text: "Go to Settings, then Accounting, and click Connect Xero.", picture: "pic.settings-accounting" },
    ],
    problems: [
      { q: "Xero says disconnected.", a: "Click Reconnect Xero and sign in again." },
    ],
    related: ["invoices-and-bills", "card-payments"],
  },
  {
    slug: "payment-reminders",
    purpose: "Send polite reminders when invoices are late.",
    steps: [
      { text: "Go to Finance, then click Reminders at the top.", picture: "finance.reminders" },
      { text: "Set when reminders go out, then save.", picture: "pic.reminders" },
    ],
    problems: [
      { q: "A client asked us to stop.", a: "Pause reminders for that client." },
    ],
    related: ["invoices-and-bills", "finance"],
  },
  {
    slug: "margin-guardrails",
    purpose: "Get a warning before low margin prices reach a client.",
    steps: [
      { text: "Open Settings, then Accounting, to set your guardrails.", picture: "pic.settings-accounting" },
      { text: "The project header shows margin health.", picture: "pic.project-budget" },
    ],
    problems: [
      { q: "It stopped me sending.", a: "Fix the items pulling it down, or give a reason." },
    ],
    related: ["budgets-and-margin", "client-pricing"],
  },
  {
    slug: "reports",
    purpose: "See how the studio is going for any period.",
    steps: [
      { text: "Click Reports in the menu, then pick a report.", picture: "pic.reports" },
    ],
    problems: [
      { q: "I need the numbers in a spreadsheet.", a: "Click Download CSV on the report." },
    ],
    related: ["finance", "dashboard"],
  },
  {
    slug: "signatures",
    purpose: "Have clients sign proposals and selections online.",
    steps: [
      { text: "Send the agreement from the proposal page.", picture: "proposals.send" },
      { text: "See when it was signed on the proposal page.", picture: "proposals.signed" },
    ],
    problems: [
      { q: "The client lost the email.", a: "Open the request and click Resend." },
    ],
    related: ["proposals", "variations"],
  },
  {
    slug: "card-payments",
    purpose: "Let clients pay invoices by card.",
    steps: [
      { text: "Turn on card payments in Accounting settings.", picture: "pic.settings-accounting" },
      { text: "Each invoice then has a Pay by Card button.", picture: "finance.invoices" },
    ],
    problems: [
      { q: "A card payment is not showing.", a: "It can take a minute. Refresh the page." },
    ],
    related: ["invoices-and-bills", "connecting-xero"],
  },
  {
    slug: "passkeys",
    purpose: "Sign in with your face or fingerprint instead of a code.",
    steps: [
      { text: "Go to Settings, then click Security to see how you sign in.", picture: "pic.settings-security" },
      { text: "Click Add a Passkey and follow your device.", picture: "team.security" },
    ],
    problems: [
      { q: "I got a new phone.", a: "Add a passkey on the new phone too." },
    ],
    related: ["signing-in", "team"],
  },
];

export function getHowTo(slug: string) {
  return howTos.find((h) => h.slug === slug);
}
