import { expect, test, type Page } from "@playwright/test";
import { accountingFromDisconnected, continuePastMargin, mailTo, people, projectTab, settled, signIn } from "./fixtures";

// The cash flow forecast, payment reminders and margin guardrails, end to end. Runs with XERO_MOCK=1, in the
// throwaway studio, so its settings never touch the main test studio.
const shown = { visible: true } as const;
const form = (page: Page, name: string) => page.getByRole("form", { name }).filter(shown);
const text = (page: Page, value: string | RegExp) => page.getByText(value).filter(shown);
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" }).filter(shown);
const region = (page: Page, name: string) => page.getByRole("region", { name, exact: true }).filter(shown);
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Brisbane" }).format(new Date());

test("cash flow, reminders and margin guardrails work together on one project", async ({ page }) => {
  test.setTimeout(600_000);
  const stamp = Date.now().toString(36);
  const projectName = `Cash Flow Check ${stamp}`;
  const clientName = `Riley Cashflow ${stamp}`;
  const clientEmail = `e2e-cashflow-${stamp}@studioanju.test`;

  await signIn(page, people.pm.email);

  // ----- Margin guardrails: Block Below cannot sit above Warn Below, and empty is the default.
  await accountingFromDisconnected(page);
  const guardrails = form(page, "Margin guardrails");
  await guardrails.getByLabel("Warn Below (%)").fill("20");
  await guardrails.getByLabel("Block Below (%)").fill("30");
  await button(page, "Save Margin Guardrails").click();
  await expect(text(page, "Block Below cannot be higher than Warn Below")).toBeVisible();
  await guardrails.getByLabel("Warn Below (%)").fill("");
  await guardrails.getByLabel("Block Below (%)").fill("");
  await button(page, "Save Margin Guardrails").click();
  await expect(text(page, "Margin guardrails saved")).toBeVisible();

  // Connect the pretend Xero, with invoices approved as they are sent so they reach the client.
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

  // ----- The opening balance needs both a figure and a date.
  await page.goto("/finance/cash-flow");
  await expect(page.getByRole("heading", { level: 1 }).filter(shown)).toHaveText("Cash Flow Forecast");
  await settled(page);
  const opening = form(page, "Opening balance");
  await opening.getByLabel("Bank Balance (AUD)").fill("25000");
  await opening.getByLabel("Balance as At").fill("");
  await button(page, "Save Opening Balance").click();
  await expect(text(page, "Enter both the balance and its date, or leave both empty")).toBeVisible();
  await opening.getByLabel("Balance as At").fill(today());
  await button(page, "Save Opening Balance").click();
  await expect(text(page, "Opening balance saved")).toBeVisible();
  await expect(region(page, "Forecast summary")).toContainText("Balance Today");
  await expect(region(page, "Forecast summary")).toContainText("Lowest Point");

  // ----- A supplier at 10% off, one product at $1,100, a client with an email, and a project that selects it.
  await page.goto("/suppliers/new");
  await form(page, "Supplier details").getByLabel("Supplier Name").fill(`Cash Flow Supplier ${stamp}`);
  await form(page, "Supplier details").getByLabel("Trade Discount (%)").fill("10");
  await button(page, "Add Supplier").click();
  await page.waitForURL(/\/suppliers\/[0-9a-f-]{36}$/);
  await page.goto(`/catalogue/new?supplier=${page.url().split("/").pop()}`);
  await form(page, "Product details").getByLabel("Product Name").fill(`Cash Flow Lamp ${stamp}`);
  await form(page, "Product details").getByLabel("Retail Price (AUD)").fill("1100");
  await button(page, "Add Product").click();
  await page.waitForURL(/\/catalogue\/[0-9a-f-]{36}$/);

  await page.goto("/clients/new");
  await page.getByLabel("Client Name").filter(shown).fill(clientName);
  await page.getByLabel("Email Address").filter(shown).fill(clientEmail);
  await button(page, "Add Client").click();
  await page.waitForURL(/\/clients(\/[0-9a-f-]{36})?$/);

  await page.goto("/projects/new?start=scratch");
  const create = page.locator("form", { has: page.getByRole("button", { name: "Create Project" }) }).filter(shown);
  await create.getByLabel("Project Name").fill(projectName);
  await create.getByLabel("Client", { exact: true }).selectOption({ label: clientName });
  await create.getByRole("button", { name: "Create Project" }).click();
  await page.waitForURL(/\/projects\/[0-9a-f-]{36}$/);
  const projectUrl = page.url();
  await page.goto(`${projectUrl}/rooms`);
  await button(page, "Add a Room").click();
  await form(page, "Add room").getByLabel("Room Name").fill("Study");
  await form(page, "Add room").getByRole("button", { name: "Add Room" }).click();
  await expect(button(page, "Edit Study")).toBeVisible();
  await page.goto(`${projectUrl}/schedule`);
  await button(page, "Add an item to Study").click();
  await form(page, "Add item").getByLabel("What Is Needed").fill("Desk Lamp");
  await form(page, "Add item").getByRole("button", { name: "Add Item" }).click();
  await button(page, "0 Options").click();
  const search = page.getByRole("search", { name: "Search the catalogue" }).filter(shown);
  await search.getByLabel("Add a Product From the Catalogue").fill(`cash flow lamp ${stamp}`);
  await search.getByRole("button", { name: "Search" }).click();
  await button(page, `Add Cash Flow Lamp ${stamp} as an option`).click();
  await button(page, `Select Cash Flow Lamp ${stamp}`).click();

  // The selections earn 10% against a 25% target, so the project header says so.
  await page.reload();
  await expect(page.getByRole("list", { name: "Key facts" }).filter(shown)).toContainText("Below Target");

  // ----- Creating an invoice from the selections is stopped by the margin check until a reason is given.
  await projectTab(page, "Invoices and Bills").click();
  await page.waitForURL(/\/money$/);
  await settled(page);
  await form(page, "New invoice").getByLabel("Kind of Invoice").selectOption("final");
  await button(page, "Create Draft Invoice").click();
  const warning = page.getByRole("dialog", { name: "Margin Is Below Target" });
  await expect(warning).toBeVisible();
  await expect(warning).toContainText("Project Margin");
  await expect(warning).toContainText("10%");
  await expect(warning).toContainText("What Is Pulling It Down");
  await warning.getByRole("button", { name: "Continue Anyway" }).click();
  await expect(warning.getByText("Say why in a few words, so there is a record")).toBeVisible();
  await expect(region(page, "Client invoices")).toContainText("No invoices yet.");
  expect(await continuePastMargin(page, "Lamp supplied near cost as part of the wider package")).toBe(true);
  await expect(text(page, "Draft invoice created")).toBeVisible();
  await button(page, /^Send Final Invoice to Xero$/).click();
  await expect(text(page, "Invoice sent to Xero")).toBeVisible();

  // The Activity tab notes the override without its figures.
  await projectTab(page, "Activity").click();
  await expect(text(page, /continued past a margin warning/)).toBeVisible();

  // Finance lists the project under Margin Watch: on the overview, and on the Margin tab an old link still opens.
  await page.goto("/finance");
  await expect(region(page, "Margin Watch")).toContainText(projectName);
  await page.goto("/finance?tab=margin-watch");
  await expect(region(page, "Margin watch")).toContainText(projectName);
  await expect(region(page, "Margin watch")).toContainText("Below Target");

  // The Finance tab bar is shared: Cash Flow is a tab like the others, and is the current one on its page.
  const financeTabs = page.getByRole("navigation", { name: "Finance", exact: true });
  await financeTabs.getByRole("link", { name: "Cash Flow", exact: true }).click();
  await expect(page).toHaveURL(/\/finance\/cash-flow$/);
  await expect(financeTabs.getByRole("link", { name: "Cash Flow", exact: true })).toHaveAttribute("aria-current", "page");

  // ----- The forecast lists the invoice as money in, for this project alone, and in the CSV.
  await page.goto("/finance/cash-flow");
  await settled(page);
  await form(page, "Filter by project").getByLabel("Project").selectOption({ label: projectName });
  await button(page, "Show Project").click();
  await expect(page).toHaveURL(/project=[0-9a-f-]{36}/);
  const items = region(page, "Forecast items");
  await expect(items).toContainText(`Final Invoice`);
  await expect(items).toContainText(clientName);
  await expect(items).toContainText("$1,100");
  await expect(region(page, "Forecast summary")).toContainText("$1,100");
  await page.getByRole("link", { name: "6 Months" }).filter(shown).click();
  await expect(page).toHaveURL(/view=months/);
  await expect(region(page, "Forecast items")).toContainText(clientName);
  const projectId = projectUrl.split("/").pop()!;
  const csv = await page.request.get(`/api/finance/cash-flow?project=${projectId}`);
  expect(csv.ok()).toBe(true);
  expect(csv.headers()["content-type"]).toContain("text/csv");
  const body = await csv.text();
  expect(body).toContain("Money In,Client Invoice");
  expect(body).toContain(`${projectName},1100.00`);

  // ----- Reminders are off by default. The preview sends nothing, and a misspelt merge field is refused.
  await page.goto("/finance/reminders");
  await expect(page.getByRole("navigation", { name: "Finance", exact: true }).getByRole("link", { name: "Reminders", exact: true })).toHaveAttribute("aria-current", "page");
  await settled(page);
  const next = region(page, "What will be sent next");
  await expect(next).toContainText(clientName);
  await expect(next).toContainText("Would send next: Friendly Reminder");
  await button(page, "Show Me What Would Be Sent Today").click();
  await expect(page.getByRole("status", { name: "Preview of today's reminders" }).filter(shown)).toContainText("Nothing has been sent.");
  const before = mailTo(clientEmail).length;
  expect(before).toBe(0);

  const settings = form(page, "Reminder settings");
  await settings.getByLabel("Subject for the Friendly Reminder").fill("Hello {client.name}");
  await settings.getByLabel("Send Payment Reminders Automatically").check();
  await button(page, "Save Reminder Settings").click();
  await expect(text(page, "{client.name} is not a merge field. Check the spelling against the list.")).toBeVisible();
  await settings.getByLabel("Subject for the Friendly Reminder").fill("A Friendly Reminder About {invoice.number}");
  await settings.getByLabel("Bank Details for Transfers").fill("Sample Studio Pty Ltd\nBSB 000 000\nAccount 0000 0000");
  await button(page, "Save Reminder Settings").click();
  await expect(text(page, "Reminders saved and switched on")).toBeVisible();
  await expect(region(page, "What will be sent next")).toContainText("Next: Friendly Reminder");

  // ----- On the project's Money page: Send Now, the timeline, Skip Once, Pause and Resume.
  await page.goto(`${projectUrl}/money`);
  await settled(page);
  const reminders = region(page, "Reminders");
  await expect(reminders).toContainText("Next: Friendly Reminder");
  await reminders.getByRole("button", { name: /^Send a reminder for .* now$/ }).click();
  await reminders.getByRole("button", { name: "Confirm Send" }).click();
  await expect(text(page, "Reminder sent")).toBeVisible();
  await expect(reminders.getByRole("list", { name: /^Reminder timeline for/ })).toContainText("Reminder 1 Sent");
  await expect.poll(() => mailTo(clientEmail).length).toBe(1);
  const sent = mailTo(clientEmail)[0];
  expect(sent.subject).toContain("A Friendly Reminder About");
  expect(sent.text).toContain("Amount Owing: $1,100");
  expect(sent.text).toContain("BSB 000 000");
  expect(sent.text).not.toMatch(/[{}]/);
  // An optional email: the shared footer names the sender, says why once, and carries the client's own unsubscribe link.
  expect(sent.text).toContain("\n--\nSent by ");
  expect(sent.text.match(/You are receiving this because/g)).toHaveLength(1);
  expect(sent.text).toMatch(/You are receiving this because an invoice from .+ for your project is due\./);
  const unsubscribe = sent.text.match(/Unsubscribe from these emails: (\S+)/)?.[1];
  expect(unsubscribe).toBeTruthy();

  // Sending the same reminder again finds it already sent, so the next one offered is the due date step.
  await expect(reminders).toContainText("Next: Due Today");
  await reminders.getByRole("button", { name: /^Skip the next reminder for/ }).click();
  await expect(text(page, "Due Today skipped")).toBeVisible();
  await expect(reminders).toContainText("Due Today Skipped");

  await reminders.getByRole("button", { name: /^Pause reminders for/ }).click();
  const pause = page.getByRole("form", { name: /^Pause reminders for/ }).filter(shown);
  await pause.getByLabel("Why").selectOption("disputed");
  await pause.getByLabel("Note").fill("Client is querying the freight");
  await pause.getByRole("button", { name: "Pause Reminders" }).click();
  await expect(text(page, "Marked as disputed. Reminders have stopped.")).toBeVisible();
  await expect(reminders).toContainText("Disputed");
  await expect(reminders).toContainText("Stopped: Client is querying the freight");
  await reminders.getByRole("button", { name: /^Resume reminders for/ }).click();
  await expect(text(page, "Reminders resumed")).toBeVisible();
  await expect.poll(() => mailTo(clientEmail).length).toBe(1);

  // The client unsubscribes from the link in their reminder, without signing in. The next reminder is held back,
  // the timeline says why, and nothing more reaches them.
  const visitor = await page.context().browser()!.newContext();
  const open = await visitor.newPage();
  await open.goto(new URL(unsubscribe!).pathname);
  await open.getByRole("button", { name: "Unsubscribe", exact: true }).filter(shown).click();
  await expect(open.getByRole("heading", { name: "You Are Unsubscribed" }).filter(shown)).toBeVisible();
  await visitor.close();
  await reminders.getByRole("button", { name: /^Send a reminder for .* now$/ }).click();
  await reminders.getByRole("button", { name: "Confirm Send" }).click();
  await expect(text(page, /Not Sent, Unsubscribed\. The client's email choices are on their client page\./)).toBeVisible();
  await expect(reminders.getByRole("list", { name: /^Reminder timeline for/ })).toContainText("Not Sent, Unsubscribed");
  expect(mailTo(clientEmail)).toHaveLength(1);

  // The Activity tab records the reminder.
  await projectTab(page, "Activity").click();
  await expect(text(page, /sent payment reminder 1 for an invoice/)).toBeVisible();

  // ----- Put the studio back: reminders off, no opening balance.
  await page.goto("/finance/reminders");
  await settled(page);
  await form(page, "Reminder settings").getByLabel("Send Payment Reminders Automatically").uncheck();
  await button(page, "Save Reminder Settings").click();
  await expect(text(page, "Reminders saved. They are switched off.")).toBeVisible();
  await page.goto("/finance/cash-flow");
  await settled(page);
  await form(page, "Opening balance").getByLabel("Bank Balance (AUD)").fill("");
  await form(page, "Opening balance").getByLabel("Balance as At").fill("");
  await button(page, "Save Opening Balance").click();
  await expect(text(page, "Opening balance cleared")).toBeVisible();
});

test("cash flow and reminders are closed to clients, and the reminder job needs its secret", async ({ page }) => {
  await signIn(page, people.client.email);
  for (const path of ["/finance/cash-flow", "/finance/reminders"]) {
    await page.goto(path);
    await expect(page).not.toHaveURL(/\/finance/);
  }
  expect((await page.request.get("/api/finance/cash-flow")).status()).toBe(404);
  expect((await page.request.get("/api/cron/payment-reminders")).status()).toBe(401);
});
