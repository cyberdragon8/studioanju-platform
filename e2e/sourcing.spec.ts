import { expect, test, type Page } from "@playwright/test";
import { openProjectMore, people, projectTab, settled, signIn } from "./fixtures";

// Find Similar, Fit Check, favourites and room templates, price and stock alerts, and the sample library.
// Runs with AI_MOCK=1, so looking at a photo and describing products give fixed answers.

const shown = { visible: true } as const;
const form = (page: Page, name: string) => page.getByRole("form", { name }).filter(shown);
const text = (page: Page, value: string | RegExp) => page.getByText(value).filter(shown);
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name }).filter(shown);
const link = (page: Page, name: string | RegExp) => page.getByRole("link", { name }).filter(shown);
const list = (page: Page, name: string | RegExp) => page.getByRole("list", { name }).filter(shown);

const priceList = (largeSofa: number) => `name,sku,category,retail_price,width_mm,depth_mm,height_mm,materials,colour
Harbour Sofa Large,HS1,Sofas,${largeSofa},2300,1000,900,linen,oatmeal
Harbour Sofa Compact,HS2,Sofas,5200,2000,900,780,linen,oatmeal
Harbour Sofa Slim,HS3,Sofas,5000,1900,850,760,linen,sand
Harbour Console,HC1,Tables,1200,1500,400,800,oak,natural oak
`;

// A one pixel PNG, enough for the browser to read as a picture.
const pixel = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

const brisbaneDay = (offsetDays: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Brisbane", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(Date.now() + offsetDays * 86_400_000));

async function importPrices(page: Page, supplierId: string, csv: string) {
  await page.goto(`/catalogue/import?supplier=${supplierId}`);
  await page.getByLabel("Price List File").filter(shown).setInputFiles({ name: "prices.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await button(page, "Check This File").click();
  await button(page, /^Import \d+ Products?$/).click();
  await page.waitForURL(/\/catalogue\?supplier=/);
}

async function createProject(page: Page, name: string, room: string, budget?: string) {
  await page.goto("/projects/new?start=scratch");
  const create = page.locator("form", { has: page.getByRole("button", { name: "Create Project" }) }).filter(shown);
  await create.getByLabel("Project Name").fill(name);
  if (budget) await create.getByLabel("Client Budget (AUD)").fill(budget);
  await create.getByRole("button", { name: "Create Project" }).click();
  await page.waitForURL(/\/projects\/[0-9a-f-]{36}$/);
  const id = page.url().split("/").pop()!;
  await projectTab(page, "Rooms").click();
  await page.waitForURL(/\/rooms$/);
  await button(page, "Add a Room").click();
  await form(page, "Add room").getByLabel("Room Name").fill(room);
  await form(page, "Add room").getByRole("button", { name: "Add Room" }).click();
  await expect(button(page, `Edit ${room}`)).toBeVisible();
  return id;
}

test("sourcing: fit check, find similar, favourites, room templates, price alerts and the sample library", async ({ page }) => {
  // A long flow, and the dev server compiles each page on first visit.
  test.setTimeout(480_000);
  await signIn(page, people.sel.email);

  // A supplier at 40% off retail with four products that have sizes.
  await page.goto("/suppliers/new");
  await form(page, "Supplier details").getByLabel("Supplier Name").fill("Sourcing Supplier");
  await form(page, "Supplier details").getByLabel("Trade Discount (%)").fill("40");
  await button(page, "Add Supplier").click();
  await page.waitForURL(/\/suppliers\/[0-9a-f-]{36}$/);
  const supplierId = page.url().split("/").pop()!;
  await importPrices(page, supplierId, priceList(5500));

  // A second project to apply a template to later, then the main one with a budget.
  await createProject(page, "Sourcing Second", "Lounge");
  const projectId = await createProject(page, "Sourcing Check", "Living Room", "8000");

  // Select the large sofa for a Sofa item.
  await projectTab(page, "Selections").click();
  await page.waitForURL(/\/schedule$/);
  await button(page, "Add an item to Living Room").click();
  await form(page, "Add item").getByLabel("What Is Needed").fill("Sofa");
  await form(page, "Add item").getByRole("button", { name: "Add Item" }).click();
  await expect(text(page, "Item added")).toBeVisible();
  await button(page, "0 Options").click();
  await page.getByLabel("Add a Product From the Catalogue").filter(shown).fill("Harbour Sofa Large");
  // The side menu has a Search button too, so press the one in the catalogue search.
  await page.getByRole("search", { name: "Search the catalogue" }).filter(shown).getByRole("button", { name: "Search" }).click();
  await button(page, "Add Harbour Sofa Large as an option").click();
  await expect(text(page, "Option added")).toBeVisible();
  const options = list(page, "Options for Sofa");
  await options.getByRole("button", { name: "Select Harbour Sofa Large" }).click();
  await expect(options).toContainText("Selected");
  // No access sizes yet, so there is no fit warning.
  await expect(text(page, "Will Not Fit")).toHaveCount(0);
  // The options are in a drawer over the schedule. Close it to reach the project's tabs.
  await page.keyboard.press("Escape");
  await expect(options).toHaveCount(0);

  // ----- Fit Check -----
  await openProjectMore(page, "Fit Check");
  await page.waitForURL(/\/fit$/);
  await expect(page.getByRole("heading", { name: "Fit Check", level: 1 }).filter(shown)).toBeVisible();
  await expect(text(page, "Add at least one access size above and each selected product will be checked.")).toBeVisible();
  await button(page, "Add an Access Size").click();
  const access = form(page, "Add access size");
  await access.getByRole("button", { name: "Add Access Size" }).click();
  await expect(access.getByText("Name it, like Front Door")).toBeVisible();
  await access.getByLabel("Name", { exact: true }).fill("Front Door");
  await access.getByRole("button", { name: "Add Access Size" }).click();
  await expect(access.getByText("Enter the door width")).toBeVisible();
  await access.getByLabel("Door Width (mm)").fill("82cm");
  await access.getByRole("button", { name: "Add Access Size" }).click();
  await expect(access.getByText("Enter millimetres between 100 and 20,000, like 820")).toBeVisible();
  await access.getByLabel("Door Width (mm)").fill("820");
  await access.getByLabel("Door Height (mm)").fill("2040");
  await access.getByLabel("Notes").fill("Door can come off its hinges");
  await access.getByRole("button", { name: "Add Access Size" }).click();
  await expect(text(page, "Access size added")).toBeVisible();
  const entry = page.getByRole("region", { name: "Way In to the Home access sizes" }).filter(shown);
  await expect(entry).toContainText("820 mm wide, 2,040 mm high");

  // The large sofa is 1,000 by 900 across its smaller face, so it cannot pass an 820 mm door.
  const room = page.getByRole("region", { name: "Living Room fit check" }).filter(shown);
  await expect(room).toContainText("Harbour Sofa Large");
  await expect(room).toContainText("Will Not Fit");
  await expect(room).toContainText("Will not fit through Front Door, 80 mm too big.");
  await expect(list(page, "Living Room fit summary")).toContainText("1 Will Not Fit");

  // The same warning shows on Selections.
  await projectTab(page, "Selections").click();
  await page.waitForURL(/\/schedule$/);
  await expect(text(page, "Will not fit through Front Door, 80 mm too big.").first()).toBeVisible();

  // ----- Find Similar, opened from the option, adds a match to the item in one press -----
  // Coming back by the tab shows the page as it was left, so the item's options can still be open.
  await settled(page);
  if (await button(page, "1 Option").count()) await button(page, "1 Option").click();
  await link(page, "Find similar to Harbour Sofa Large").click();
  await page.waitForURL(/\/catalogue\/similar\?product=/);
  await expect(page.getByRole("heading", { name: "Find Similar", level: 1 }).filter(shown)).toBeVisible();
  await expect(text(page, /Finding options for/)).toContainText("Sofa");
  const matches = list(page, "Similar products");
  await expect(matches).toContainText("Harbour Sofa Compact");
  await expect(matches).not.toContainText("Harbour Sofa Large");
  // Each match says why, from what is stored about the products.
  await expect(matches.getByRole("listitem").filter({ hasText: "Harbour Sofa Compact" })).toContainText(/Matches on|Similar overall look|Same kind of piece/);
  // Filters narrow the matches.
  const filters = form(page, "Filter similar products");
  await filters.getByRole("group", { name: /Price/ }).getByLabel("Price To").fill("5100");
  await filters.getByRole("button", { name: "Apply Filters" }).click();
  await page.waitForURL(/max=5100/);
  await expect(list(page, "Similar products")).toContainText("Harbour Sofa Slim");
  await expect(list(page, "Similar products")).not.toContainText("Harbour Sofa Compact");
  await link(page, "Clear Filters").click();
  await button(page, "Add Harbour Sofa Compact as an option").click();
  await expect(text(page, "Added as an option for Sofa")).toBeVisible();
  await expect(button(page, "Add Harbour Sofa Compact as an option")).toHaveText("Added");

  // ----- Find Similar from a photo: looked at once, with what it shows read back -----
  await page.goto("/catalogue");
  await button(page, "Find Similar From a Photo").click();
  await page.getByLabel("Photo to Match").filter(shown).setInputFiles({ name: "inspiration.png", mimeType: "image/png", buffer: pixel });
  await expect(text(page, "What the photo shows.")).toBeVisible({ timeout: 30_000 });
  await expect(form(page, "Filter photo matches")).toBeVisible();
  await page.keyboard.press("Escape");

  // ----- Favourites and collections -----
  await page.goto("/catalogue?q=Harbour");
  await button(page, "Add to Favourites: Harbour Console").click();
  await expect(text(page, "Added to Favourites")).toBeVisible();
  await expect(button(page, "Remove From Favourites: Harbour Console")).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("switch", { name: "Favourites Only" }).filter({ visible: true }).click();
  await page.waitForURL(/fav=1/);
  await expect(page.getByRole("status").filter(shown).filter({ hasText: /product/ })).toContainText("1 product");
  await expect(page.getByRole("switch", { name: "Favourites Only" }).filter({ visible: true })).toHaveAttribute("aria-checked", "true");

  await page.goto("/catalogue/favourites");
  await expect(page.getByRole("heading", { name: "Favourites", level: 1 }).filter(shown)).toBeVisible();
  await expect(list(page, "Favourite products")).toContainText("Harbour Console");
  await button(page, "New Collection").click();
  const collection = form(page, "New collection");
  await collection.getByRole("button", { name: "Add Collection" }).click();
  await expect(collection.getByText("Name the collection, like Go-To Sofas")).toBeVisible();
  await collection.getByLabel("Collection Name").fill("Go-To Tables");
  await collection.getByRole("button", { name: "Add Collection" }).click();
  await expect(text(page, "Collection added")).toBeVisible();
  await page.waitForURL(/collection=/);
  await expect(text(page, /Nothing is in Go-To Tables yet/)).toBeVisible();
  await link(page, "All Favourites").click();
  await page.locator("summary").filter({ hasText: "Collections" }).filter(shown).first().click();
  await page.getByLabel("Go-To Tables").filter(shown).check();
  await expect(text(page, "Added to Go-To Tables")).toBeVisible();
  await link(page, /^Go-To Tables/).click();
  await expect(list(page, "Go-To Tables products")).toContainText("Harbour Console");

  // ----- Room templates: save a room, then apply it to a room in another project -----
  await page.goto(`/projects/${projectId}/schedule`);
  await button(page, "Living Room actions").click();
  await page.getByRole("menuitem", { name: "Save as a Template" }).click();
  const save = form(page, "Save as a template");
  await save.getByLabel("Template Name").fill("");
  await save.getByRole("button", { name: "Save Template" }).click();
  await expect(save.getByText("Name the template, like Coastal Master Bedroom")).toBeVisible();
  await save.getByLabel("Template Name").fill("Coastal Living Room");
  await save.getByLabel("Kind of Room").fill("Living Room");
  await save.getByLabel("Style Tags").fill("coastal, relaxed");
  await save.getByRole("button", { name: "Save Template" }).click();
  await expect(text(page, "Template saved")).toBeVisible();
  await link(page, "Open the Template").click();
  await page.waitForURL(/\/catalogue\/templates\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "Coastal Living Room", level: 1 }).filter(shown)).toBeVisible();
  await expect(list(page, "Template items")).toContainText("Harbour Sofa Large");

  const apply = form(page, "Apply template");
  await apply.getByRole("button", { name: "Apply Template" }).click();
  await expect(apply.getByRole("alert")).toHaveText("Choose a project");
  await apply.getByLabel("Project").selectOption({ label: "Sourcing Second" });
  // The project has one room, so it is chosen.
  await expect(apply.getByLabel("Room")).toHaveValue(/[0-9a-f-]{36}/);
  await apply.getByRole("button", { name: "Apply Template" }).click();
  await expect(text(page, "Applied to Lounge.")).toBeVisible();
  await expect(text(page, "1 item added.")).toBeVisible();

  // The template is listed with its tags.
  await page.goto("/catalogue/templates");
  const templates = list(page, "Room templates");
  await expect(templates).toContainText("Coastal Living Room");
  await expect(templates).toContainText("coastal");

  // ----- Price and stock alerts: a new price list raises an alert on the project -----
  await importPrices(page, supplierId, priceList(5900));
  await page.goto(`/projects/${projectId}`);
  await openProjectMore(page, "Price Alerts");
  await page.waitForURL(/\/alerts$/);
  const open = list(page, "Open alerts");
  await expect(open.getByRole("listitem").filter({ hasText: "Harbour Sofa Large" })).toHaveCount(1);
  await expect(open).toContainText("Price Changed");
  await expect(open).toContainText("Retail was $5,500 and is now $5,900.");
  await expect(open).toContainText("The client price for this item goes up $400.");
  await expect(open).toContainText("The project stays within its $8,000 budget, with $2,100 left.");
  // A studio admin sees the margin effect too.
  await expect(open).toContainText(/Your margin on this line goes up/);

  // It is in the inbox, and on the studio wide list for both projects that have the sofa selected.
  await page.goto("/inbox");
  await expect(text(page, "Price Changed: Harbour Sofa Large").first()).toBeVisible();
  await page.goto("/catalogue/alerts");
  await expect(list(page, "Open alerts").getByRole("listitem").filter({ hasText: "Harbour Sofa Large" })).toHaveCount(2);

  // Substitutes are offered on request, within 15% of the price and in stock.
  await page.goto(`/projects/${projectId}/alerts`);
  await button(page, "Swap Harbour Sofa Large for a substitute").click();
  const substitutes = list(page, "Substitutes for Harbour Sofa Large");
  await expect(substitutes).toContainText("Harbour Sofa Compact");
  await expect(substitutes).not.toContainText("Harbour Console");
  await button(page, "Accept the new price of Harbour Sofa Large").click();
  await expect(text(page, "New price accepted")).toBeVisible();
  await expect(text(page, "Nothing selected on this project has changed since the last supplier import.")).toBeVisible();
  await expect(list(page, "Alerts dealt with")).toContainText("New Price Accepted");

  // On the other project, swap the sofa for a substitute.
  await page.goto("/catalogue/alerts");
  await button(page, "Swap Harbour Sofa Large for a substitute").click();
  await button(page, "Swap Harbour Sofa Large for Harbour Sofa Compact").click();
  await expect(text(page, "Swapped for Harbour Sofa Compact")).toBeVisible();
  await expect(text(page, "Selected products are checked every time a supplier's products are imported.")).toBeVisible();

  // ----- Sample library: add, check out to a project, see it overdue, check it in -----
  await page.goto("/finishes/samples/library");
  await expect(page.getByRole("heading", { name: "Sample Library", level: 1 }).filter(shown)).toBeVisible();
  await button(page, "Add a Sample").click();
  const sample = form(page, "Add a sample");
  await sample.getByRole("button", { name: "Add Sample" }).click();
  await expect(sample.getByText("Say what the sample is, like Oatmeal Linen Cutting")).toBeVisible();
  await sample.getByLabel("What It Is").fill("Oatmeal Linen Cutting");
  await sample.getByRole("button", { name: "Suggest a Label" }).click();
  await expect(sample.getByLabel("Label", { exact: true })).toHaveValue(/^S-\d{3}$/);
  await sample.getByRole("button", { name: "Add Sample" }).click();
  await expect(text(page, "Sample added")).toBeVisible();
  const samples = list(page, "Samples");
  const card = samples.getByRole("listitem").filter({ hasText: "Oatmeal Linen Cutting" }).first();
  await expect(card).toContainText("In Studio");

  await button(page, "Check out Oatmeal Linen Cutting").click();
  const out = form(page, "Check out a sample");
  await out.getByRole("button", { name: "Check Out" }).click();
  await expect(out.getByText("Choose the project the client belongs to")).toBeVisible();
  await out.getByLabel("Project").selectOption({ label: "Sourcing Check" });
  await out.getByLabel("Due Back By").fill(brisbaneDay(-3));
  await out.getByRole("button", { name: "Check Out" }).click();
  await expect(text(page, "Checked out").first()).toBeVisible();
  await expect(card).toContainText("With Client");
  await expect(card).toContainText(/Overdue by \d+ Days?/);
  await expect(text(page, /sample is overdue|samples are overdue/)).toBeVisible();

  // An overdue sample is in the inbox.
  await page.goto("/inbox");
  await expect(text(page, /Sample Overdue: S-\d{3}, Oatmeal Linen Cutting/).first()).toBeVisible();

  // The project lists the samples with its client, and checking in clears it.
  await page.goto(`/projects/${projectId}`);
  await openProjectMore(page, "Samples");
  await page.waitForURL(/\/samples$/);
  await expect(page.getByRole("heading", { name: "Samples With This Client", level: 1 }).filter(shown)).toBeVisible();
  await expect(list(page, "Samples")).toContainText("Oatmeal Linen Cutting");
  await button(page, "Check in Oatmeal Linen Cutting").click();
  await expect(text(page, "Checked in").first()).toBeVisible();
  await expect(text(page, /No samples are with this client/)).toBeVisible();

  // Its history records each move.
  await page.goto("/finishes/samples/library");
  await page.locator("summary").filter({ hasText: "History" }).filter(shown).first().click();
  const history = list(page, "History of Oatmeal Linen Cutting");
  await expect(history).toContainText("Checked in to the studio");
  await expect(history).toContainText("Checked out to a client, Sourcing Check");
  await expect(history).toContainText("Added to the library");
});

test("sourcing: clients cannot open sourcing screens", async ({ page }) => {
  await signIn(page, people.client.email);
  for (const path of ["/catalogue/alerts", "/catalogue/similar", "/catalogue/favourites", "/catalogue/templates", "/finishes/samples/library"]) {
    await page.goto(path);
    await expect(page).not.toHaveURL(new RegExp(path.replace(/\//g, "\\/")));
  }
});
