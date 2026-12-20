import { expect, test, type Page } from "@playwright/test";
import { planFromTemplate } from "../lib/planning/rules";
import { addDays } from "../lib/tasks/model";
import { standardResidentialTemplate } from "../lib/tasks/templates";
import { allowOrderBeforePayment, people, settled, signIn } from "./fixtures";

const shown = { visible: true } as const;
const form = (page: Page, name: string) => page.getByRole("form", { name, exact: true }).filter(shown);
const text = (page: Page, value: string | RegExp) => page.getByText(value).filter(shown);
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" }).filter(shown);
const heading = (page: Page) => page.getByRole("heading", { level: 1 }).filter(shown);
const run = Date.now().toString(36);
const supplierEmail = `orders.${run}@e2e-planning-supplier.studioanju.test`;
const todayInBrisbane = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Brisbane", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const shortDate = (iso: string) => new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
const longDay = (iso: string) => new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));

const stepHeading = (page: Page, name: string) => page.getByRole("heading", { level: 2, name: new RegExp(`^${name}`) }).filter(shown);

// The Project Setup Wizard's Fresh path: a client and a project name, then Continue through to Review and Create.
async function createWithWizard(page: Page, client: string, name: string) {
  await page.goto("/projects/new");
  await expect(stepHeading(page, "Start From")).toBeVisible();
  await button(page, /^Fresh/).click();
  await button(page, /^Continue/).click();
  await expect(stepHeading(page, "Client")).toBeVisible();
  await page.getByLabel("Client Name").filter(shown).fill(client);
  await button(page, /^Continue/).click();
  await expect(stepHeading(page, "Project")).toBeVisible();
  await page.getByLabel("Project Name").filter(shown).fill(name);
  for (const step of ["Rooms", "Brief and Inspiration", "Team and Client", "Next Step", "Review"]) {
    await button(page, /^Continue/).click();
    await expect(stepHeading(page, step)).toBeVisible();
  }
  await button(page, /^Create$/).click();
  await page.waitForURL(/\/projects\/[0-9a-f-]{36}$/);
  return page.url();
}

test("planning: one Inbox with three tabs, old Mail links redirect, and the Planning group in the menu", async ({ page }) => {
  await signIn(page, people.pm.email);

  // An old Mail address, as in a bookmark or the daily digest, opens the same view in the Email tab.
  await page.goto("/mail?view=drafts");
  await page.waitForURL(/\/inbox\/email\?view=drafts$/);
  await expect(heading(page)).toHaveText("Inbox");
  const tabs = page.getByRole("navigation", { name: "Inbox", exact: true }).filter(shown);
  await expect(tabs.getByRole("link", { name: /^Email/ })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("link", { name: /^Drafts to Approve/ }).filter(shown).first()).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("link", { name: "Trade Contacts" }).filter(shown)).toBeVisible();
  await page.goto("/mail/contacts");
  await page.waitForURL(/\/inbox\/email\/contacts$/);
  await expect(heading(page)).toHaveText("Trade Contacts");

  // The tabs move between Needs You, Activity and Email.
  await page.goto("/inbox/email");
  await tabs.getByRole("link", { name: /^Needs You/ }).click();
  await page.waitForURL(/\/inbox$/);
  await expect(tabs.getByRole("link", { name: /^Needs You/ })).toHaveAttribute("aria-current", "page");
  await tabs.getByRole("link", { name: /^Activity/ }).click();
  await page.waitForURL(/\/inbox\/activity$/);
  await expect(button(page, "Mark All as Seen")).toBeVisible();

  // One Inbox link in Work, no Mail link, and Tasks, Calendar, Arriving and My Time under Planning.
  const side = page.getByRole("complementary");
  await expect(side.locator("#nav-work").getByRole("link", { name: /^Inbox/ })).toBeVisible();
  await expect(side.getByRole("link", { name: /^Mail/ })).toHaveCount(0);
  const planning = side.locator("#nav-planning");
  for (const name of ["Tasks", "Calendar", "Arriving", "My Time"]) await expect(planning.getByRole("link", { name, exact: true })).toBeVisible();
  await expect(side.locator("#nav-work").getByRole("link", { name: "Tasks", exact: true })).toHaveCount(0);

  // Money holds Finance and Reports. Studio setup is one Settings item. Help sits apart at the foot, and the
  // person's own settings are in the account menu.
  await expect(side.locator("#nav-money").getByRole("link", { name: "Finance", exact: true })).toBeVisible();
  await expect(side.locator("#nav-money").getByRole("link", { name: "Reports", exact: true })).toBeVisible();
  await expect(side.getByRole("link", { name: "Supplier Payments" })).toHaveCount(0);
  await expect(side.locator("#nav-studio").getByRole("link", { name: "Settings", exact: true })).toBeVisible();
  for (const name of ["Team", "Branding", "Accounting", "Proposal Settings", "Security", "Web Clipper"]) await expect(side.getByRole("link", { name, exact: true })).toHaveCount(0);
  await expect(side.getByRole("list", { name: "Help" }).getByRole("link", { name: "Help", exact: true })).toBeVisible();
  await side.getByRole("button", { name: /^Account menu for / }).click();
  for (const name of ["My Security", "Notifications"]) await expect(page.getByRole("link", { name, exact: true }).filter(shown)).toBeVisible();
  // The Web Clipper lives in the catalogue now, not the account menu.
  await expect(page.getByRole("link", { name: "Web Clipper", exact: true }).filter(shown)).toHaveCount(0);
  await page.keyboard.press("Escape");
  await side.locator("#nav-studio").getByRole("link", { name: "Settings", exact: true }).click();
  await page.waitForURL(/\/settings$/);
  const settings = page.getByRole("list", { name: "Studio settings" }).filter(shown);
  for (const name of ["Team", "Project Templates", "Branding", "Proposals", "Email", "Accounting"]) await expect(settings.getByRole("link", { name: new RegExp(`^${name}`) })).toBeVisible();
  // The old Supplier Payments address still works.
  await page.goto("/supplier-payments");
  await expect(heading(page)).toHaveText("Supplier Payments");

  // The group folds away and stays folded on the next page.
  const group = side.getByRole("button", { name: "Planning", exact: true });
  await group.click();
  await expect(group).toHaveAttribute("aria-expanded", "false");
  await page.reload();
  await expect(side.getByRole("button", { name: "Planning", exact: true })).toHaveAttribute("aria-expanded", "false");
  await side.getByRole("button", { name: "Planning", exact: true }).click();
  await expect(side.getByRole("button", { name: "Planning", exact: true })).toHaveAttribute("aria-expanded", "true");
});

test("planning: a chosen item gets an order by date, and a delivery after installation is At Risk", async ({ page }) => {
  test.setTimeout(480_000);
  await signIn(page, people.pm.email);
  const lead = 28;
  const today = todayInBrisbane();
  const target = addDays(today, 120);
  const installation = planFromTemplate(standardResidentialTemplate, { start: today, target }).installation;
  const orderBy = addDays(installation, -lead);
  const product = `Planning Sofa ${run}`;

  // A supplier with a four week lead time, and one of its products.
  await page.goto("/suppliers/new");
  const supplier = form(page, "Supplier details");
  await supplier.getByLabel("Supplier Name").fill(`Planning Supplier ${run}`);
  await supplier.getByLabel("Usual Lead Time (Days)").fill(String(lead));
  await button(page, "Add Supplier").click();
  await page.waitForURL(/\/suppliers\/[0-9a-f-]{36}$/);
  await page.goto(`/catalogue/new?supplier=${page.url().split("/").pop()}`);
  await form(page, "Product details").getByLabel("Product Name").fill(product);
  await form(page, "Product details").getByLabel("Product Code").fill(`PS-${run}`);
  await form(page, "Product details").getByLabel("Retail Price (AUD)").fill("4400");
  await button(page, "Add Product").click();
  await page.waitForURL(/\/catalogue\/[0-9a-f-]{36}$/);

  // A project made through the wizard's Fresh path, then given a start and a target completion, gets its milestones.
  const projectUrl = await createWithWizard(page, `Planning Client ${run}`, `Planning Check ${run}`);
  await page.goto(`${projectUrl}/edit`);
  await settled(page);
  await page.getByLabel("Start Date").filter(shown).fill(today);
  await page.getByLabel("Target Completion Date").filter(shown).fill(target);
  await button(page, "Save Project").click();
  await page.waitForURL(/\/projects\/[0-9a-f-]{36}$/);
  await expect(page.locator('[data-guide="planning.at-risk"]').filter(shown)).toContainText(`Installation ${shortDate(installation)}`);

  // Nothing is chosen yet, so there is no order by date.
  await page.goto(`${projectUrl}/rooms`);
  await button(page, "Add a Room").click();
  await form(page, "Add room").getByLabel("Room Name").fill("Lounge");
  await form(page, "Add room").getByRole("button", { name: "Add Room" }).click();
  await expect(button(page, "Edit Lounge")).toBeVisible();
  await page.goto(`${projectUrl}/schedule`);
  await button(page, "Add an item to Lounge").click();
  await form(page, "Add item").getByLabel("What Is Needed").fill("Sofa");
  await form(page, "Add item").getByRole("button", { name: "Add Item" }).click();
  await expect(page.getByRole("columnheader", { name: "Order By" }).filter(shown)).toBeVisible();
  await expect(page.locator('[data-guide="planning.order-by"]').filter(shown)).toHaveCount(0);

  // Choosing the product gives it an order by date: installation less the supplier's lead time.
  await button(page, "0 Options").click();
  const search = page.getByRole("search", { name: "Search the catalogue" }).filter(shown);
  await search.getByLabel("Add a Product From the Catalogue").fill(product.toLowerCase());
  await search.getByRole("button", { name: "Search" }).click();
  await button(page, `Add ${product} as an option`).click();
  await button(page, `Select ${product}`).click();
  await page.keyboard.press("Escape");
  await expect(page.locator('[data-guide="planning.order-by"]').filter(shown)).toHaveText(shortDate(orderBy));

  // The project's Tasks tab has the Installation milestone and lists the order by date.
  await page.goto(`${projectUrl}/tasks`);
  await expect(page.getByRole("link", { name: "Installation", exact: true }).filter(shown).first()).toBeVisible();
  const orderByPanel = page.locator("#order-by");
  await expect(orderByPanel).toContainText("Sofa");
  await expect(orderByPanel).toContainText(`Order by ${shortDate(orderBy)}`);

  // Order it. Its expected delivery is the order date plus the lead time, which is before installation.
  await page.goto(`${projectUrl}/orders`);
  await button(page, "Write a Stock Check Email").click();
  await page.waitForURL(/\/orders\/[0-9a-f-]{36}$/);
  const stockUrl = page.url();
  await form(page, "Email to supplier").getByLabel("Send To").fill(supplierEmail);
  await button(page, "Send to Supplier").click();
  await expect(text(page, "Sent to the supplier")).toBeVisible();
  const answer = form(page, `Supplier's answer for ${product}`);
  await answer.getByLabel("Status").selectOption("available");
  await answer.getByRole("button", { name: "Save" }).click();
  await expect(text(page, "Updated")).toBeVisible();
  await button(page, "Prepare an Order for In Stock Items").click();
  await page.waitForURL((url) => /\/orders\/[0-9a-f-]{36}$/.test(url.pathname) && url.toString() !== stockUrl);
  await allowOrderBeforePayment(page);
  await button(page, "Send Order to Supplier").click();
  await expect(form(page, `Supplier's answer for ${product}`).getByLabel("Status")).toHaveValue("ordered");
  const orderUrl = page.url();
  await page.goto(projectUrl);
  await expect(page.locator('[data-guide="planning.at-risk"]').filter(shown)).toContainText("On Track");

  // The supplier says it is on back order until after installation. One click applies the new date.
  const late = addDays(installation, 10);
  await page.goto(orderUrl);
  await settled(page);
  await page.getByLabel("Record a Reply You Received Elsewhere").filter(shown).fill(`Hi, the sofa is on back order. New ETA ${longDay(late)}. Sorry for the delay.`);
  await button(page, "Record Reply").click();
  await expect(text(page, "Update the Delivery Date?")).toBeVisible();
  await expect(page.getByLabel("Expected Delivery").filter(shown)).toHaveValue(late);
  await button(page, "Update Date").click();
  await expect(text(page, /At Risk: .* arrives after installation/)).toBeVisible();

  // At Risk shows on the overview with the reason, on Arriving, and in Needs You.
  await page.goto(projectUrl);
  const status = page.locator('[data-guide="planning.at-risk"]').filter(shown);
  await expect(status).toContainText("At Risk");
  await expect(status).toContainText(`${product} arrives after installation`);
  await page.goto("/arriving");
  await expect(page.getByRole("list", { name: "Arrives After Installation" }).filter(shown)).toContainText(product);
  await page.goto("/inbox");
  await expect(page.getByRole("list", { name: "Urgent" }).filter(shown)).toContainText(`At Risk: ${product} arrives after installation`);

  // The change is in the project's activity, and nothing moved without a record.
  await page.goto(`${projectUrl}/activity`);
  await expect(text(page, /moved the expected delivery of 1 item/).first()).toBeVisible();
});
