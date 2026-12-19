import { expect, test, type Page } from "@playwright/test";
import { continuePastMargin, mailTo, people, projectTab, settled, signIn } from "./fixtures";

const shown = { visible: true } as const;
const form = (page: Page, name: string) => page.getByRole("form", { name }).filter(shown);
const text = (page: Page, value: string | RegExp) => page.getByText(value).filter(shown);
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" }).filter(shown);
// A confirmation, read from the notifications area so it is not mistaken for the same words elsewhere on the page.
const toast = (page: Page, value: string) => page.getByRole("region", { name: /^Notifications/ }).getByText(value);
const region = (page: Page, name: string) => page.getByRole("region", { name, exact: true }).filter(shown);
const signer = { name: "Vera Varies", email: "e2e-variation-signer@studioanju.test" };

// A project in the throwaway studio, with a client so it can be invoiced.
async function newProject(page: Page, name: string) {
  await page.goto("/projects/new?start=scratch");
  const create = page.locator("form", { has: page.getByRole("button", { name: "Create Project" }) }).filter(shown);
  await create.getByLabel("Project Name").fill(name);
  await create.getByLabel("Client", { exact: true }).selectOption({ label: "Add a New Client" });
  await create.getByLabel("New Client Name").fill(`${name} Client`);
  await create.getByRole("button", { name: "Create Project" }).click();
  await page.waitForURL(/\/projects\/[0-9a-f-]{36}$/);
  return page.url();
}

test("time: fee settings, logging, the timer, revision rounds and invoicing extra hours", async ({ page }) => {
  test.setTimeout(300_000);
  const projectName = `Time Check ${Date.now().toString(36)}`;
  await signIn(page, people.pm.email);
  const projectUrl = await newProject(page, projectName);

  // The Time tab is in the project's tab bar.
  await projectTab(page, "Time").click();
  await page.waitForURL(/\/time$/);
  await settled(page);
  await expect(page.getByRole("heading", { level: 1, name: "Time" }).filter(shown)).toBeVisible();
  await expect(region(page, "Fee burn")).toContainText("Enter the design fee below");

  // What the fee covers. A rate of zero is refused, with the same words the server uses.
  const fee = form(page, "Fee settings");
  await expect(fee.getByLabel("Hourly Rate for Extra Work (AUD)")).toHaveValue("200");
  await expect(fee.getByLabel("Revision Rounds Included")).toHaveValue("2");
  await fee.getByLabel("Hourly Rate for Extra Work (AUD)").fill("0");
  await button(page, "Save Fee Settings").click();
  await expect(text(page, "Enter an hourly rate in dollars, such as 200")).toBeVisible();
  await fee.getByLabel("Design Fee Before GST (AUD)").fill("12000");
  await fee.getByLabel("Hours Allowed for the Fee").fill("60");
  await fee.getByLabel("Hourly Rate for Extra Work (AUD)").fill("200");
  await button(page, "Save Fee Settings").click();
  await expect(text(page, "Fee settings saved")).toBeVisible();

  // Log 1.5 hours of design inside the fee, then 2 hours of revision outside it.
  const log = form(page, "Log time");
  await log.getByLabel("Time Spent").fill("lots");
  await button(page, "Log Time").click();
  await expect(text(page, "Enter the time as hours like 1.5, or as 1:30 or 90m")).toBeVisible();
  await log.getByLabel("Time Spent").fill("1.5");
  await log.getByLabel("Note").fill("Concept layouts");
  await button(page, "Log Time").click();
  await expect(toast(page, "Time logged")).toBeVisible();
  await log.getByLabel("Time Spent").fill("2");
  await log.getByLabel("Kind of Work").selectOption({ label: "Revision" });
  await log.getByLabel("Note").fill("Third round of changes");
  await log.getByLabel("Billable Outside Scope").check();
  await button(page, "Log Time").click();
  const entries = page.getByRole("list", { name: "Time entries" }).filter(shown);
  await expect(entries).toContainText("Third round of changes");
  await expect(entries).toContainText("Outside Scope");

  // Fee burn: 1.5 of 60 hours, $12,000 over 1.5 hours is $8,000 an hour, and $400 waiting to be invoiced.
  const burn = region(page, "Fee burn");
  await expect(burn).toContainText("1 h 30 min");
  await expect(burn).toContainText("58 h 30 min left of 60 hours");
  await expect(burn).toContainText("$8,000");
  await expect(burn).toContainText("$400");
  await expect(burn).toContainText("2 h at $200 an hour plus GST, $440 with GST");
  await expect(page.getByRole("progressbar", { name: "Hours used against the hours allowed" }).filter(shown)).toBeVisible();
  await expect(page.getByRole("list", { name: "Time by kind of work" }).filter(shown)).toContainText("Revision");

  // Change an entry: the edit form opens in place.
  await button(page, /^Edit Design on /).click();
  const edit = form(page, "Edit time");
  await edit.getByLabel("Time Spent").fill("2:00");
  await button(page, "Save Time").click();
  await expect(text(page, "Time saved")).toBeVisible();
  await expect(burn).toContainText("58 h left of 60 hours");

  // The timer carries on across pages: start it here, see it on My Time, and stop it there.
  const timer = form(page, "Start a timer");
  await timer.getByLabel("Kind of Work").selectOption({ label: "Sourcing" });
  await timer.getByLabel("Note").fill("Looking for a rug");
  await button(page, "Start Timer").click();
  await expect(text(page, "Timer started")).toBeVisible();
  await expect(region(page, "Timer")).toContainText("Timer Running");
  await page.getByRole("link", { name: "My Time", exact: true }).filter(shown).first().click();
  await page.waitForURL(/\/time$/);
  await settled(page);
  await expect(page.getByRole("heading", { level: 1, name: "My Time" }).filter(shown)).toBeVisible();
  await expect(region(page, "Timer")).toContainText(`${projectName}, Sourcing`);
  await expect(page.getByRole("timer").filter(shown)).toBeVisible();
  await button(page, "Stop Timer").click();
  await expect(text(page, /min logged$/)).toBeVisible();
  await expect(region(page, "Entries this week")).toContainText("Looking for a rug");
  await expect(region(page, "Week summary")).toContainText("Time Logged");

  // Quick add across projects from My Time.
  const quick = form(page, "Log time");
  await quick.getByLabel("Project").selectOption({ label: projectName });
  await quick.getByLabel("Time Spent").fill("30m");
  await quick.getByLabel("Kind of Work").selectOption({ label: "Admin" });
  await button(page, "Log Time").click();
  await expect(toast(page, "Time logged")).toBeVisible();

  // Revision rounds: two recorded by hand use up the two the fee includes, and the page warns about the next.
  await page.goto(`${projectUrl}/time`);
  await settled(page);
  const rounds = region(page, "Revision rounds");
  await expect(rounds).toContainText("No Rounds Used, 2 Included");
  for (const note of ["Living room layout reworked", "Kitchen colours changed"]) {
    await form(page, "Record a revision round").getByLabel("What Was Revised").fill(note);
    await button(page, "Record a Revision Round").click();
    await expect(page.getByRole("list", { name: "Revision rounds" }).filter(shown)).toContainText(note);
  }
  await expect(rounds).toContainText("Round 2 of 2");
  await expect(rounds).toContainText("The next revision round is billable at $200 an hour plus GST");

  // Invoice the 2 hours outside scope: a draft for $440 on Money, and the time is marked as invoiced.
  await button(page, "Invoice Extra Hours").click();
  await expect(text(page, "Draft invoice created")).toBeVisible();
  await expect(entries).toContainText("Invoiced");
  await expect(region(page, "Extra hours")).toContainText("Nothing is waiting");
  await projectTab(page, "Money").click();
  await page.waitForURL(/\/money$/);
  const invoices = region(page, "Client invoices");
  await expect(invoices).toContainText("Extra Design Hours");
  await expect(invoices).toContainText("$440");

  // Deleting the draft puts the time back to not invoiced.
  await button(page, /^Delete Extra Design Hours/).click();
  await button(page, "Confirm Delete").click();
  await expect(text(page, "Draft deleted")).toBeVisible();
  await page.goto(`${projectUrl}/time`);
  await expect(region(page, "Extra hours")).toContainText("2 h is waiting");
});

test("time: a client cannot open time pages", async ({ page }) => {
  await signIn(page, people.client.email);
  await page.goto("/time");
  await expect(page).not.toHaveURL(/\/time$/);
  await expect(page.getByRole("link", { name: "My Time", exact: true }).filter(shown)).toHaveCount(0);
});

test("variations: raise a swap with extra hours, the client signs, the schedule changes and it goes on the next invoice", async ({ page, browser }) => {
  test.setTimeout(480_000);
  const stamp = Date.now().toString(36);
  const projectName = `Variation Check ${stamp}`;
  const stoolA = `Variation Stool A ${stamp}`;
  const stoolB = `Variation Stool B ${stamp}`;
  await signIn(page, people.pm.email);

  // A supplier with two stools at $1,100 and $1,650.
  await page.goto("/suppliers/new");
  await form(page, "Supplier details").getByLabel("Supplier Name").fill(`Variation Supplier ${stamp}`);
  await button(page, "Add Supplier").click();
  await page.waitForURL(/\/suppliers\/[0-9a-f-]{36}$/);
  const supplierId = page.url().split("/").pop();
  for (const [name, price] of [[stoolA, "1100"], [stoolB, "1650"]]) {
    await page.goto(`/catalogue/new?supplier=${supplierId}`);
    await form(page, "Product details").getByLabel("Product Name").fill(name);
    await form(page, "Product details").getByLabel("Retail Price (AUD)").fill(price);
    await button(page, "Add Product").click();
    await page.waitForURL(/\/catalogue\/[0-9a-f-]{36}$/);
  }

  const projectUrl = await newProject(page, projectName);
  await page.goto(`${projectUrl}/rooms`);
  await button(page, "Add a Room").click();
  await form(page, "Add room").getByLabel("Room Name").fill("Kitchen");
  await form(page, "Add room").getByRole("button", { name: "Add Room" }).click();
  await expect(button(page, "Edit Kitchen")).toBeVisible();

  // Stool A is selected. Stool B is an option that is not selected.
  await page.goto(`${projectUrl}/schedule`);
  await button(page, "Add an item to Kitchen").click();
  await form(page, "Add item").getByLabel("What Is Needed").fill("Bar Stool");
  await form(page, "Add item").getByRole("button", { name: "Add Item" }).click();
  await button(page, "0 Options").click();
  const search = page.getByRole("search", { name: "Search the catalogue" }).filter(shown);
  for (const name of [stoolA, stoolB]) {
    await search.getByLabel("Add a Product From the Catalogue").fill(name);
    await search.getByRole("button", { name: "Search" }).click();
    await button(page, `Add ${name} as an option`).click();
    await expect(text(page, "Option added")).toBeVisible();
  }
  await button(page, `Select ${stoolA}`).click();
  await expect(text(page, new RegExp(`^${stoolA}, Variation Supplier`))).toBeVisible();

  // Someone to send it to.
  await page.goto(`${projectUrl}/presentations`);
  const invite = form(page, "Invite a client");
  await invite.getByLabel("Client Name").fill(signer.name);
  await invite.getByLabel("Email Address").fill(signer.email);
  await button(page, "Invite Client").click();
  await expect(text(page, /Client invited/)).toBeVisible();

  // Raise the variation from the Variations tab.
  await projectTab(page, "Variations").click();
  await page.waitForURL(/\/variations$/);
  await expect(text(page, "No Variations Yet")).toBeVisible();
  await page.getByRole("link", { name: "Raise a Variation" }).filter(shown).first().click();
  await page.waitForURL(/\/variations\/new$/);
  await settled(page);
  const raise = form(page, "Raise a variation");

  // Nothing can be saved without a title, a reason and a line.
  await button(page, "Save as Draft").click();
  await expect(text(page, "Give the variation a short title")).toBeVisible();
  await expect(text(page, "Add at least one line")).toBeVisible();
  await raise.getByLabel("Title").fill("Swap the Bar Stool");
  await raise.getByLabel("Reason for the Change").fill("The first stool is too low for the bench.");

  const fromSchedule = raise.getByLabel("Add From the Schedule");
  await fromSchedule.selectOption({ label: `Kitchen: Bar Stool, ${stoolA}, $1,100` });
  await button(page, "Add Line").click();
  await fromSchedule.selectOption({ label: `Kitchen: Bar Stool, ${stoolB} (in place of ${stoolA}), $1,650` });
  await button(page, "Add Line").click();
  await button(page, "Add Extra Design Hours").click();
  const lines = page.getByRole("list", { name: "Variation lines" }).filter(shown).getByRole("listitem");
  await expect(lines).toHaveCount(3);
  await lines.nth(2).getByLabel("Description").fill("Finding a taller stool");
  await lines.nth(2).getByLabel("Hours").fill("1.5");

  // $1,650 less $1,100 is $550 including GST, plus 1.5 hours at $200 plus GST is $330: $880 in all, $800 before GST.
  const totals = region(page, "Variation totals");
  await expect(totals).toContainText("$800");
  await expect(totals).toContainText("$80");
  await expect(totals).toContainText("$880");
  const effect = page.getByRole("definition").filter(shown);
  await expect(effect.first()).toContainText("Selected items go up by $550 to $1,650 including GST.");
  // The studio admin can see costs, so margin is shown.
  await expect(text(page, "Effect on Margin:")).toBeVisible();

  await button(page, "Save as Draft").click();
  // The supplier has no trade discount, so the margin check asks for a reason before the new price is committed.
  await continuePastMargin(page);
  await page.waitForURL(/\/variations\/[0-9a-f-]{36}$/);
  const variationUrl = page.url();
  await expect(page.getByRole("heading", { level: 1 }).filter(shown)).toHaveText("Variation 1: Swap the Bar Stool");

  // The schedule has not changed yet.
  await page.goto(`${projectUrl}/schedule`);
  await expect(text(page, new RegExp(`^${stoolA}, Variation Supplier`))).toBeVisible();

  // Send it for signature. It is locked while it waits.
  await page.goto(variationUrl);
  await settled(page);
  const send = form(page, "Send for signature");
  await send.getByLabel("Who Signs").selectOption({ label: `${signer.name}, ${signer.email}` });
  await send.getByLabel("Time to Sign").selectOption("14");
  await button(page, "Send for Signature").click();
  await expect(text(page, "Sent for signature")).toBeVisible();
  await expect(page.getByRole("form", { name: "Edit variation" })).toHaveCount(0);
  await expect(region(page, "Variation details")).toContainText("$880");
  const email = mailTo(signer.email).filter((m) => m.subject === "Please Sign: Variation 1: Swap the Bar Stool").at(-1);
  expect(email?.text).toMatch(/\/sign\/[A-Za-z0-9_-]{43}/);
  const link = email!.text.match(/https?:\/\/\S+\/sign\/[A-Za-z0-9_-]{43}/)![0];

  // The client opens the emailed link without signing in. They see prices, never trade cost or margin.
  const clientContext = await browser.newContext();
  const client = await clientContext.newPage();
  await client.goto(new URL(link).pathname);
  const document = client.getByRole("article", { name: "Document to sign" }).filter(shown);
  await expect(document).toContainText("Variation 1: Swap the Bar Stool");
  await expect(document).toContainText("The first stool is too low for the bench.");
  await expect(document).toContainText("$1,100 credit");
  await expect(document).toContainText("1.5 hours at $200 an hour plus GST");
  await expect(document).toContainText("Total Including GST");
  await expect(document).toContainText("$880");
  await expect(document).not.toContainText(/margin|trade cost/i);
  const sign = form(client, "Sign this document");
  await sign.getByLabel("Your Full Name").fill(signer.name);
  await sign.getByRole("checkbox").check();
  await button(client, "Sign").click();
  await expect(region(client, "Signature certificate")).toBeVisible();
  await clientContext.close();

  // Approved: the schedule now shows Stool B, selected and locked, and the project's Selected figure follows.
  await page.goto(variationUrl);
  await settled(page);
  await expect(text(page, "Approved").first()).toBeVisible();
  await expect(region(page, "Schedule")).toContainText("Schedule Updated");
  await expect(page.getByRole("list", { name: "Signature requests" }).filter(shown)).toContainText(`Signed as ${signer.name}`);
  await page.goto(`${projectUrl}/schedule`);
  await expect(text(page, new RegExp(`^${stoolB}, Variation Supplier.*locked$`))).toBeVisible();
  await expect(page.getByRole("list", { name: "Key facts" }).filter(shown)).toContainText("$1,650");

  // The list shows the running total of approved variations.
  await page.goto(`${projectUrl}/variations`);
  const summary = region(page, "Variations summary");
  await expect(summary).toContainText("$880");
  await expect(summary).toContainText("1 variation, $800 before GST");

  // Bill it on the next invoice: a 50% deposit of $1,650 is $825, plus the $330 of design hours.
  await page.goto(variationUrl);
  await settled(page);
  await button(page, "Add to Next Invoice").click();
  await expect(text(page, "Added to the next invoice")).toBeVisible();
  await expect(region(page, "Billing")).toContainText("On the Next Invoice");
  await projectTab(page, "Money").click();
  await page.waitForURL(/\/money$/);
  await settled(page);
  await button(page, "Create Draft Invoice").click();
  await continuePastMargin(page);
  await expect(text(page, "Draft invoice created")).toBeVisible();
  const invoices = region(page, "Client invoices");
  await expect(invoices).toContainText("$1,155");
  await invoices.getByText("2 lines").click();
  await expect(invoices).toContainText("Variation 1, Extra Design Hours: Finding a taller stool, 1.5 hours at $200 an hour plus GST");
  await page.goto(variationUrl);
  await expect(region(page, "Billing")).toContainText("This variation is on an invoice.");

  // The PDF is the signed copy.
  const pdf = await page.request.get(await page.getByRole("link", { name: "Download PDF" }).filter(shown).getAttribute("href").then((h) => h!));
  expect(pdf.headers()["content-type"]).toBe("application/pdf");
  expect(pdf.headers()["content-disposition"]).toContain("-Variation-1-Signed.pdf");
});

test("variations: an approval given by phone is recorded, and a removal becomes a draft credit", async ({ page }) => {
  test.setTimeout(240_000);
  const projectName = `Variation Credit ${Date.now().toString(36)}`;
  await signIn(page, people.pm.email);
  const projectUrl = await newProject(page, projectName);

  await page.goto(`${projectUrl}/variations/new`);
  await settled(page);
  const raise = form(page, "Raise a variation");
  await raise.getByLabel("Title").fill("Drop the Styling Visit");
  await raise.getByLabel("Reason for the Change").fill("The client will style the shelves themselves.");
  await button(page, "Add Other Amount").click();
  const line = page.getByRole("list", { name: "Variation lines" }).filter(shown).getByRole("listitem").first();
  await line.getByLabel("Description").fill("Styling visit no longer needed");
  await line.getByLabel("Amount Before GST (AUD)").fill("-250");
  await expect(region(page, "Variation totals")).toContainText("$275 credit");
  await button(page, "Save as Draft").click();
  await page.waitForURL(/\/variations\/[0-9a-f-]{36}$/);
  await settled(page);

  // Approved by phone: a note is needed.
  await button(page, "Record an Approval").click();
  await button(page, "Confirm Approval").click();
  await expect(text(page, "Say how the client approved, such as by phone on Tuesday")).toBeVisible();
  await form(page, "Record an approval").getByLabel("How the Client Approved").fill("Approved by phone");
  await button(page, "Confirm Approval").click();
  await expect(text(page, "Approval recorded and the schedule updated")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 }).filter(shown)).toContainText("Drop the Styling Visit");
  await expect(text(page, /Approved by phone Recorded by/)).toBeVisible();

  // A credit is kept as a draft, and cannot go to Xero as an invoice.
  await button(page, "Create Draft Credit").click();
  await expect(text(page, "Draft credit created")).toBeVisible();
  await page.goto(`${projectUrl}/money`);
  await expect(region(page, "Client invoices")).toContainText("Variation");
});
