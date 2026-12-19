import { createHmac } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { xeroWebhookKey } from "../playwright.config";
import { accountingFromDisconnected, allowOrderBeforePayment, people, projectTab, settled, signIn } from "./fixtures";

const shown = { visible: true } as const;
const form = (page: Page, name: string) => page.getByRole("form", { name }).filter(shown);
const text = (page: Page, value: string | RegExp) => page.getByText(value).filter(shown);
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" }).filter(shown);
const region = (page: Page, name: string) => page.getByRole("region", { name }).filter(shown);
const figure = (page: Page, label: string) => region(page, "Money summary").locator("div", { has: page.getByText(label, { exact: true }) }).locator("dd");
const supplierEmail = "orders@e2e-xero-supplier.studioanju.test";

// Tells the app, as Xero would, that a document has changed.
async function xeroSays(page: Page, xeroInvoiceId: string) {
  const body = JSON.stringify({ events: [{ resourceId: xeroInvoiceId, eventCategory: "INVOICE", eventType: "UPDATE", tenantId: "mock-tenant", tenantType: "ORGANISATION" }], entropy: "e2e" });
  const signature = createHmac("sha256", xeroWebhookKey).update(body).digest("base64");
  return page.request.post("/api/webhooks/xero", { data: body, headers: { "content-type": "application/json", "x-xero-signature": signature } });
}

test("xero: connect, invoice a client, record and pay a supplier bill, and see payments come back", async ({ page }) => {
  test.setTimeout(480_000);

  // A designer cannot reach accounting settings.
  await signIn(page, people.pmDesigner.email);
  await expect(page.getByRole("link", { name: "Accounting" }).filter(shown)).toHaveCount(0);
  await page.goto("/settings/accounting");
  await expect(page).not.toHaveURL(/settings\/accounting/);
  await page.context().clearCookies();

  await signIn(page, people.pm.email);
  await page.getByRole("link", { name: "Accounting" }).filter(shown).click();
  await page.waitForURL(/settings\/accounting/);
  await accountingFromDisconnected(page);
  await expect(text(page, /Not connected\./)).toBeVisible();

  // Connecting goes to Xero and comes back. The accounts must then be chosen.
  await page.getByRole("link", { name: "Connect Xero" }).filter(shown).click();
  await page.waitForURL(/settings\/accounting\?xero=connected/);
  await settled(page);
  await expect(text(page, "Xero is connected. Choose your accounts below to finish.")).toBeVisible();
  await expect(region(page, "Xero connection")).toContainText("Demo Company (AU)");
  await expect(text(page, "Connected, Accounts Not Chosen")).toBeVisible();
  const mapping = form(page, "Accounts and tax");
  await button(page, "Save Accounting Settings").click();
  await expect(text(page, "Choose the account client invoices are recorded against")).toBeVisible();
  await expect(text(page, "Choose the tax rate for supplier bills")).toBeVisible();
  await mapping.getByLabel("Account for Client Invoices").selectOption({ label: "200 Sales" });
  await mapping.getByLabel("Tax Rate for Client Invoices").selectOption({ label: "GST on Income" });
  await mapping.getByLabel("Account for Supplier Bills").selectOption({ label: "310 Cost of Goods Sold" });
  await mapping.getByLabel("Tax Rate for Supplier Bills").selectOption({ label: "GST on Expenses" });
  await mapping.getByLabel("Tracking Category for Projects").selectOption({ label: "Project" });
  await mapping.getByLabel("Approve Client Invoices as They Are Sent").check();
  await button(page, "Save Accounting Settings").click();
  await expect(text(page, "Accounting settings saved")).toBeVisible();
  await page.goto("/settings/accounting");
  await expect(text(page, "Connected, Accounts Not Chosen")).toHaveCount(0);
  await expect(region(page, "Xero activity")).toContainText("Connected to Demo Company (AU).");

  // A supplier at 40% off with one product at $3,300, selected twice on a project that has a client.
  await page.goto("/suppliers/new");
  await form(page, "Supplier details").getByLabel("Supplier Name").fill("Xero Test Supplier");
  await form(page, "Supplier details").getByLabel("Trade Discount Off Retail (%)").fill("40");
  await button(page, "Add Supplier").click();
  await page.waitForURL(/\/suppliers\/[0-9a-f-]{36}$/);
  await page.goto(`/catalogue/new?supplier=${page.url().split("/").pop()}`);
  await form(page, "Product details").getByLabel("Product Name").fill("Xero Test Chair");
  await form(page, "Product details").getByLabel("Retail Price (AUD)").fill("3300");
  await button(page, "Add Product").click();
  await page.waitForURL(/\/catalogue\/[0-9a-f-]{36}$/);

  await page.goto("/projects/new?start=scratch");
  const create = page.locator("form", { has: page.getByRole("button", { name: "Create Project" }) }).filter(shown);
  await create.getByLabel("Project Name").fill("Xero Check");
  await create.getByLabel("Client", { exact: true }).selectOption({ label: "Add a New Client" });
  await create.getByLabel("New Client Name").fill("Xero Test Client");
  await create.getByRole("button", { name: "Create Project" }).click();
  await page.waitForURL(/\/projects\/[0-9a-f-]{36}$/);
  const projectUrl = page.url();
  // Rooms are added on the project's Rooms tab.
  await page.goto(`${projectUrl}/rooms`);
  await button(page, "Add a Room").click();
  await form(page, "Add room").getByLabel("Room Name").fill("Study");
  await form(page, "Add room").getByRole("button", { name: "Add Room" }).click();
  await expect(button(page, "Edit Study")).toBeVisible();
  await page.goto(`${projectUrl}/schedule`);
  await button(page, "Add an item to Study").click();
  await form(page, "Add item").getByLabel("What Is Needed").fill("Desk Chair");
  await form(page, "Add item").getByLabel("Quantity").fill("2");
  await form(page, "Add item").getByRole("button", { name: "Add Item" }).click();
  await button(page, "0 Options").click();
  const search = page.getByRole("search", { name: "Search the catalogue" }).filter(shown);
  await search.getByLabel("Add a Product From the Catalogue").fill("xero test chair");
  await search.getByRole("button", { name: "Search" }).click();
  await button(page, "Add Xero Test Chair as an option").click();
  await button(page, "Select Xero Test Chair").click();
  await expect(text(page, "Xero Test Chair, Xero Test Supplier")).toBeVisible();

  // The money screen starts empty: $6,600 to invoice, planned margin $6,600 less $3,960.
  await page.goto(projectUrl);
  await projectTab(page, "Money").click();
  await expect(page.getByRole("heading", { level: 1 }).filter(shown)).toHaveText("Invoices and Bills");
  await expect(figure(page, "Still to Invoice")).toHaveText("$6,600");
  await expect(figure(page, "Planned Margin")).toHaveText("$2,640");
  await expect(text(page, "No invoices yet.")).toBeVisible();

  // The form checks its input, then a 50% deposit is drafted, checked and sent.
  const invoice = form(page, "New invoice");
  await expect(async () => {
    await invoice.getByLabel("Percentage").fill("150");
    await expect(invoice.getByLabel("Percentage")).toHaveValue("150", { timeout: 1000 });
  }).toPass();
  await button(page, "Create Draft Invoice").click();
  await expect(text(page, "Enter a percentage between 1 and 100")).toBeVisible();
  await invoice.getByLabel("Percentage").fill("50");
  await button(page, "Create Draft Invoice").click();
  await expect(text(page, "Draft invoice created")).toBeVisible();
  const invoices = region(page, "Client invoices");
  await expect(invoices.getByRole("listitem").filter({ hasText: "Deposit" }).first()).toContainText("Draft");
  await expect(invoices).toContainText("$3,300");
  // A draft does not count towards the figures.
  await expect(figure(page, "Invoiced to Client")).toHaveText("$0");
  await invoices.getByText("1 line").click();
  await expect(invoices).toContainText("Deposit for Xero Check (50% of the furniture and finishes selected)");
  await button(page, /^Send Deposit to Xero$/).click();
  await expect(text(page, "Invoice sent to Xero")).toBeVisible();
  await expect(invoices).toContainText(/Deposit INV-\d{4}/);
  await expect(invoices).toContainText("Awaiting Payment");
  await expect(figure(page, "Invoiced to Client")).toHaveText("$3,300");
  await expect(figure(page, "Still to Invoice")).toHaveText("$3,300");
  const payLink = invoices.getByRole("link", { name: "Open the Client's Payment Page" });
  await expect(payLink).toHaveAttribute("href", /^https:\/\/in\.xero\.com\/mock\/inv-\d+$/);
  const xeroInvoiceId = (await payLink.getAttribute("href"))!.split("/").pop()!;

  // More than is left to invoice is refused.
  await invoice.getByLabel("Kind of Invoice").selectOption("progress");
  await invoice.getByLabel("Work Out the Amount As").selectOption("amount");
  await invoice.getByLabel("Amount Including GST (AUD)").fill("5000");
  await button(page, "Create Draft Invoice").click();
  await expect(text(page, "That is more than is left to invoice on this project.")).toBeVisible();

  // The client pays in Xero. An unsigned notice is refused. A signed one updates the invoice.
  expect((await page.request.post("/api/webhooks/xero", { data: "{}", headers: { "content-type": "application/json", "x-xero-signature": "bm90LXJlYWw=" } })).status()).toBe(401);
  expect((await page.request.post("/api/xero/mock-pay", { data: { xeroInvoiceId } })).ok()).toBe(true);
  expect((await xeroSays(page, xeroInvoiceId)).status()).toBe(200);
  await expect
    .poll(
      async () => {
        await page.reload();
        return figure(page, "Received From Client").innerText();
      },
      { timeout: 30_000 },
    )
    .toBe("$3,300");
  await expect(region(page, "Client invoices")).toContainText("Paid");
  await expect(region(page, "Client invoices")).toContainText("$3,300 paid");

  // A final invoice lists the items and takes off the deposit.
  await form(page, "New invoice").getByLabel("Kind of Invoice").selectOption("final");
  await button(page, "Create Draft Invoice").click();
  await expect(text(page, "Draft invoice created")).toBeVisible();
  await region(page, "Client invoices").getByText("2 lines").click();
  await expect(region(page, "Client invoices")).toContainText("Less amounts already invoiced");
  await button(page, /^Send Final Invoice to Xero$/).click();
  await expect(text(page, "Invoice sent to Xero")).toBeVisible();
  await expect(figure(page, "Still to Invoice")).toHaveText("$0");

  // A purchase order has to be sent before a bill can be recorded against it.
  await expect(text(page, /No sent purchase order is waiting for a bill/)).toBeVisible();
  await page.goto(`${projectUrl}/orders`);
  await button(page, "Write a Stock Check Email").click();
  await page.waitForURL(/\/orders\/[0-9a-f-]{36}$/);
  const stockUrl = page.url();
  await form(page, "Email to supplier").getByLabel("Send To").fill(supplierEmail);
  await button(page, "Send to Supplier").click();
  await expect(text(page, "Sent to the supplier")).toBeVisible();
  const answer = form(page, "Supplier's answer for Xero Test Chair");
  await answer.getByLabel("Status").selectOption("available");
  await answer.getByRole("button", { name: "Save" }).click();
  await expect(text(page, "Updated")).toBeVisible();
  await button(page, "Prepare an Order for In Stock Items").click();
  await page.waitForURL((url) => /\/orders\/[0-9a-f-]{36}$/.test(url.pathname) && url.toString() !== stockUrl);
  await allowOrderBeforePayment(page);
  await button(page, "Send Order to Supplier").click();
  // The earlier notice may still be showing, so wait for the order itself to change.
  await expect(form(page, "Supplier's answer for Xero Test Chair").getByLabel("Status")).toHaveValue("ordered");

  // The supplier's invoice is $4,075: the order's $3,960 plus $115 freight.
  await page.goto(`${projectUrl}/money`);
  const bill = form(page, "Record a supplier bill");
  await button(page, "Create Draft Bill").click();
  await expect(text(page, "Enter the number on the supplier\u2019s invoice")).toBeVisible();
  await bill.getByLabel("Supplier's Invoice Number").fill("XTS-10443");
  await bill.getByLabel("Total Including GST (AUD)").fill("4075");
  await button(page, "Create Draft Bill").click();
  await expect(text(page, "Draft bill created")).toBeVisible();
  const bills = region(page, "Supplier bills");
  await expect(bills).toContainText("Xero Test Supplier, XTS-10443");
  await bills.getByText("2 lines").click();
  await expect(bills).toContainText("Freight and other charges");
  await expect(bills).toContainText("$115");
  await button(page, "Send Xero Test Supplier, XTS-10443 to Xero").click();
  await expect(text(page, "Bill sent to Xero")).toBeVisible();
  await expect(bills).toContainText("Awaiting Approval");
  await expect(figure(page, "Billed by Suppliers")).toHaveText("$4,075");
  // Invoiced $6,600 less billed $4,075.
  await expect(figure(page, "Margin So Far")).toHaveText("$2,525");

  // Approve it, then pay it. Paying needs the bank account to be chosen first.
  await button(page, "Approve Xero Test Supplier, XTS-10443 for payment").click();
  await expect(text(page, "Bill approved")).toBeVisible();
  await expect(bills).toContainText("Approved to Pay");
  await expect(text(page, "Choose the bank account for paying suppliers in Accounting settings first.")).toBeVisible();
  await page.goto("/settings/accounting");
  await form(page, "Accounts and tax").getByLabel("Bank Account for Paying Suppliers").selectOption({ label: "Business Bank Account" });
  await button(page, "Save Accounting Settings").click();
  await expect(text(page, "Accounting settings saved")).toBeVisible();
  await page.goto(`${projectUrl}/money`);
  await button(page, "Pay Selected Bills").click();
  await expect(text(page, "Tick at least one bill to pay.")).toBeVisible();
  await form(page, "Pay approved bills").getByLabel("Xero Test Supplier, XTS-10443").check();
  await button(page, "Pay Selected Bills").click();
  await expect(text(page, "1 bill added to a batch payment")).toBeVisible();
  await expect(figure(page, "Paid to Suppliers")).toHaveText("$4,075");
  await expect(figure(page, "Owed to Suppliers")).toHaveText("$0");
  await expect(region(page, "Supplier bills")).toContainText("Paid");

  // Everything that happened is listed, and the connection can be removed.
  await page.goto("/settings/accounting");
  const activity = region(page, "Xero activity");
  for (const line of ["Xero Test Client created in Xero.", "Xero Test Supplier created in Xero.", /Invoice INV-\d{4} for Xero Check sent to Xero as approved\./, "Bill XTS-10443 for Xero Check approved in Xero.", "1 bill added to a Xero batch payment."]) await expect(activity).toContainText(line);
  await button(page, "Disconnect Xero").click();
  await button(page, "Confirm Disconnect").click();
  await expect(text(page, "Xero disconnected")).toBeVisible();
  await expect(text(page, /Not connected\./)).toBeVisible();
  // Without a connection the money screen says so, and what was sent is still listed.
  await page.goto(`${projectUrl}/money`);
  await expect(text(page, /Xero is not connected yet\./)).toBeVisible();
  await expect(region(page, "Client invoices")).toContainText("Final Invoice");
});
