import { expect, test, type Page } from "@playwright/test";
import { mailTo, people, projectTab, settled, signIn } from "./fixtures";

const shown = { visible: true } as const;
const form = (page: Page, name: string) => page.getByRole("form", { name, exact: true }).filter(shown);
const text = (page: Page, value: string | RegExp) => page.getByText(value).filter(shown);
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" }).filter(shown);
const region = (page: Page, name: string) => page.getByRole("region", { name, exact: true }).filter(shown);
const supplierEmail = "orders@e2e-delivery-supplier.studioanju.test";
const tradeEmail = "sparky@e2e-trade.studioanju.test";
const daysFromNow = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

test("deliveries: client share, deposits, receiving, a claim, the calendar and the feed", async ({ page }) => {
  test.setTimeout(480_000);
  await signIn(page, people.pm.email);

  // A supplier at 40% off with one product, selected twice on a project.
  await page.goto("/suppliers/new");
  const supplier = form(page, "Supplier details");
  await supplier.getByLabel("Supplier Name").fill("Delivery Test Supplier");
  await supplier.getByLabel("Trade Discount (%)").fill("40");
  await supplier.getByLabel("Contact Name").fill("Robin Vale");
  await button(page, "Add Supplier").click();
  await page.waitForURL(/\/suppliers\/[0-9a-f-]{36}$/);
  await page.goto(`/catalogue/new?supplier=${page.url().split("/").pop()}`);
  await form(page, "Product details").getByLabel("Product Name").fill("Delivery Test Table");
  await form(page, "Product details").getByLabel("Product Code").fill("DTT-1");
  await form(page, "Product details").getByLabel("Retail Price (AUD)").fill("3300");
  await button(page, "Add Product").click();
  await page.waitForURL(/\/catalogue\/[0-9a-f-]{36}$/);

  await page.goto("/projects/new?start=scratch");
  const create = page.locator("form", { has: page.getByRole("button", { name: "Create Project" }) }).filter(shown);
  await create.getByLabel("Project Name").fill("Delivery Check");
  await create.getByRole("button", { name: "Create Project" }).click();
  await page.waitForURL(/\/projects\/[0-9a-f-]{36}$/);
  const projectUrl = page.url();

  // Nothing is on order yet, so there is nothing to receive.
  await projectTab(page, "Deliveries").click();
  await expect(text(page, "Nothing Is on Order Yet")).toBeVisible();

  await page.goto(`${projectUrl}/rooms`);
  await button(page, "Add a Room").click();
  await form(page, "Add room").getByLabel("Room Name").fill("Dining");
  await form(page, "Add room").getByRole("button", { name: "Add Room" }).click();
  await expect(button(page, "Edit Dining")).toBeVisible();
  await page.goto(`${projectUrl}/schedule`);
  await button(page, "Add an item to Dining").click();
  await form(page, "Add item").getByLabel("What Is Needed").fill("Side Table");
  await form(page, "Add item").getByLabel("Quantity").fill("2");
  await form(page, "Add item").getByRole("button", { name: "Add Item" }).click();
  await button(page, "0 Options").click();
  const search = page.getByRole("search", { name: "Search the catalogue" }).filter(shown);
  await search.getByLabel("Add a Product From the Catalogue").fill("delivery test table");
  await search.getByRole("button", { name: "Search" }).click();
  await button(page, "Add Delivery Test Table as an option").click();
  await button(page, "Select Delivery Test Table").click();
  await expect(text(page, "Delivery Test Table, Delivery Test Supplier")).toBeVisible();

  // Stock check, then a draft purchase order.
  await page.goto(`${projectUrl}/orders`);
  await button(page, "Write a Stock Check Email").click();
  await page.waitForURL(/\/orders\/[0-9a-f-]{36}$/);
  const stockUrl = page.url();
  await form(page, "Email to supplier").getByLabel("Send To").fill(supplierEmail);
  await button(page, "Send to Supplier").click();
  await expect(text(page, "Sent to the supplier")).toBeVisible();
  const answer = form(page, "Supplier's answer for Delivery Test Table");
  await answer.getByLabel("Status").selectOption("available");
  await answer.getByRole("button", { name: "Save" }).click();
  await expect(text(page, "Updated")).toBeVisible();
  await button(page, "Prepare an Order for In Stock Items").click();
  await page.waitForURL((url) => /\/orders\/[0-9a-f-]{36}$/.test(url.pathname) && url.toString() !== stockUrl);
  const orderUrl = page.url();
  await settled(page);

  // The client has paid nothing, so the order is held until someone records why it can go ahead.
  const clientPayment = region(page, "Client payment");
  await expect(clientPayment).toContainText("The client has paid $0.");
  // Half of the client's price for the two tables is their share, and none of it has been paid.
  await expect(clientPayment).toContainText(/The client is \$[\d,]+ short of their share\./);
  const before = mailTo(supplierEmail).length;
  await button(page, "Send Order to Supplier").click();
  await expect(text(page, /The client has not paid their share for these items yet\./)).toBeVisible();
  expect(mailTo(supplierEmail)).toHaveLength(before);
  const override = form(page, "Order before payment");
  await override.getByRole("button", { name: "Record Override" }).click();
  await expect(text(page, "Say why this order can go ahead")).toBeVisible();
  await override.getByLabel("Reason for Ordering Before Payment").fill("Deposit invoice is being paid today");
  await override.getByRole("button", { name: "Record Override" }).click();
  await expect(clientPayment).toContainText(`Ordering before payment was allowed by ${people.pm.name}`);
  await expect(clientPayment).toContainText("Reason: Deposit invoice is being paid today");
  await button(page, "Send Order to Supplier").click();
  await expect(form(page, "Supplier's answer for Delivery Test Table").getByLabel("Status")).toHaveValue("ordered");
  expect(mailTo(supplierEmail)).toHaveLength(before + 1);

  // Supplier payments on the order: no deposit by default, then the studio's 50% for a custom order.
  const payments = region(page, "Supplier payments");
  await expect(payments.getByText("Balance Due", { exact: true })).toBeVisible();
  await expect(payments).toContainText("$3,960");
  const deposit = form(page, "Supplier deposit");
  await button(page, "Use the Studio Default of 50%").click();
  await button(page, "Save Supplier Payments").click();
  await expect(text(page, "Supplier payment terms saved")).toBeVisible();
  await expect(payments.getByText("Deposit Due", { exact: true })).toBeVisible();
  await expect(payments).toContainText("$1,980");
  // A payment needs its date.
  await deposit.getByLabel("Deposit Paid (AUD)").fill("1980");
  await button(page, "Save Supplier Payments").click();
  await expect(text(page, "Enter the date the deposit was paid")).toBeVisible();
  await deposit.getByLabel("Date Deposit Paid").fill(daysFromNow(0));
  await deposit.getByLabel("Deposit Payment Reference").fill("EFT 4471");
  await button(page, "Save Supplier Payments").click();
  await expect(payments.getByText("Deposit Paid", { exact: true })).toBeVisible();

  // The studio list shows the balance still to pay, with no date yet.
  // The old Supplier Payments page now opens its view on Finance's Money Out tab.
  await page.goto("/supplier-payments");
  await expect(page).toHaveURL(/\/finance\?tab=money-out&view=supplier-payments$/);
  await expect(page.getByRole("link", { name: "Supplier Payments" }).filter(shown).first()).toHaveAttribute("aria-current", "page");
  const due = page.getByRole("region", { name: "Supplier payments" }).filter(shown);
  const row = due.getByRole("row").filter({ hasText: "Delivery Check" }).filter({ hasText: "No Date Yet" });
  await expect(row).toContainText("Balance");
  await expect(row).toContainText("$1,980");

  // Receiving: set a supplier date in the past, and the item is flagged late.
  await page.goto(projectUrl);
  await projectTab(page, "Deliveries").click();
  await expect(page.getByRole("heading", { level: 1 }).filter(shown)).toHaveText("Deliveries");
  await expect(text(page, "0 of 1 item received").first()).toBeVisible();
  await settled(page);
  await text(page, "Delivery Dates for Delivery Test Table").click();
  const dates = form(page, "Dates for Delivery Test Table");
  await dates.getByLabel("Expected Delivery Date").fill(daysFromNow(-5));
  await dates.getByLabel("Deliver To").selectOption("warehouse");
  await dates.getByRole("button", { name: "Save Dates" }).click();
  await expect(text(page, "Dates saved")).toBeVisible();
  await expect(text(page, /\d Days Late/).first()).toBeVisible();
  await expect(text(page, "1 running late")).toBeVisible();
  await page.goto("/arriving");
  await expect(page.getByRole("list", { name: "Running Late" }).filter(shown)).toContainText("Delivery Test Table");

  // One arrives in good order.
  await page.goto(`${projectUrl}/receiving`);
  await settled(page);
  await button(page, "Part delivery or a problem with Delivery Test Table").click();
  const receive = form(page, "Receive Delivery Test Table");
  await receive.getByLabel("How Many Arrived").fill("5");
  await receive.getByRole("button", { name: "Record Receipt" }).click();
  await expect(text(page, "Only 2 still to arrive on this line")).toBeVisible();
  await receive.getByLabel("How Many Arrived").fill("1");
  await receive.getByRole("button", { name: "Record Receipt" }).click();
  await expect(text(page, "1 of 2 Received")).toBeVisible();

  // The other arrives damaged, which opens a claim with a drafted email.
  await settled(page);
  await button(page, "Part delivery or a problem with Delivery Test Table").click();
  const problem = form(page, "Receive Delivery Test Table");
  await problem.getByLabel("How Many Arrived").fill("1");
  await problem.getByLabel("Condition").selectOption("damaged");
  await problem.getByRole("button", { name: "Record and Open a Claim" }).click();
  await expect(text(page, "Describe what is wrong, for the claim")).toBeVisible();
  await problem.getByLabel("What Is Wrong").fill("Cracked top on one corner");
  await problem.getByRole("button", { name: "Record and Open a Claim" }).click();
  await page.waitForURL(/\/receiving\/claims\/[0-9a-f-]{36}$/);
  const claimUrl = page.url();
  await expect(page.getByRole("heading", { level: 1 }).filter(shown)).toHaveText("Damaged: Delivery Test Table");
  await expect(text(page, "This item is held as not delivered.")).toBeVisible();
  await settled(page);
  const claimEmail = form(page, "Claim email to supplier");
  await expect(claimEmail.getByLabel("Send To")).toHaveValue(supplierEmail);
  await expect(claimEmail.getByLabel("Message")).toHaveValue(/Hi Robin,/);
  await expect(claimEmail.getByLabel("Message")).toHaveValue(/arrived damaged/);
  await expect(claimEmail.getByLabel("Message")).toHaveValue(/Cracked top on one corner/);
  const sentBefore = mailTo(supplierEmail).length;
  await button(page, "Send Claim to Supplier").click();
  // The status hint on this page always names "Supplier Contacted", so wait for the confirmation and the saved status itself.
  await expect(text(page, "Sent to the supplier")).toBeVisible({ timeout: 20_000 });
  await expect(form(page, "Claim status").getByLabel("Status")).toHaveValue("supplier_contacted");
  expect(mailTo(supplierEmail)).toHaveLength(sentBefore + 1);
  const claim = mailTo(supplierEmail).at(-1)!;
  expect(claim.subject).toContain("Damaged on Arrival: Delivery Test Table");
  // Like all project mail, the subject carries the project code so a reply finds its way back.
  expect(claim.subject).toMatch(/ \[[A-Z]{1,5}-\d{4,}\]$/);
  // A claim never names the client's project or shows a price.
  for (const secret of ["Delivery Check", "$", "1,980", "3,300"]) expect(claim.text, secret).not.toContain(secret);
  // It is kept with the order's own messages.
  await page.goto(orderUrl);
  await expect(page.getByRole("list", { name: "Messages with the supplier" }).filter(shown)).toContainText("Damaged on Arrival: Delivery Test Table");
  // And on the order's conversation in the project's mail.
  await page.goto(`${projectUrl}/mail?view=all`);
  await page.getByRole("list", { name: "Conversations" }).filter(shown).getByRole("link", { name: /Purchase Order PO-/ }).click();
  await page.waitForURL(/thread=[0-9a-f-]{36}/);
  await expect(page.getByRole("list", { name: "Messages" }).filter(shown)).toContainText("Cracked top on one corner");

  // The claim holds the item even once the replacement is ticked off, until the claim is closed.
  await page.goto(`${projectUrl}/receiving`);
  await settled(page);
  await expect(text(page, "Claim Open")).toBeVisible();
  await button(page, "Receive Delivery Test Table").click();
  await expect(text(page, "Claim Open")).toBeVisible();
  await expect(text(page, "0 of 1 item received").first()).toBeVisible();
  await page.goto(claimUrl);
  await settled(page);
  await form(page, "Claim status").getByLabel("Status").selectOption("closed");
  await button(page, "Save Claim").click();
  await expect(text(page, "This claim is closed.")).toBeVisible();

  // Everything is in, so the page prompts for the final invoice, and the roll up shows on Ordering and the Overview.
  await page.goto(`${projectUrl}/receiving`);
  await expect(text(page, "1 of 1 item received").first()).toBeVisible();
  await expect(text(page, "Everything for this project has been received.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Raise the Final Invoice" }).filter(shown)).toBeVisible();
  await projectTab(page, "Orders").click();
  await expect(text(page, "1 of 1 item received").first()).toBeVisible();
  await expect(text(page, "1 delivered, $3,960")).toBeVisible();
  await projectTab(page, "Overview").click();
  await expect(text(page, "1 of 1 item received").first()).toBeVisible();

  // The calendar: a trade booking, emailed with a calendar file.
  await page.goto(`${projectUrl}/calendar`);
  await expect(page.getByRole("heading", { level: 1 }).filter(shown)).toHaveText("Calendar");
  await settled(page);
  const add = form(page, "Add event");
  await add.getByLabel("Kind of Event").selectOption("trade");
  await add.getByRole("button", { name: "Add Event" }).click();
  await expect(text(page, "Enter a short title")).toBeVisible();
  await add.getByLabel("Title", { exact: true }).fill("Electrician for Pendant Lights");
  await add.getByLabel("Date", { exact: true }).fill(daysFromNow(0));
  await add.getByLabel("From", { exact: true }).fill("09:00");
  await add.getByLabel("To", { exact: true }).fill("11:00");
  await add.getByLabel("Trade Name").fill("Sam Sparks");
  await add.getByLabel("Email", { exact: true }).fill(tradeEmail);
  await add.getByRole("button", { name: "Add Event" }).click();
  await expect(text(page, "Event added")).toBeVisible();
  await page.getByRole("link", { name: /Electrician for Pendant Lights/ }).filter(shown).first().click();
  await expect(page.getByRole("heading", { name: "Edit Event" }).filter(shown)).toBeVisible();
  await settled(page);
  const booking = form(page, "Email the Booking to the Trade");
  await expect(booking.getByLabel("Send To")).toHaveValue(tradeEmail);
  await booking.getByLabel("Anything to Add").fill("Park in the driveway.");
  await booking.getByRole("button", { name: "Send Booking" }).click();
  await expect(text(page, "Booking emailed to the trade")).toBeVisible();
  const sent = mailTo(tradeEmail).at(-1)!;
  expect(sent.subject).toMatch(/^Booking: Electrician for Pendant Lights, /);
  expect(sent.text).toContain("9:00 am to 11:00 am");
  expect(sent.text).toContain("Park in the driveway.");
  expect(sent.attachments).toEqual(["booking.ics"]);

  // The agenda lists it, with its type in words.
  await page.goto(`${projectUrl}/calendar?view=agenda`);
  const agenda = page.getByRole("list", { name: "Agenda" }).filter(shown);
  await expect(agenda).toContainText("Trade Booking");
  await expect(agenda).toContainText("Electrician for Pendant Lights");

  // The studio calendar, and a private link for Google or Outlook.
  await page.goto("/calendar?view=agenda");
  await expect(page.getByRole("list", { name: "Agenda" }).filter(shown)).toContainText("Delivery Check");
  await settled(page);
  await button(page, "Create My Calendar Link").click();
  const link = page.getByLabel("Your Calendar Link").filter(shown);
  await expect(link).toHaveValue(/\/api\/calendar\/feed\/[0-9a-f]{48}$/);
  const feedUrl = new URL(await link.inputValue());
  const feed = await page.request.get(feedUrl.pathname);
  expect(feed.status()).toBe(200);
  expect(feed.headers()["content-type"]).toContain("text/calendar");
  const ics = (await feed.text()).replace(/\r\n /g, "");
  expect(ics).toContain("BEGIN:VCALENDAR");
  expect(ics).toContain("Electrician for Pendant Lights (Delivery Check)");
  // The feed never carries a price.
  expect(ics).not.toContain("$");
  expect((await page.request.get(`/api/calendar/feed/${"0".repeat(48)}`)).status()).toBe(404);
  // Replacing the link stops the old one working.
  await button(page, "Replace With a New Link").click();
  await expect(link).not.toHaveValue(feedUrl.toString());
  expect((await page.request.get(feedUrl.pathname)).status()).toBe(404);
});

test("deliveries: clients cannot reach the studio's calendar, arrivals or supplier payments", async ({ page }) => {
  await signIn(page, people.client.email);
  for (const path of ["/calendar", "/arriving", "/supplier-payments", "/projects/00000000-0000-4000-8000-000000000000/receiving", "/projects/00000000-0000-4000-8000-000000000000/calendar"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/(dashboard|portal)$/);
  }
  expect((await page.request.get("/api/receiving/photos/00000000-0000-4000-8000-000000000000")).status()).toBe(404);
});
