import { createHmac } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { captureFile, webhookSecret } from "../playwright.config";
import { mailTo, people, settled, signIn } from "./fixtures";

const shown = { visible: true } as const;
const form = (page: Page, name: string) => page.getByRole("form", { name }).filter(shown);
const text = (page: Page, value: string | RegExp) => page.getByText(value).filter(shown);
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" }).filter(shown);
const run = Date.now().toString(36);
const supplierEmail = `robin.${run}@e2e-mail-supplier.studioanju.test`;
const tradeEmail = `quinn.${run}@e2e-trade.studioanju.test`;

function signed(body: string, id: string) {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = createHmac("sha256", Buffer.from(webhookSecret.slice(6), "base64")).update(`${id}.${timestamp}.${body}`).digest("base64");
  return { "svix-id": id, "svix-timestamp": timestamp, "svix-signature": `v1,${signature}`, "content-type": "application/json" };
}

/** The captured mail with its provider id, which mailTo leaves out. */
function capturedWithId(email: string): { id: string; subject: string; text: string; replyTo: string | null }[] {
  if (!existsSync(captureFile)) return [];
  return readFileSync(captureFile, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line))
    .filter((m) => m.to === email);
}

async function postWebhook(page: Page, event: unknown, id: string) {
  const body = JSON.stringify(event);
  const response = await page.request.post("/api/webhooks/resend-inbound", { data: body, headers: signed(body, id) });
  expect(response.status()).toBe(200);
  return response.json();
}

async function newProject(page: Page, name: string, address: string) {
  await page.goto("/projects/new?start=scratch");
  const create = page.locator("form", { has: page.getByRole("button", { name: "Create Project" }) }).filter(shown);
  await create.getByLabel("Project Name").fill(name);
  await create.getByLabel("Site Address").fill(address);
  await create.getByRole("button", { name: "Create Project" }).click();
  await page.waitForURL(/\/projects\/[0-9a-f-]{36}$/);
  return page.url();
}

test("mail: templated supplier email, threaded reply, AI draft approved and sent with a signature", async ({ page }) => {
  test.setTimeout(300_000);
  await signIn(page, people.pm.email);

  // A signature, used on everything this person sends.
  await page.goto("/settings/email");
  await settled(page);
  const signature = form(page, "Your signature");
  await signature.getByLabel("Your Name").fill("Parker Manager");
  await signature.getByLabel("Title").fill("Studio Director");
  await signature.getByLabel("Phone").fill("0400 000 000");
  await signature.getByRole("button", { name: "Save Your Signature" }).click();
  await expect(text(page, "Signature saved")).toBeVisible();

  // A supplier with an order email, and a project with a site address.
  await page.goto("/suppliers/new");
  const supplier = form(page, "Supplier details");
  await supplier.getByLabel("Supplier Name").fill(`Mail Test Supplier ${run}`);
  await supplier.getByLabel("Contact Name").fill("Robin Vale");
  await supplier.getByLabel("Email for Orders").fill(supplierEmail);
  await button(page, "Add Supplier").click();
  await page.waitForURL(/\/suppliers\/[0-9a-f-]{36}$/);
  const projectUrl = await newProject(page, `Mail Check ${run}`, "12 Sample Lane, Brisbane");

  // The project's mail page gives the project its code.
  await page.goto(`${projectUrl}/mail`);
  await settled(page);
  const code = (await page.getByTitle("Project code").filter(shown).first().innerText()).trim();
  expect(code).toMatch(/^[A-Z]{1,5}-\d{4,}$/);

  // A new email from a template, with its fields filled from the project and the supplier.
  await page.getByRole("link", { name: "New Email" }).filter(shown).click();
  const compose = form(page, "New email");
  await compose.getByLabel("To", { exact: true }).fill(supplierEmail);
  await compose.getByLabel("Template").selectOption({ label: "Quote Request" });
  await expect(compose.getByLabel("Subject")).toHaveValue(`Quote request for Mail Check ${run}`);
  await expect(compose.getByLabel("Message")).toHaveValue(/^Hi Robin,/);
  await expect(compose.getByLabel("Message")).toHaveValue(/12 Sample Lane, Brisbane/);
  await compose.getByRole("button", { name: "Send", exact: true }).click();
  await page.waitForURL(/thread=[0-9a-f-]{36}/);

  const sent = mailTo(supplierEmail).at(-1)!;
  expect(sent.subject).toBe(`Quote request for Mail Check ${run} [${code}]`);
  expect(sent.replyTo).toMatch(new RegExp(`^${code.toLowerCase()}\\.[a-z0-9]{24}@mail\\.studioanju\\.test$`));
  expect(sent.text).toContain("Hi Robin,");
  expect(sent.text).toContain("Parker Manager\nStudio Director\nE2E Studio\n0400 000 000");

  // The supplier replies. It is filed on the same conversation and AI drafts a reply for approval.
  const reply = {
    type: "email.received",
    data: {
      email_id: `e2e-mail-reply-${run}`,
      from: `Robin Vale <${supplierEmail}>`,
      to: [sent.replyTo],
      subject: `Re: ${sent.subject}`,
      text: "Hi Parker,\n\nThe linen armchair is on back order, about 6 weeks. The rest is in stock.\n\nOn Mon, 4 Jan 2027 at 9:12 am, Parker <p@example.com> wrote:\n> Hi Robin,",
    },
  };
  expect(await postWebhook(page, reply, `msg-mail-1-${run}`)).toEqual({ stored: true });
  expect(await postWebhook(page, reply, `msg-mail-2-${run}`)).toEqual({ duplicate: true });

  await expect(async () => {
    await page.reload();
    await expect(page.getByText("Drafted Reply Awaiting Approval").filter(shown)).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 45_000 });
  const messages = page.getByRole("list", { name: "Messages" }).filter(shown);
  await expect(messages).toContainText("The linen armchair is on back order, about 6 weeks.");
  await expect(messages).toContainText("Delivery Update");

  // Nothing is sent until a person approves it. Edit it first.
  expect(mailTo(supplierEmail)).toHaveLength(1);
  const draft = form(page, "Check and approve the drafted reply");
  await expect(draft.getByLabel("Message")).toHaveValue(/^Hi Robin,/);
  await draft.getByLabel("Message").fill("Hi Robin,\n\nThank you. Please hold the armchair for us and let us know the new delivery date.\n\nKind regards,");
  await draft.getByRole("button", { name: "Approve and Send" }).click();
  await expect(text(page, "Approved and sent")).toBeVisible();

  await expect.poll(() => mailTo(supplierEmail).length, { timeout: 15_000 }).toBe(2);
  const approved = mailTo(supplierEmail).at(-1)!;
  expect(approved.subject).toBe(`Re: Quote request for Mail Check ${run} [${code}]`);
  expect(approved.text).toContain("Please hold the armchair for us");
  expect(approved.text).toContain("Parker Manager\nStudio Director");
  expect(approved.replyTo).toBe(sent.replyTo);
  await page.reload();
  await expect(text(page, "Drafted Reply, Approved")).toBeVisible();

  // Delivery updates from the provider show against the message.
  const id = capturedWithId(supplierEmail).at(-1)!.id;
  expect(await postWebhook(page, { type: "email.delivered", data: { email_id: id, to: [supplierEmail] } }, `msg-mail-3-${run}`)).toEqual({ stored: true });
  await page.reload();
  await expect(page.getByRole("list", { name: "Messages" }).filter(shown).getByText("Delivered", { exact: true }).first()).toBeVisible();

  // The conversation is listed in the Email tab of the Inbox with the project code, and the internal note is never sent.
  await page.goto("/inbox/email?view=all");
  await expect(page.getByRole("list", { name: "Conversations" }).filter(shown)).toContainText(code);
  await page.goto(`${projectUrl}/mail?view=all`);
  await page.getByRole("list", { name: "Conversations" }).filter(shown).getByRole("link").first().click();
  await form(page, "Internal note").getByLabel("Internal Note").fill("Robin is away until Friday.");
  await form(page, "Internal note").getByRole("button", { name: "Add Note" }).click();
  await expect(text(page, "Note added")).toBeVisible();
  expect(mailTo(supplierEmail).some((m) => m.text.includes("away until Friday"))).toBe(false);
});

test("mail: an unknown sender lands in Needs Sorting and is filed to a project", async ({ page }) => {
  test.setTimeout(240_000);
  await signIn(page, people.pm.email);
  const name = `Sorting Harbour ${run}`;
  const projectUrl = await newProject(page, name, "8 Example Road, Brisbane");

  const event = {
    type: "email.received",
    data: { email_id: `e2e-mail-sorting-${run}`, from: `Avery Stone <avery.${run}@e2e-unknown.studioanju.test>`, to: ["e2e-studio@mail.studioanju.test"], subject: `Cushions for ${name}`, text: `Hello,\n\nCould you send the cushion fabric samples for ${name}?\n\nThanks, Avery` },
  };
  expect(await postWebhook(page, event, `msg-mail-4-${run}`)).toEqual({ stored: true });
  // Mail to an address no studio uses is ignored.
  expect(await postWebhook(page, { ...event, data: { ...event.data, email_id: `e2e-mail-stray-${run}`, to: ["nobody-here@mail.studioanju.test"] } }, `msg-mail-5-${run}`)).toEqual({ ignored: true });

  // An old Mail address still opens the same view, now in the Email tab of the Inbox.
  await page.goto("/mail?view=sorting");
  await page.waitForURL(/\/inbox\/email\?view=sorting$/);
  const list = page.getByRole("list", { name: "Conversations" }).filter(shown);
  await list.getByRole("link", { name: new RegExp(`Cushions for ${name}`) }).click();
  // The list beside it is the "Needs Sorting conversations" region, so wait for the conversation itself to open
  // before reloading, or the reload lands back on the list.
  await page.waitForURL(/thread=[0-9a-f-]{36}/);
  await expect(page.getByRole("region", { name: "Needs sorting", exact: true }).filter(shown)).toBeVisible();
  await expect(async () => {
    await page.reload();
    await expect(text(page, `Suggested: ${name}`)).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 45_000 });
  await button(page, `File to ${name}`).click();
  await expect(text(page, "Filed to the project")).toBeVisible();

  await page.goto(`${projectUrl}/mail?view=all`);
  await expect(page.getByRole("list", { name: "Conversations" }).filter(shown)).toContainText(`Cushions for ${name}`);
});

test("mail: a trade contact is added to a project and emailed", async ({ page }) => {
  test.setTimeout(240_000);
  await signIn(page, people.pm.email);
  const projectUrl = await newProject(page, `Trade Mail ${run}`, "3 Placeholder Street, Brisbane");

  await page.goto("/inbox/email/contacts");
  await settled(page);
  const add = form(page, "Add a trade contact");
  await add.getByLabel("Name", { exact: true }).fill(`Quinn Harlow ${run}`);
  await add.getByLabel("Company").fill("Harlow Building Co");
  await add.getByLabel("Trade").selectOption("Builder");
  await add.getByLabel("Email").fill(tradeEmail);
  await add.getByRole("button", { name: "Add Contact" }).click();
  await expect(text(page, "Contact added")).toBeVisible();
  await expect(page.getByRole("list", { name: "Trade contacts" }).filter(shown)).toContainText(`Quinn Harlow ${run}`);

  await page.goto(`${projectUrl}/mail`);
  await settled(page);
  const link = form(page, "Add a trade to this project");
  await link.getByLabel("Add Someone From Your Trades").selectOption({ label: `Quinn Harlow ${run}, Harlow Building Co, Builder` });
  await link.getByRole("button", { name: "Add to Project" }).click();
  await expect(text(page, "Added to the project")).toBeVisible();

  await page.getByRole("link", { name: "Email Quinn" }).filter(shown).first().click();
  const compose = form(page, "New email");
  await expect(compose.getByLabel("To", { exact: true })).toHaveValue(new RegExp(tradeEmail.replace(/\./g, "\\.")));
  await compose.getByLabel("Subject").fill("Site access next week");
  await compose.getByLabel("Message").fill("Hi Quinn,\n\nThe site is open from 7am on Monday.\n\nThanks,");
  await compose.getByRole("button", { name: "Send", exact: true }).click();
  await page.waitForURL(/thread=[0-9a-f-]{36}/);

  await expect.poll(() => mailTo(tradeEmail).length, { timeout: 15_000 }).toBe(1);
  const sent = mailTo(tradeEmail)[0];
  expect(sent.subject).toMatch(/^Site access next week \[[A-Z]{1,5}-\d{4,}\]$/);
  expect(sent.text).toContain("The site is open from 7am on Monday.");
  // Filed as trade mail on the project.
  await expect(page.getByRole("article").filter(shown).getByText("Trade", { exact: true }).first()).toBeVisible();
});
