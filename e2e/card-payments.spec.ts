import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import Stripe from "stripe";
import { stripeWebhookSecret } from "../playwright.config";
import { accountingFromDisconnected, continuePastMargin, mailTo, people, settled, signIn } from "./fixtures";

// Runs with STRIPE_MOCK=1 and XERO_MOCK=1: the pretend checkout pays at once and goes through the same steps
// a real Stripe webhook does.
const shown = { visible: true } as const;
const form = (page: Page, name: string) => page.getByRole("form", { name }).filter(shown);
const text = (page: Page, value: string | RegExp) => page.getByText(value).filter(shown);
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" }).filter(shown);
const region = (page: Page, name: string) => page.getByRole("region", { name }).filter(shown);
const figure = (page: Page, label: string) => region(page, "Money summary").locator("div", { has: page.getByText(label, { exact: true }) }).locator("dd");
const payer = { name: "Parker Payer", email: "e2e-card-client@studioanju.test" };

async function clientSignIn(page: Page) {
  const codes = () => mailTo(payer.email).filter((m) => m.subject.includes("Sign In Code"));
  const had = codes().length;
  await page.goto("/sign-in");
  await page.getByLabel("Email Address").filter(shown).fill(payer.email);
  await button(page, "Email Me a Code").click();
  await expect.poll(() => codes().length, { timeout: 15_000 }).toBeGreaterThan(had);
  await page.getByLabel("Sign In Code").filter(shown).fill(codes().at(-1)!.text.match(/\b(\d{6})\b/)![1]);
  await page.waitForURL("**/dashboard");
}

// A webhook signed the way Stripe signs them.
function signedEvent(sessionId: string, invoiceId: string, studioId: string) {
  const payload = JSON.stringify({
    id: "evt_e2e_repeat",
    object: "event",
    type: "checkout.session.completed",
    data: { object: { id: sessionId, object: "checkout.session", mode: "payment", payment_status: "paid", amount_total: 330000, currency: "aud", payment_intent: "pi_e2e", metadata: { studioId, invoiceId } } },
  });
  const header = new Stripe("sk_test_e2e").webhooks.generateTestHeaderString({ payload, secret: stripeWebhookSecret });
  return { payload, header };
}

test("card payments: settings, a client pays an invoice by card, it is marked paid once and recorded in Xero", async ({ page, browser }) => {
  test.setTimeout(480_000);
  await signIn(page, people.pm.email);

  // Connect the pretend Xero and choose accounts, including the one card payments go to.
  await accountingFromDisconnected(page);
  const cards = region(page, "Card payments");
  await expect(cards).toContainText("Connected");
  await expect(cards).toContainText("Test mode.");
  await expect(cards).toContainText("Connect Xero to choose the account card payments are recorded against.");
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
  await form(page, "Card payments account").getByLabel("Card Payments Account").selectOption({ label: "615 Card Payments Clearing" });
  await button(page, "Save Card Payments Account").click();
  await expect(text(page, "Card account saved")).toBeVisible();

  // A project with one $3,300 item, a client, and a 50% deposit sent to Xero approved.
  await page.goto("/suppliers/new");
  await form(page, "Supplier details").getByLabel("Supplier Name").fill("Card Test Supplier");
  await button(page, "Add Supplier").click();
  await page.waitForURL(/\/suppliers\/[0-9a-f-]{36}$/);
  await page.goto(`/catalogue/new?supplier=${page.url().split("/").pop()}`);
  await form(page, "Product details").getByLabel("Product Name").fill("Card Test Lamp");
  await form(page, "Product details").getByLabel("Retail Price (AUD)").fill("3300");
  await button(page, "Add Product").click();
  await page.waitForURL(/\/catalogue\/[0-9a-f-]{36}$/);

  await page.goto("/projects/new?start=scratch");
  const create = page.locator("form", { has: page.getByRole("button", { name: "Create Project" }) }).filter(shown);
  await create.getByLabel("Project Name").fill("Card Check");
  await create.getByLabel("Client", { exact: true }).selectOption({ label: "Add a New Client" });
  await create.getByLabel("New Client Name").fill("Card Test Client");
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
  await form(page, "Add item").getByLabel("What Is Needed").fill("Lamp");
  await form(page, "Add item").getByLabel("Quantity").fill("2");
  await form(page, "Add item").getByRole("button", { name: "Add Item" }).click();
  await button(page, "0 Options").click();
  const search = page.getByRole("search", { name: "Search the catalogue" }).filter(shown);
  await search.getByLabel("Add a Product From the Catalogue").fill("card test lamp");
  await search.getByRole("button", { name: "Search" }).click();
  await button(page, "Add Card Test Lamp as an option").click();
  await button(page, "Select Card Test Lamp").click();

  await page.goto(`${projectUrl}/presentations`);
  const invite = form(page, "Invite a client");
  await invite.getByLabel("Client Name").fill(payer.name);
  await invite.getByLabel("Email Address").fill(payer.email);
  await button(page, "Invite Client").click();
  await expect(text(page, /Client invited/)).toBeVisible();

  await page.goto(`${projectUrl}/money`);
  await settled(page);
  // The field starts at the studio's deposit percentage; typing before the page is ready can double it up.
  const percent = form(page, "New invoice").getByLabel("Percentage");
  await expect(async () => {
    await percent.fill("50");
    await expect(percent).toHaveValue("50", { timeout: 1000 });
  }).toPass();
  await button(page, "Create Draft Invoice").click();
  // The supplier has no trade discount, so the margin check asks for a reason first.
  await continuePastMargin(page);
  await expect(text(page, "Draft invoice created")).toBeVisible();
  await button(page, /^Send Deposit to Xero$/).click();
  await expect(text(page, "Invoice sent to Xero")).toBeVisible();
  await expect(region(page, "Card payments")).toContainText("No card payments yet.");

  // The client pays by card from their portal.
  const clientContext = await browser.newContext();
  const client = await clientContext.newPage();
  await clientSignIn(client);
  await client.goto("/portal");
  const invoices = region(client, "Your invoices");
  await invoices.getByRole("button", { name: /^Pay by Card/ }).click();
  await client.waitForURL(/\/portal\/paid\?invoice=[0-9a-f-]{36}&session=cs_mock_[0-9a-f]{24}$/);
  await expect(client.getByRole("heading", { name: "Thank You" }).filter(shown)).toBeVisible();
  await expect(text(client, /Your payment of \$3,300 .* has been received\./)).toBeVisible();
  const paidUrl = new URL(client.url());
  const sessionId = paidUrl.searchParams.get("session")!;
  const invoiceId = paidUrl.searchParams.get("invoice")!;
  await client.goto("/portal");
  await expect(region(client, "Your invoices")).toContainText("Paid, thank you");
  await expect(region(client, "Your invoices").getByRole("button", { name: /^Pay by Card/ })).toHaveCount(0);
  // Clients never see the studio's money screen.
  await client.goto(`${projectUrl}/money`);
  await expect(client).not.toHaveURL(/\/money$/);
  await clientContext.close();

  // An unsigned notice is refused. The same paid notice arriving again changes nothing.
  expect((await page.request.post("/api/webhooks/stripe", { data: "{}", headers: { "content-type": "application/json", "stripe-signature": "t=1,v1=nope" } })).status()).toBe(400);
  await page.goto(`${projectUrl}/money`);
  await settled(page);
  await expect(figure(page, "Received From Client")).toHaveText("$3,300");
  const payments = region(page, "Card payments");
  await expect(payments).toContainText("$3,300");
  await expect(payments).toContainText("Paid");
  await expect(payments).toContainText("Recorded in Xero");
  await expect(region(page, "Client invoices")).toContainText("Paid");

  // The project manager's studio is made by the test setup.
  const { mainStudioId } = JSON.parse(readFileSync("/tmp/studioanju-e2e-state.json", "utf8")) as { mainStudioId: string };
  const repeat = signedEvent(sessionId, invoiceId, mainStudioId);
  const response = await page.request.post("/api/webhooks/stripe", { data: repeat.payload, headers: { "content-type": "application/json", "stripe-signature": repeat.header } });
  expect(response.status()).toBe(200);
  expect((await response.json()).outcome).toBe("duplicate");
  await page.reload();
  await expect(figure(page, "Received From Client")).toHaveText("$3,300");
  await expect(region(page, "Card payments").getByRole("listitem")).toHaveCount(1);
  await expect.poll(() => mailTo(people.pm.email).some((m) => m.subject.startsWith("Card Payment Received: $3,300")), { timeout: 15_000 }).toBe(true);

  // The Xero activity lists it, then Xero is disconnected again for the other tests.
  await page.goto("/settings/accounting");
  await expect(region(page, "Xero activity")).toContainText(/Card payment of \$3,300 for invoice INV-\d{4} recorded in Xero\./);
  await button(page, "Disconnect Xero").click();
  await button(page, "Confirm Disconnect").click();
  await expect(text(page, "Xero disconnected")).toBeVisible();
});

