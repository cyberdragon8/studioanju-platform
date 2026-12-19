import { createHmac } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { xeroWebhookKey } from "../playwright.config";
import { accountingFromDisconnected, allowOrderBeforePayment, people, settled, signIn } from "./fixtures";

const shown = { visible: true } as const;
const form = (page: Page, name: string) => page.getByRole("form", { name }).filter(shown);
const text = (page: Page, value: string | RegExp) => page.getByText(value).filter(shown);
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" }).filter(shown);
const region = (page: Page, name: string) => page.getByRole("region", { name, exact: true }).filter(shown);
const supplierEmail = "orders@e2e-finance-supplier.studioanju.test";

// A headline figure on the Finance page, and a GST figure, read as whole cents.
const headline = (page: Page, label: string) => region(page, "Finance summary").locator("dl > div", { has: page.getByText(label, { exact: true }) }).locator("dd");
const gstFigure = (page: Page, label: string) => region(page, "GST").locator("dl > div", { has: page.getByText(label, { exact: true }) }).locator("dd");
const cents = (value: string) => {
  const negative = value.includes("-");
  const [dollars, fraction = "0"] = value.replace(/[^0-9.]/g, "").split(".");
  return (negative ? -1 : 1) * (Number(dollars) * 100 + Number(fraction.padEnd(2, "0").slice(0, 2)));
};

async function readFigures(page: Page) {
  await page.goto("/finance?period=month");
  await expect(page.getByRole("heading", { level: 1 }).filter(shown)).toHaveText("Finance");
  return {
    revenue: cents(await headline(page, "Revenue").innerText()),
    cost: cents(await headline(page, "Cost of Sales").innerText()),
    received: cents(await headline(page, "Cash Received").innerText()),
    gstCollected: cents(await gstFigure(page, "GST Collected").innerText()),
    gstPaid: cents(await gstFigure(page, "GST Paid").innerText()),
  };
}

async function xeroSays(page: Page, xeroInvoiceId: string) {
  const body = JSON.stringify({ events: [{ resourceId: xeroInvoiceId, eventCategory: "INVOICE", eventType: "UPDATE", tenantId: "mock-tenant", tenantType: "ORGANISATION" }], entropy: "e2e-finance" });
  const signature = createHmac("sha256", xeroWebhookKey).update(body).digest("base64");
  return page.request.post("/api/webhooks/xero", { data: body, headers: { "content-type": "application/json", "x-xero-signature": signature } });
}

test("finance: an invoice and a bill show in profit and loss, GST and payments", async ({ page }) => {
  test.setTimeout(480_000);
  const projectName = `Finance Check ${Date.now().toString(36)}`;

  // A designer can open Finance. The menu lists it.
  await signIn(page, people.pmDesigner.email);
  await page.getByRole("link", { name: "Finance", exact: true }).filter(shown).click();
  await expect(page).toHaveURL(/\/finance/);
  await expect(region(page, "Finance summary")).toBeVisible();
  await page.context().clearCookies();

  await signIn(page, people.pm.email);

  // The settings page has the checklist and the finance defaults, which save.
  await accountingFromDisconnected(page);
  await expect(region(page, "Setup checklist")).toContainText("Ready to Connect");
  const finance = form(page, "Finance settings");
  await expect(finance.getByLabel("Registered for GST")).toBeChecked();
  await finance.getByLabel("Payment Terms (Days)").fill("500");
  await button(page, "Save Finance Settings").click();
  await expect(text(page, "Enter a number of days from 0 to 120")).toBeVisible();
  await finance.getByLabel("Payment Terms (Days)").fill("14");
  await finance.getByLabel("Deposit (%)").fill("50");
  await finance.getByLabel("BAS Lodged").selectOption("quarterly");
  await finance.getByLabel("Financial Year Starts").selectOption({ label: "July" });
  await button(page, "Save Finance Settings").click();
  await expect(text(page, "Finance settings saved")).toBeVisible();

  // Connect the pretend Xero and choose accounts.
  await page.getByRole("link", { name: "Connect Xero" }).filter(shown).click();
  await page.waitForURL(/settings\/accounting\?xero=connected/);
  await settled(page);
  const mapping = form(page, "Accounts and tax");
  await mapping.getByLabel("Account for Client Invoices").selectOption({ label: "200 Sales" });
  await mapping.getByLabel("Tax Rate for Client Invoices").selectOption({ label: "GST on Income" });
  await mapping.getByLabel("Account for Supplier Bills").selectOption({ label: "310 Cost of Goods Sold" });
  await mapping.getByLabel("Tax Rate for Supplier Bills").selectOption({ label: "GST on Expenses" });
  await mapping.getByLabel("Approve Client Invoices as They Are Sent").check();
  await button(page, "Save Accounting Settings").click();
  await expect(text(page, "Accounting settings saved")).toBeVisible();
  await page.goto("/settings/accounting");
  await expect(region(page, "Setup checklist")).toContainText("Connected to Demo Company (AU)");

  // The figures before, so other tests' invoices in the same studio do not matter.
  const before = await readFigures(page);

  // A supplier at 40% off with one product at $1,100, selected once on a project with a client.
  await page.goto("/suppliers/new");
  await form(page, "Supplier details").getByLabel("Supplier Name").fill("Finance Test Supplier");
  await form(page, "Supplier details").getByLabel("Trade Discount Off Retail (%)").fill("40");
  await button(page, "Add Supplier").click();
  await page.waitForURL(/\/suppliers\/[0-9a-f-]{36}$/);
  await page.goto(`/catalogue/new?supplier=${page.url().split("/").pop()}`);
  await form(page, "Product details").getByLabel("Product Name").fill("Finance Test Stool");
  await form(page, "Product details").getByLabel("Retail Price (AUD)").fill("1100");
  await button(page, "Add Product").click();
  await page.waitForURL(/\/catalogue\/[0-9a-f-]{36}$/);

  await page.goto("/projects/new?start=scratch");
  const create = page.locator("form", { has: page.getByRole("button", { name: "Create Project" }) }).filter(shown);
  await create.getByLabel("Project Name").fill(projectName);
  await create.getByLabel("Client", { exact: true }).selectOption({ label: "Add a New Client" });
  await create.getByLabel("New Client Name").fill("Finance Test Client");
  await create.getByRole("button", { name: "Create Project" }).click();
  await page.waitForURL(/\/projects\/[0-9a-f-]{36}$/);
  const projectUrl = page.url();
  // Rooms are added on the project's Rooms tab.
  await page.goto(`${projectUrl}/rooms`);
  await button(page, "Add a Room").click();
  await form(page, "Add room").getByLabel("Room Name").fill("Kitchen");
  await form(page, "Add room").getByRole("button", { name: "Add Room" }).click();
  await expect(button(page, "Edit Kitchen")).toBeVisible();
  await page.goto(`${projectUrl}/schedule`);
  await button(page, "Add an item to Kitchen").click();
  await form(page, "Add item").getByLabel("What Is Needed").fill("Bar Stool");
  await form(page, "Add item").getByLabel("Quantity").fill("1");
  await form(page, "Add item").getByRole("button", { name: "Add Item" }).click();
  await button(page, "0 Options").click();
  const search = page.getByRole("search", { name: "Search the catalogue" }).filter(shown);
  await search.getByLabel("Add a Product From the Catalogue").fill("finance test stool");
  await search.getByRole("button", { name: "Search" }).click();
  await button(page, "Add Finance Test Stool as an option").click();
  await button(page, "Select Finance Test Stool").click();
  await expect(text(page, "Finance Test Stool, Finance Test Supplier")).toBeVisible();

  // The money screen's Project P&L shows the plan: $1,100 to sell, $1,000 before GST.
  await page.goto(`${projectUrl}/money`);
  const pnl = region(page, "Project profit and loss");
  await expect(pnl).toContainText("$1,100");
  await expect(pnl).toContainText("$1,000 before GST");
  await expect(region(page, "Payment schedule")).toContainText("Nothing invoiced so far.");
  await expect(form(page, "New invoice").getByLabel("Percentage")).toHaveValue("50");

  // A final invoice for the whole $1,100, sent to Xero approved.
  await form(page, "New invoice").getByLabel("Kind of Invoice").selectOption("final");
  await button(page, "Create Draft Invoice").click();
  await expect(text(page, "Draft invoice created")).toBeVisible();
  await expect(region(page, "Payment schedule")).toContainText("Draft");
  await button(page, /^Send Final Invoice to Xero$/).click();
  await expect(text(page, "Invoice sent to Xero")).toBeVisible();
  await expect(region(page, "Payment schedule")).toContainText("Awaiting Payment");
  const payLink = region(page, "Client invoices").getByRole("link", { name: "Open the Client's Payment Page" });
  const xeroInvoiceId = (await payLink.getAttribute("href"))!.split("/").pop()!;

  // A purchase order, then the supplier's bill of $770: the order's $660 plus $110 freight.
  await page.goto(`${projectUrl}/orders`);
  await button(page, "Write a Stock Check Email").click();
  await page.waitForURL(/\/orders\/[0-9a-f-]{36}$/);
  const stockUrl = page.url();
  await form(page, "Email to supplier").getByLabel("Send To").fill(supplierEmail);
  await button(page, "Send to Supplier").click();
  await expect(text(page, "Sent to the supplier")).toBeVisible();
  const answer = form(page, "Supplier's answer for Finance Test Stool");
  await answer.getByLabel("Status").selectOption("available");
  await answer.getByRole("button", { name: "Save" }).click();
  await expect(text(page, "Updated")).toBeVisible();
  await button(page, "Prepare an Order for In Stock Items").click();
  await page.waitForURL((url) => /\/orders\/[0-9a-f-]{36}$/.test(url.pathname) && url.toString() !== stockUrl);
  await allowOrderBeforePayment(page);
  await button(page, "Send Order to Supplier").click();
  await expect(form(page, "Supplier's answer for Finance Test Stool").getByLabel("Status")).toHaveValue("ordered");

  await page.goto(`${projectUrl}/money`);
  const bill = form(page, "Record a supplier bill");
  await bill.getByLabel("Supplier's Invoice Number").fill("FTS-2001");
  await bill.getByLabel("Total Including GST (AUD)").fill("770");
  await button(page, "Create Draft Bill").click();
  await expect(text(page, "Draft bill created")).toBeVisible();
  await button(page, "Send Finance Test Supplier, FTS-2001 to Xero").click();
  await expect(text(page, "Bill sent to Xero")).toBeVisible();

  // Project P&L: $1,000 invoiced less $700 billed, before GST, is $300 at 30%. GST $100 collected, $70 paid.
  await page.reload();
  await expect(pnl).toContainText("$300");
  await expect(pnl).toContainText("30%");
  await expect(pnl.locator("dl > div", { has: page.getByText("GST Collected", { exact: true }) }).locator("dd")).toHaveText("$100");
  await expect(pnl.locator("dl > div", { has: page.getByText("GST Paid", { exact: true }) }).locator("dd")).toHaveText("$70");

  // The Finance page: revenue and cost before GST, and the GST, each moved by exactly this project's documents.
  const after = await readFigures(page);
  expect(after.revenue - before.revenue).toBe(100_000);
  expect(after.cost - before.cost).toBe(70_000);
  expect(after.gstCollected - before.gstCollected).toBe(10_000);
  expect(after.gstPaid - before.gstPaid).toBe(7000);
  await expect(region(page, "GST")).toContainText("Confirm with your accountant or Xero");

  // The project's row in the profit and loss table.
  const row = region(page, "Profit and loss by project").locator("tr", { has: page.getByRole("link", { name: projectName }) });
  await expect(row).toContainText("Finance Test Client");
  await expect(row).toContainText("$1,000");
  await expect(row).toContainText("$700");
  await expect(row).toContainText("$300");
  await expect(row).toContainText("30%");
  await expect(row).not.toContainText("Below");

  // Sorting by margin keeps the page and puts the sort in the address.
  await region(page, "Profit and loss by project").getByRole("link", { name: /^Margin/ }).click();
  await expect(page).toHaveURL(/sort=margin/);

  // The invoice is owed and not yet due. The bill is due in 30 days, so it is not in the next 14.
  await expect(region(page, "Money owed to you")).toContainText(projectName);

  // The GST CSV lists the invoice and the bill with their GST.
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Brisbane" }).format(new Date());
  const csv = await page.request.get(`/api/finance/gst?from=${today}&to=${today}`);
  expect(csv.ok()).toBe(true);
  expect(csv.headers()["content-type"]).toContain("text/csv");
  const body = await csv.text();
  expect(body).toContain("1A GST on Sales");
  expect(body).toMatch(new RegExp(`Client invoice,${today},[^,]+,Finance Test Client,${projectName},1100\\.00,100\\.00,1000\\.00`));
  expect(body).toContain(`Supplier bill,${today},FTS-2001,Finance Test Supplier,${projectName},770.00,70.00,700.00`);
  expect((await page.request.get("/api/finance/gst?from=2026-02-30&to=2026-03-01")).status()).toBe(400);

  // The client pays in Xero. The payment shows under Payments and in Cash Received.
  expect((await page.request.post("/api/xero/mock-pay", { data: { xeroInvoiceId } })).ok()).toBe(true);
  expect((await xeroSays(page, xeroInvoiceId)).status()).toBe(200);
  await expect.poll(async () => (await readFigures(page)).received - before.received, { timeout: 30_000 }).toBe(110_000);
  const paymentsList = region(page, "Payments");
  await expect(paymentsList).toContainText(projectName);
  await expect(paymentsList).toContainText("Received");
  await expect(paymentsList).toContainText("Xero");

  // Xero is disconnected again for the other tests.
  await page.goto("/settings/accounting");
  await button(page, "Disconnect Xero").click();
  await button(page, "Confirm Disconnect").click();
  await expect(text(page, "Xero disconnected")).toBeVisible();
});
