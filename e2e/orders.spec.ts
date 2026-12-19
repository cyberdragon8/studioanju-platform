import { createHmac } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { webhookSecret } from "../playwright.config";
import { allowOrderBeforePayment, mailTo, people, projectTab, signIn } from "./fixtures";

const shown = { visible: true } as const;
const form = (page: Page, name: string) => page.getByRole("form", { name }).filter(shown);
const text = (page: Page, value: string | RegExp) => page.getByText(value).filter(shown);
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" }).filter(shown);
const supplierEmail = "orders@e2e-supplier.studioanju.test";

function signed(body: string, id: string) {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = createHmac("sha256", Buffer.from(webhookSecret.slice(6), "base64")).update(`${id}.${timestamp}.${body}`).digest("base64");
  return { "svix-id": id, "svix-timestamp": timestamp, "svix-signature": `v1,${signature}`, "content-type": "application/json" };
}

test("ordering: stock check, supplier reply by webhook, purchase order and tracking", async ({ page, browser }) => {
  test.setTimeout(420_000);
  await signIn(page, people.pm.email);

  // A supplier at 40% off with one product, selected twice on a project.
  await page.goto("/suppliers/new");
  const supplier = form(page, "Supplier details");
  await supplier.getByLabel("Supplier Name").fill("Order Test Supplier");
  await supplier.getByLabel("Trade Discount Off Retail (%)").fill("40");
  await supplier.getByLabel("Contact Name").fill("Jordan Lee");
  await supplier.getByLabel("Your Trade Account Number").fill("T-1042");
  await button(page, "Add Supplier").click();
  await page.waitForURL(/\/suppliers\/[0-9a-f-]{36}$/);
  await page.goto(`/catalogue/new?supplier=${page.url().split("/").pop()}`);
  await form(page, "Product details").getByLabel("Product Name").fill("Order Test Chair");
  await form(page, "Product details").getByLabel("Product Code").fill("OTC-1");
  await form(page, "Product details").getByLabel("Retail Price (AUD)").fill("3300");
  await button(page, "Add Product").click();
  await page.waitForURL(/\/catalogue\/[0-9a-f-]{36}$/);

  await page.goto("/projects/new?start=scratch");
  const create = page.locator("form", { has: page.getByRole("button", { name: "Create Project" }) }).filter(shown);
  await create.getByLabel("Project Name").fill("Order Check");
  await create.getByRole("button", { name: "Create Project" }).click();
  await page.waitForURL(/\/projects\/[0-9a-f-]{36}$/);
  const projectUrl = page.url();

  // Nothing selected yet.
  await projectTab(page, "Ordering").click();
  await expect(text(page, "Nothing is selected yet.")).toBeVisible();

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
  await search.getByLabel("Add a Product From the Catalogue").fill("order test chair");
  await search.getByRole("button", { name: "Search" }).click();
  await button(page, "Add Order Test Chair as an option").click();
  await button(page, "Select Order Test Chair").click();
  await expect(text(page, "Order Test Chair, Order Test Supplier")).toBeVisible();

  // The ordering page groups selections by supplier and flags the missing order email.
  await page.goto(`${projectUrl}/orders`);
  await expect(text(page, "1 item, about $3,960 at trade")).toBeVisible();
  await expect(text(page, "No order email is saved for this supplier.")).toBeVisible();
  await form(page, "Stock check for Order Test Supplier").getByLabel("Anything Extra to Ask").fill("Can these be delivered by 20 March?");
  await button(page, "Write a Stock Check Email").click();
  await page.waitForURL(/\/orders\/[0-9a-f-]{36}$/);
  const requestUrl = page.url();
  await expect(text(page, "Nothing has been sent yet.")).toBeVisible();

  // The draft is checked before it can be sent, and nothing goes out until Send.
  const email = form(page, "Email to supplier");
  await expect(email.getByLabel("Message")).toHaveValue(/1\. Order Test Chair \(code OTC-1\), quantity 2/);
  await expect(email.getByLabel("Message")).toHaveValue(/Hi Jordan,/);
  await button(page, "Send to Supplier").click();
  await expect(text(page, "Enter an email address like name@example.com")).toBeVisible();
  await email.getByLabel("Send To").fill("not-an-email");
  await email.getByLabel("Subject").fill("");
  await button(page, "Send to Supplier").click();
  await expect(text(page, "Enter an email address like name@example.com")).toBeVisible();
  await expect(text(page, "Enter a subject")).toBeVisible();
  expect(mailTo(supplierEmail)).toEqual([]);
  await email.getByLabel("Send To").fill(supplierEmail);
  await email.getByLabel("Subject").fill("Stock Check: Order Check");
  await button(page, "Send to Supplier").click();
  await expect(text(page, "Sent to the supplier")).toBeVisible();
  await expect(text(page, /Sent, waiting for a reply/)).toBeVisible();

  const sent = mailTo(supplierEmail).at(-1)!;
  // Like all project mail, the subject carries the project code so a reply finds its way back.
  expect(sent.subject).toMatch(/^Stock Check: Order Check \[[A-Z]{1,5}-\d{4,}\]$/);
  expect(sent.text).toContain("Order Test Chair (code OTC-1), quantity 2");
  expect(sent.text).toContain("T-1042");
  // A stock check never shows what we pay, and no supplier email mentions retail or margin.
  for (const secret of ["$", "1,980", "3,300", "margin", "retail"]) expect(sent.text, secret).not.toContain(secret);
  expect(sent.attachments).toEqual([]);
  expect(sent.replyTo).toMatch(/^orders\+[a-z0-9]{24}@mail\.studioanju\.test$/);

  // A sent request can no longer be edited.
  await expect(form(page, "Email to supplier")).toHaveCount(0);

  // The supplier's reply arrives by webhook. Unsigned or tampered requests are refused.
  const event = { type: "email.received", data: { email_id: "e2e-reply-1", from: "Jordan Lee <jordan@e2e-supplier.studioanju.test>", to: [sent.replyTo], subject: "Re: Stock Check: Order Check", text: "Hi,\n\nBoth chairs are in stock, about 3 weeks.\n\nOn Mon, 4 Jan 2027 at 9:12 am, Parker <p@x.co> wrote:\n> Hi Jordan," } };
  const body = JSON.stringify(event);
  expect((await page.request.post("/api/webhooks/resend-inbound", { data: body, headers: { "content-type": "application/json" } })).status()).toBe(401);
  const tampered = signed(body, "msg-tampered");
  expect((await page.request.post("/api/webhooks/resend-inbound", { data: body.replace("in stock", "FREE"), headers: tampered })).status()).toBe(401);
  const ok = await page.request.post("/api/webhooks/resend-inbound", { data: body, headers: signed(body, "msg-1") });
  expect(ok.status()).toBe(200);
  expect(await ok.json()).toEqual({ stored: true });
  // The same reply delivered twice is stored once.
  expect(await (await page.request.post("/api/webhooks/resend-inbound", { data: body, headers: signed(body, "msg-2") })).json()).toEqual({ duplicate: true });
  // A reply to an address that matches no request is acknowledged and dropped.
  const stray = JSON.stringify({ ...event, data: { ...event.data, email_id: "e2e-stray", to: ["orders+aaaaaaaaaaaaaaaaaaaaaaaa@mail.studioanju.test"] } });
  expect(await (await page.request.post("/api/webhooks/resend-inbound", { data: stray, headers: signed(stray, "msg-3") })).json()).toEqual({ ignored: true });

  await page.reload();
  await expect(text(page, /Supplier has replied/)).toBeVisible();
  const messages = page.getByRole("list", { name: "Messages with the supplier" }).filter(shown);
  await expect(messages.getByRole("listitem")).toHaveCount(2);
  await expect(messages).toContainText("From Jordan Lee <jordan@e2e-supplier.studioanju.test>");
  await expect(messages).toContainText("Both chairs are in stock, about 3 weeks.");
  await expect(messages).not.toContainText("wrote:");
  // The reply is filed in Mail and the inbox, never copied to the designer's own inbox.
  expect(mailTo(people.pm.email).filter((m) => m.subject.startsWith("Supplier Reply")).length).toBe(0);

  // Record the answer, then prepare the order.
  await expect(button(page, "Prepare an Order for In Stock Items")).toHaveCount(0);
  const answer = form(page, "Supplier's answer for Order Test Chair");
  await answer.getByLabel("Status").selectOption("available");
  await answer.getByLabel("Note").fill("3 weeks");
  await answer.getByRole("button", { name: "Save" }).click();
  await expect(text(page, "Updated")).toBeVisible();
  await button(page, "Prepare an Order for In Stock Items").click();
  await page.waitForURL((url) => /\/orders\/[0-9a-f-]{36}$/.test(url.pathname) && url.toString() !== requestUrl);
  const year = new Date().getFullYear();
  await expect(page.getByRole("heading", { level: 1 }).filter(shown)).toHaveText(new RegExp(`^Order PO-${year}-\\d{4}$`));
  const poNumber = (await page.getByRole("heading", { level: 1 }).filter(shown).innerText()).replace("Order ", "");
  await expect(form(page, "Email to supplier").getByLabel("Message")).toHaveValue(/quantity 2, \$1,980 each/);
  await expect(form(page, "Email to supplier").getByLabel("Send To")).toHaveValue(supplierEmail);
  // The client has paid nothing yet, so the order needs a recorded reason before it can go.
  await allowOrderBeforePayment(page);
  await button(page, "Send Order to Supplier").click();
  await expect(text(page, "Sent to the supplier")).toBeVisible();

  const order = mailTo(supplierEmail).at(-1)!;
  expect(order.subject).toContain(`Purchase Order ${poNumber}`);
  expect(order.attachments).toEqual([`${poNumber}.pdf`]);
  await expect(form(page, "Supplier's answer for Order Test Chair").getByLabel("Status")).toHaveValue("ordered");

  // The purchase order downloads as a PDF, for this studio only.
  const pdfUrl = `/api/orders/${page.url().split("/").pop()}/pdf`;
  const pdf = await page.request.get(pdfUrl);
  expect(pdf.status()).toBe(200);
  expect(pdf.headers()["content-disposition"]).toContain(`${poNumber}.pdf`);
  expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");
  const outsider = await browser.newContext();
  const other = await outsider.newPage();
  expect((await other.request.get(pdfUrl)).status()).toBe(404);
  await signIn(other, people.designer.email);
  expect((await other.request.get(pdfUrl)).status()).toBe(404);
  await other.goto(new URL(requestUrl).pathname);
  await expect(other.getByText("That page is not here.").filter(shown)).toBeVisible();
  await outsider.close();

  // Track to delivery, and see it all on the ordering page.
  const tracking = form(page, "Supplier's answer for Order Test Chair");
  await tracking.getByLabel("Status").selectOption("delivered");
  await tracking.getByRole("button", { name: "Save" }).click();
  await expect(text(page, "Updated")).toBeVisible();
  await page.goto(`${projectUrl}/orders`);
  await expect(page.getByRole("link", { name: new RegExp(`Order ${poNumber}, Order Test Supplier`) }).filter(shown)).toBeVisible();
  await expect(text(page, "1 delivered, $3,960")).toBeVisible();
  await expect(text(page, "1 in stock")).toBeVisible();

  // Changing the selection later does not rewrite what was sent.
  await page.goto(requestUrl);
  await button(page, "Close This Request").click();
  await expect(text(page, /Closed/).first()).toBeVisible();
  await expect(text(page, "In Stock. 3 weeks")).toBeVisible();
});

test("ordering: clients cannot reach it", async ({ page }) => {
  await signIn(page, people.client.email);
  await page.goto("/projects/00000000-0000-4000-8000-000000000000/orders");
  await expect(page).toHaveURL(/\/dashboard$/);
  expect((await page.request.get("/api/orders/00000000-0000-4000-8000-000000000000/pdf")).status()).toBe(404);
});
