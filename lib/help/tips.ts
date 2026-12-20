// Short contextual help shown beside fields and headings. Each key links to a help article.
export const tips = {
  "auth.email": {
    text: "Use the email address your studio invited. We send a one time code there, so there is no password to remember.",
    article: "signing-in",
  },
  "auth.code": {
    text: "The 6 digit code is in the email we just sent. It works once and expires after 10 minutes.",
    article: "signing-in",
  },
  "dashboard.role": {
    text: "Your role decides what you can see and change. Clients never see trade costs or studio margin.",
    article: "roles-and-permissions",
  },
  "branding.primaryColor": {
    text: "The main colour for headings and buttons in presentations, PDFs and emails sent to your clients.",
    article: "studio-branding",
  },
  "branding.accentColor": {
    text: "A highlight colour used sparingly, for example on links and key figures.",
    article: "studio-branding",
  },
  "branding.logo": {
    text: "Your logo appears on client presentations, proposals and emails. A vector file (SVG) gives the sharpest result.",
    article: "studio-branding",
  },
  "support.topic": {
    text: "Picking the closest topic helps us route your request to the right person.",
    article: "contacting-support",
  },
  "support.message": {
    text: "Include what you were trying to do and what happened instead. We attach the page you were on automatically.",
    article: "contacting-support",
  },
  "client.email": {
    text: "Used later to invite the client to view and approve presentations. You can add it when you are ready.",
    article: "clients",
  },
  "project.stage": {
    text: "Where the project is up to, from Brief through to Handover. It moves on by itself as the work is done. Click a stage on the bar to move it yourself.",
    article: "projects",
  },
  "project.budget": {
    text: "The total the client has to spend on furniture, finishes and fittings for this project.",
    article: "budgets-and-margin",
  },
  "project.gst": {
    text: "Tick this if the client's figure already includes GST. Most household budgets do.",
    article: "budgets-and-margin",
  },
  "project.margin": {
    text: "The share of the budget, before GST, your studio aims to keep after paying suppliers. Clients never see this.",
    article: "budgets-and-margin",
  },
  "margin.selected": {
    text: "Selected Margin comes from the selections: what the client will pay less your trade cost, before GST. It changes as you choose products.",
    article: "budgets-and-margin",
  },
  "margin.invoiced": {
    text: "Invoiced Margin comes from Invoices and Bills: client invoices less supplier bills, before GST. It only counts what has been invoiced and billed.",
    article: "invoices-and-bills",
  },
  "project.tradeSpend": {
    text: "The most you can spend with suppliers, before GST, and still reach your target margin.",
    article: "budgets-and-margin",
  },
  "room.budget": {
    text: "How much of the project budget is set aside for this room. Room budgets should add up to the project budget.",
    article: "budgets-and-margin",
  },
  "room.dimensions": {
    text: "Room size in metres, for example 4.2. Used later to check that furniture fits.",
    article: "projects",
  },
  "import.kind": {
    text: "Tell us what the document is so we read it the right way.",
    article: "importing-a-document",
  },
  "import.draft": {
    text: "These details were read from your document by AI. Nothing is saved to the project until you check them and choose Apply.",
    article: "importing-a-document",
  },
  "proposal.notes": {
    text: "Anything you want the proposal to say that is not already in the project, such as your approach or what is excluded.",
    article: "proposals",
  },
  "proposal.fee": {
    text: "Your design fee including GST. Leave it empty to keep fees out of the proposal.",
    article: "proposals",
  },
  "inspiration.room": {
    text: "Tie the image to one room, or leave it on the whole project. Room images shape that room's style profile.",
    article: "inspiration",
  },
  "inspiration.link": {
    text: "Paste the address of a web page. We find the images on it and you choose which to keep.",
    article: "inspiration",
  },
  "inspiration.photo": {
    text: "Photos of the room as it is now are kept apart from inspiration. They record what is there today and are used later for renders.",
    article: "inspiration",
  },
  "inspiration.pinterest": {
    text: "Paste the link to a public Pinterest board. Its most recent pins are imported, and new pins are added each night.",
    article: "pinterest-boards",
  },
  "inspiration.describe": {
    text: "Describe a look in words and AI makes concept images. They are ideas to react to, not real products.",
    article: "inspiration",
  },
  "inspiration.moodboard": {
    text: "The moodboard is the tidy selection you can show a client. Untick to keep an image for reference only.",
    article: "style-profiles-and-moodboards",
  },
  "profile.summary": {
    text: "The design direction in a few sentences. It guides furniture and finish suggestions later.",
    article: "style-profiles-and-moodboards",
  },
  "profile.palette": {
    text: "The colours that define the scheme. Write each on its own line as a hex code followed by a name.",
    article: "style-profiles-and-moodboards",
  },
  "profile.avoid": {
    text: "Styles, colours or materials the client does not want. These are kept out of suggestions.",
    article: "style-profiles-and-moodboards",
  },
  "supplier.discount": {
    text: "The percentage off retail this supplier gives your studio, for example 10 or 40. Used to work out what each product costs you.",
    article: "trade-pricing",
  },
  "supplier.leadTime": {
    text: "How long orders usually take to arrive. Shown when you are choosing products for a project.",
    article: "suppliers",
  },
  "supplier.orderEmail": {
    text: "Where stock checks and orders for this supplier are sent.",
    article: "suppliers",
  },
  "supplier.active": {
    text: "Turn off to stop suggesting this supplier's products and pause their imports, without deleting anything.",
    article: "suppliers",
  },
  "supplier.rule": {
    text: "A different discount for one brand or one category. A brand rule beats a category rule, and both beat the supplier's usual discount.",
    article: "trade-pricing",
  },
  "import.startUrls": {
    text: "Where to begin reading the supplier's site. The shop home page works for most. Use a collection page to bring in just one range.",
    article: "importing-products",
  },
  "import.tier": {
    text: "Product Feed and Page Data is fastest and works for most online shops. Read Pages With AI handles sites without product data. Signed In Trade Portal signs in with your saved trade login first and saves the prices as trade prices.",
    article: "importing-products",
  },
  "import.schedule": {
    text: "How often to check the supplier's site again for new products, price changes and discontinued lines.",
    article: "importing-products",
  },
  "import.limit": {
    text: "A cap on how many products one import brings in. Raise it for a large range.",
    article: "importing-products",
  },
  "import.proxy": {
    text: "Sends requests through a paid proxy service. Only switch it on if imports fail because the site blocks them.",
    article: "importing-products",
  },
  "import.credentials": {
    text: "Your studio's own trade account for this supplier, with the address of the portal's sign in page. It is encrypted and never shown again after saving.",
    article: "importing-products",
  },
  "product.brand": {
    text: "Brand and category decide which discount rule applies, so spell them the same way as in your rules.",
    article: "trade-pricing",
  },
  "product.category": {
    text: "The type of product, for example Sofas or Lighting. Used for discount rules and for filtering the catalogue.",
    article: "catalogue",
  },
  "product.retail": {
    text: "The price the public pays, including GST.",
    article: "trade-pricing",
  },
  "product.trade": {
    text: "The exact price the supplier charges you, including GST, if you know it. It overrides discount rules and is kept when the site is next imported.",
    article: "trade-pricing",
  },
  "product.size": {
    text: "Overall size in millimetres. Used later to check a piece fits the room.",
    article: "catalogue",
  },
  "product.cost": {
    text: "What you pay comes from the trade price if one is set, otherwise from your discount rules. Margin is what you keep when the client pays retail.",
    article: "trade-pricing",
  },
  "catalogue.csv": {
    text: "A spreadsheet saved as CSV with one row per product option. Only the name column is required.",
    article: "price-lists",
  },
  "schedule.searchWords": {
    text: "Other words to try if the item's name finds nothing in the catalogue, such as what a supplier might call it. They also help describe the item when matching by style.",
    article: "selections",
  },
  "schedule.suggest": {
    text: "Suggested from the room, the brief and the scope. Untick anything you do not want before adding.",
    article: "selections",
  },
  "schedule.optimise": {
    text: "A calculation. It tries every sensible combination and returns the one with the most margin that stays in budget.",
    article: "best-margin-within-budget",
  },
  "schedule.minFit": {
    text: "Stops lower scoring products being chosen just because they earn more. A higher number keeps the result closer to the style profile.",
    article: "best-margin-within-budget",
  },
  "schedule.margin": {
    text: "What your studio keeps on the items selected so far: what the client pays less what you pay suppliers, with GST taken out of both.",
    article: "best-margin-within-budget",
  },
  "plan.upload": {
    text: "A floor plan from the architect, builder or real estate listing. Plans with printed room dimensions give the most accurate result.",
    article: "floor-plans",
  },
  "listing.upload": {
    text: "Drag in the listing photos and floor plan the agent or client sent. Each photo is sorted into outside or a room for you to check.",
    article: "site-photos",
  },
  "plan.ceiling": {
    text: "Height from floor to ceiling. Used for the 3D view and for renders.",
    article: "floor-plans",
  },
  "plan.external": {
    text: "Tick for walls on the outside of the building. They are drawn thicker and are where windows usually sit.",
    article: "floor-plans",
  },
  "plan.scale": {
    text: "If you know the true length of this wall, enter it and the whole plan is resized to match. Doors and windows keep their own sizes.",
    article: "floor-plans",
  },
  "plan.check": {
    text: "Each room read from the plan, with how sure the reading is. Fix a name or size, choose the project room it is, then fill in your room sizes.",
    article: "floor-plans",
  },
  "plan.autoPlace": {
    text: "Places each room's chosen products at their real size: the sofa facing the focal wall, the bed on the longest solid wall, chairs around the table. Move anything afterwards.",
    article: "floor-plans",
  },
  "plan.offset": {
    text: "How far along the wall the opening starts, measured from the wall's first end.",
    article: "floor-plans",
  },
  "plan.roomLink": {
    text: "Connects this space on the plan to a room in the project, so that room's selected furniture appears here in 3D.",
    article: "viewing-in-3d",
  },
  "render.base": {
    text: "A site photo, a saved 3D view or the floor plan keeps the true shape of the room. An inspiration picture lends only its mood. A description only gives a typical room of that kind.",
    article: "renders",
  },
  "schemes.steer": {
    text: "Plain words the AI takes into account, such as a style, a colour to avoid or a piece to keep. It still only uses real products from your suppliers.",
    article: "room-schemes",
  },
  "render.notes": {
    text: "Anything specific for this picture, such as a feature to show or what to change. Only the products ticked above are shown.",
    article: "renders",
  },
  "render.fromView": {
    text: "The picture of this exact view becomes the starting point, so walls, doors and windows stay where they really are.",
    article: "renders",
  },
  "presentation.intro": {
    text: "A short welcome shown on the first screen, in your own words.",
    article: "presentations",
  },
  "presentation.section": {
    text: "Each section is one screen the client swipes through. Add them in the order you would talk through the design.",
    article: "presentations",
  },
  "presentation.invite": {
    text: "The client signs in with this address using an emailed code. They see only this project's published presentations.",
    article: "presentations",
  },
  "presentation.sms": {
    text: "Optional. If you add a mobile, the client also gets a text when a presentation is published.",
    article: "presentations",
  },
  "presentation.link": {
    text: "The person's name is shown beside their comments and approvals, so you know who said what.",
    article: "one-time-links",
  },
  "order.notes": {
    text: "AI works your notes into the email. The item list, codes and quantities are always kept exactly.",
    article: "ordering",
  },
  "order.lockedOnly": {
    text: "Tick to ask only about items that are locked, which includes everything a client has approved.",
    article: "ordering",
  },
  "order.to": {
    text: "Filled in from the supplier's order email. Changing it here applies to this email only.",
    article: "ordering",
  },
  "order.pasteReply": {
    text: "If the supplier phoned or replied to your own inbox, paste what they said so the record is complete.",
    article: "ordering",
  },
  "project.sellPolicy": {
    text: "How the price a client pays is worked out for every item on this project. You can still set an exact price on any single item.",
    article: "client-pricing",
  },
  "schedule.clientPrice": {
    text: "An exact price the client pays for one of this item, including GST. It overrides the project's pricing for this item only.",
    article: "client-pricing",
  },
  "team.role": {
    text: "Studio Admins can change the team, branding, suppliers and pricing policy. Designers run projects and see costs but cannot change those.",
    article: "team",
  },
  "branding.upload": {
    text: "PNG, JPG or WebP up to 2 MB. Use a wide logo with a transparent background for the cleanest result.",
    article: "studio-branding",
  },
  "plan.underlay": {
    text: "Shows your uploaded plan faintly behind the drawing so you can check walls against it. Available when the plan was uploaded as an image, not a PDF.",
    article: "floor-plans",
  },
  "xero.sales_account": {
    text: "The income account in Xero that client invoices are recorded against. Most studios use their main sales account.",
    article: "connecting-xero",
  },
  "xero.purchases_account": {
    text: "The account in Xero that supplier bills are recorded against, usually cost of goods sold or purchases.",
    article: "connecting-xero",
  },
  "xero.bank_account": {
    text: "The bank account supplier payments come out of. Only needed if you pay bills in a batch from here.",
    article: "connecting-xero",
  },
  "xero.tracking": {
    text: "If you choose a tracking category, each project is added to it as an option, so Xero reports can be split by project.",
    article: "connecting-xero",
  },
  "xero.approve_invoices": {
    text: "Ticked, invoices arrive in Xero approved and the client gets a page to pay on. Unticked, they arrive as drafts for your bookkeeper to approve.",
    article: "connecting-xero",
  },
  "finance.accruals": {
    text: "Revenue and cost of sales count each invoice and bill on its own date, whether or not it has been paid. This is the accruals basis. Cash Received and Cash Paid Out count payments on the day they were made.",
    article: "finance",
  },
  "finance.g1": {
    text: "G1 on your BAS: total sales for the period, including GST.",
    article: "finance",
  },
  "finance.1a": {
    text: "1A on your BAS: the GST you charged on sales in the period.",
    article: "finance",
  },
  "finance.1b": {
    text: "1B on your BAS: the GST you paid on purchases in the period, which you claim back.",
    article: "finance",
  },
  "finance.margin": {
    text: "Gross profit as a share of revenue, before GST. Early in a project it can look high, because a deposit is invoiced before supplier bills arrive.",
    article: "finance",
  },
  "money.invoice_kind": {
    text: "A deposit or progress payment is one line for an amount. A final invoice lists every selected item, less what has already been invoiced.",
    article: "invoices-and-bills",
  },
  "money.batch": {
    text: "A batch payment groups several bills into one bank file. Xero records them as paid when the batch is made, so make it when you are ready to load the file into your bank.",
    article: "invoices-and-bills",
  },
  "security.passkey_name": {
    text: "A name that tells you which device or password manager holds this passkey, so you know which one to remove if a device is lost.",
    article: "passkeys",
  },
  "render.change": {
    text: "Changes one piece in this picture to the product now selected for that item, leaving the rest of the picture as it is.",
    article: "renders",
  },
  "wizard.start": {
    text: "Pick a lead to carry its details across, a document to have them read for you, or start fresh.",
    article: "project-setup",
  },
  "wizard.client": {
    text: "Check the name, email and mobile. If the client is already on file, use them so their projects stay together.",
    article: "project-setup",
  },
  "wizard.project": {
    text: "The name is suggested from the suburb and surname. The budget starts from the range they chose on the website.",
    article: "project-setup",
  },
  "wizard.rooms": {
    text: "Tap each room in the project. Sizes and room budgets are optional, and Split the Budget Evenly fills the budgets for you.",
    article: "project-setup",
  },
  "wizard.brief": {
    text: "Their enquiry message is the starting brief. Add a Pinterest board link or files if you have them.",
    article: "project-setup",
  },
  "wizard.team": {
    text: "Choose who runs the project. Invite the client now, or later from their page.",
    article: "project-setup",
  },
  "wizard.next": {
    text: "Most leads get a proposal first. Studio admins can start a project straight away for work agreed offline.",
    article: "project-setup",
  },
  "wizard.review": {
    text: "Nothing is made until you press Create. Pressing it twice never makes two projects.",
    article: "project-setup",
  },
  "wizard.checklist": {
    text: "Each item ticks itself when the work is on the project. The card goes once everything is done, or when you dismiss it.",
    article: "project-setup",
  },
} as const;

export type TipKey = keyof typeof tips;
