import { expect, test, type Browser, type Page } from "@playwright/test";
import { config } from "dotenv";
import { and, eq } from "drizzle-orm";
import { db } from "../lib/db";
import { signatureRequests } from "../lib/db/schema";
import { cronSecret } from "../playwright.config";
import { mailTo, people, settled, signIn } from "./fixtures";

config({ path: ".env.local" });

// Leads, interior design agreements and the automatic move from a signed lead to a client and a project.
// Everyone here is made up. Emails end in studioanju.test so the test setup removes them.

const shown = { visible: true } as const;
const form = (page: Page, name: string) => page.getByRole("form", { name }).filter(shown);
const text = (page: Page, value: string | RegExp) => page.getByText(value).filter(shown);
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" }).filter(shown);
const region = (page: Page, name: string) => page.getByRole("region", { name }).filter(shown);
const heading = (page: Page) => page.getByRole("heading", { level: 1 }).filter(shown);

const signingLink = (email: string, after = 0) => {
  const mail = mailTo(email)
    .filter((m) => m.subject.startsWith("Please Sign:"))
    .slice(after)
    .at(-1);
  const link = mail?.text.match(/https?:\/\/\S+\/sign\/[A-Za-z0-9_-]{43}/)?.[0];
  return link ? new URL(link).pathname : null;
};

// The agreement needs the studio's legal name and address before it can be sent.
async function studioDetails(page: Page) {
  await page.goto("/settings/proposals?section=studio");
  const details = form(page, "Studio details");
  await details.getByLabel("Business Name on Proposals").fill("E2E Interiors Pty Ltd");
  await details.getByLabel("Studio Address").fill("1 Test Lane, Exampleton QLD 4000");
  await details.getByLabel("Website").fill("studioanju.test");
  await details.getByLabel("Who Signs for the Studio").fill("Parker Manager");
  const save = details.getByRole("button", { name: "Save Changes" });
  if (await save.isEnabled()) {
    await save.click();
    await expect(text(page, "Studio details saved")).toBeVisible();
  }
}

async function newLead(page: Page, lead: { name: string; email: string; address: string; rooms: string; budget: string; notes: string }) {
  await page.goto("/leads/new");
  const details = form(page, "New lead");
  await details.getByLabel("Client Name").fill(lead.name);
  await details.getByLabel("Email Address").fill(lead.email);
  await details.getByLabel("Site Address").fill(lead.address);
  await details.getByLabel("Rooms").fill(lead.rooms);
  await details.getByLabel("Budget Estimate (AUD)").fill(lead.budget);
  await details.getByLabel("Notes").fill(lead.notes);
  await button(page, "Add Lead").click();
  await page.waitForURL(/\/leads\/[0-9a-f-]{36}$/);
  await expect(heading(page)).toHaveText(lead.name);
  return page.url();
}

async function draftProposal(page: Page, type: string) {
  const start = form(page, "Start a proposal");
  await start.getByLabel("Proposal Type").selectOption({ label: type });
  await start.getByRole("button", { name: "Write the Proposal" }).click();
  await page.waitForURL(/\/proposals\/[0-9a-f-]{36}$/, { timeout: 60_000 });
  return page.url();
}

async function send(page: Page) {
  const sending = form(page, "Send for signature");
  await sending.getByLabel("Link Expires After").selectOption("14");
  await sending.getByRole("button", { name: "Send for Signature" }).click();
  await expect(text(page, "Sent for signature")).toBeVisible();
}

// Below the widest screens the builder shows the form and the preview one at a time, with tabs to switch.
async function showTab(page: Page, name: "Edit" | "Preview") {
  const tab = page.getByRole("tab", { name, exact: true }).filter(shown);
  if (await tab.count()) await tab.click();
}

async function guest(browser: Browser) {
  const context = await browser.newContext();
  return { context, page: await context.newPage() };
}

test("leads: a lead's agreement is drafted, edited, sent, signed from the emailed link and becomes a client and a project", async ({ page, browser }) => {
  test.setTimeout(300_000);
  const signer = { name: "Rowan Example", email: "e2e-lead-signer@studioanju.test" };
  await signIn(page, people.pm.email);
  await studioDetails(page);

  // A new lead, read from a pasted enquiry and checked before it is added.
  await page.goto("/leads/new");
  const enquiry = form(page, "Paste an enquiry");
  await enquiry.getByLabel("Enquiry Text").fill(
    `Hello, we found you on Instagram. We have just moved into 14 Example Avenue, Exampleton QLD 4000 and would love help with furniture and styling for the living room, dining room and main bedroom. Our budget is $45,000.\n\nYou can email me at ${signer.email}.\n\nThanks,\n${signer.name}`,
  );
  await enquiry.getByRole("button", { name: "Read This Enquiry" }).click();
  await expect(text(page, "Enquiry read. Check the details before adding the lead.")).toBeVisible();
  const details = form(page, "New lead");
  await expect(details.getByLabel("Email Address")).toHaveValue(signer.email);
  await expect(details.getByLabel("Client Name")).toHaveValue(signer.name);
  await expect(details.getByLabel("Site Address")).toHaveValue("14 Example Avenue, Exampleton QLD 4000");
  await expect(details.getByLabel("Rooms")).toHaveValue("Living Room, Dining Room, Main Bedroom");
  await expect(details.getByLabel("Budget Estimate (AUD)")).toHaveValue("45000");
  await expect(details.getByLabel("How They Found You")).toHaveValue("instagram");
  await button(page, "Add Lead").click();
  await page.waitForURL(/\/leads\/[0-9a-f-]{36}$/);
  const leadUrl = page.url();
  await expect(heading(page)).toHaveText(signer.name);

  // Draft a Furniture and Styling agreement. AI drafts the scope, the fee is suggested from the fee rules.
  await draftProposal(page, "Furniture and Styling");
  const builder = form(page, "Edit proposal");
  const preview = page.getByRole("article", { name: "Document to sign" }).filter(shown).first();
  await expect(builder.getByLabel("Design Fee Before GST (AUD)")).toHaveValue("4500");
  await showTab(page, "Preview");
  await expect(preview).toContainText("Interior Design Agreement");
  await expect(preview).toContainText("Furniture and Styling");
  await expect(preview).toContainText("including the Living Room, Dining Room and Main Bedroom");
  await expect(preview).toContainText("E2E Interiors Pty Ltd");

  // Edit a section and the fee. The preview follows as you type.
  await showTab(page, "Edit");
  await builder.getByLabel("Section 1 Heading").fill("Design Development and Concept");
  await builder.getByLabel("Design Fee Before GST (AUD)").fill("6500");
  await showTab(page, "Preview");
  await expect(preview).toContainText("Design Development and Concept");
  await expect(preview).toContainText("$6,500 + GST ($7,150 inclusive of GST)");
  await showTab(page, "Edit");
  await builder.getByRole("button", { name: "Save Proposal" }).click();
  await expect(text(page, "Proposal saved")).toBeVisible();

  // The PDF downloads.
  const href = await page.getByRole("link", { name: "Download PDF" }).filter(shown).getAttribute("href");
  const pdf = await page.request.get(href!);
  expect(pdf.status()).toBe(200);
  expect(pdf.headers()["content-type"]).toBe("application/pdf");
  expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");

  // Send it. The proposal locks and the lead moves to Proposal Sent.
  const sending = form(page, "Send for signature");
  await expect(sending.getByLabel("Who Signs")).toHaveValue(signer.name);
  await expect(sending.getByLabel("Their Email")).toHaveValue(signer.email);
  await send(page);
  const requests = page.getByRole("list", { name: "Signing requests" }).filter(shown);
  await expect(requests).toContainText(signer.name);
  await expect(requests).toContainText("Sent");
  await expect(page.getByRole("form", { name: "Edit proposal" })).toHaveCount(0);
  const link = signingLink(signer.email);
  expect(link).toBeTruthy();

  await page.goto("/leads");
  await expect(region(page, "Proposal Sent")).toContainText(signer.name);

  // The client opens the link without an account and reads the whole agreement.
  const client = await guest(browser);
  await client.page.goto(link!);
  await expect(heading(client.page)).toHaveText("Please Read and Sign");
  const agreement = client.page.getByRole("article", { name: "Document to sign" }).filter(shown);
  await expect(agreement).toContainText("Design Development and Concept");
  await expect(agreement).toContainText("Terms and Conditions");
  await expect(agreement).toContainText("Governing Law");

  // Opening it shows as Viewed for the studio.
  await expect(async () => {
    await page.goto(leadUrl);
    await expect(page.getByRole("list", { name: "Proposals" }).filter(shown)).toContainText("Viewed");
  }).toPass({ timeout: 20_000 });

  // The client must accept the terms and type their name.
  const sign = form(client.page, "Sign this document");
  await sign.getByLabel("Your Full Name").fill("");
  await button(client.page, "Sign and Accept").click();
  await expect(text(client.page, "Type your full name")).toBeVisible();
  await expect(text(client.page, "Tick the box to agree to the terms")).toBeVisible();
  await sign.getByLabel("Your Full Name").fill(signer.name);
  await sign.getByRole("checkbox").check();
  await button(client.page, "Sign and Accept").click();

  // They are thanked and told about their new client portal, and can download their signed copy.
  await expect(heading(client.page)).toHaveText("Thank You for Signing");
  const next = region(client.page, "What happens next");
  await expect(next).toContainText("You now have a client portal for 14 Example Avenue");
  await expect(region(client.page, "Signature certificate")).toContainText(`${signer.name}, ${signer.email}`);
  const copy = await client.page.request.get(`${link}/pdf`);
  expect(copy.headers()["content-type"]).toBe("application/pdf");
  expect(copy.headers()["content-disposition"]).toContain("-Signed.pdf");
  await expect.poll(() => mailTo(signer.email).some((m) => m.subject.startsWith("Your Client Portal Is Ready")), { timeout: 15_000 }).toBe(true);
  await expect.poll(() => mailTo(people.pm.email).some((m) => m.subject.startsWith(`Signed by ${signer.name}`)), { timeout: 15_000 }).toBe(true);

  // Signing again from the same link does nothing more.
  await client.page.reload();
  await expect(heading(client.page)).toHaveText("Thank You for Signing");
  await expect(client.page.getByRole("form", { name: "Sign this document" })).toHaveCount(0);
  await client.context.close();

  // The lead is signed and linked to its new project.
  await page.goto(leadUrl);
  await expect(text(page, "Signed and set up.")).toBeVisible();
  await page.getByRole("link", { name: "Open the Project" }).filter(shown).first().click();
  await page.waitForURL(/\/projects\/[0-9a-f-]{36}$/);
  const projectUrl = page.url();
  await expect(heading(page)).toHaveText("14 Example Avenue");
  await expect(text(page, "Living Room").first()).toBeVisible();
  await expect(text(page, "Main Bedroom").first()).toBeVisible();
  await expect(text(page, "$45,000").first()).toBeVisible();

  // The deposit invoice, half of $7,150, waits as a draft on the money page.
  await page.goto(`${projectUrl}/money`);
  await expect(text(page, "$3,575").first()).toBeVisible();

  // The client has one project, the signed proposal and portal access for the signer.
  await page.goto("/clients");
  await page.getByRole("link", { name: new RegExp(signer.name) }).filter(shown).first().click();
  await page.waitForURL(/\/clients\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("region", { name: "Projects" }).filter(shown)).toContainText("1 project");
  await expect(page.getByRole("list", { name: "Leads and proposals" }).filter(shown)).toContainText("Signed");
  await expect(page.getByRole("list", { name: "People with portal access" }).filter(shown)).toContainText(signer.email);

  // The studio's inbox shows it.
  await page.goto("/inbox");
  await expect(text(page, `Signed by ${signer.name}`).first()).toBeVisible();
});

test("leads: an expired link, a new link, a decline, and a lead signed elsewhere started from New Project", async ({ page, browser }) => {
  test.setTimeout(300_000);
  const contact = { name: "Quinn Example", email: "e2e-lead-decline@studioanju.test" };
  await signIn(page, people.pm.email);
  await studioDetails(page);
  const leadUrl = await newLead(page, { ...contact, address: "9 Sample Road, Exampleton QLD 4000", rooms: "Kitchen, Main Bathroom", budget: "60000", notes: "Renovating the kitchen and main bathroom." });
  await draftProposal(page, "Interiors and Finishes");
  const proposalUrl = page.url();
  await send(page);
  const first = signingLink(contact.email);
  expect(first).toBeTruthy();
  // The request is a service email: the footer names the studio from Proposal Settings and says why, with no unsubscribe.
  const asked = mailTo(contact.email).filter((m) => m.subject.startsWith("Please Sign:")).at(-1)!;
  expect(asked.text).toContain("\n--\nSent by E2E Interiors Pty Ltd");
  expect(asked.text).toContain("You are receiving this because E2E Studio prepared an agreement you asked for.");
  expect(asked.text.toLowerCase()).not.toContain("unsubscribe");
  const sentBefore = mailTo(contact.email).filter((m) => m.subject.startsWith("Please Sign:")).length;

  // The link runs out.
  const agreementId = proposalUrl.split("/").pop()!;
  await db
    .update(signatureRequests)
    .set({ expiresAt: new Date(Date.now() - 60_000) })
    .where(and(eq(signatureRequests.kind, "agreement"), eq(signatureRequests.targetId, agreementId), eq(signatureRequests.status, "sent")));
  const client = await guest(browser);
  await client.page.goto(first!);
  await expect(heading(client.page)).toHaveText("This Link Has Expired");
  await expect(text(client.page, /Ask your designer at E2E Studio for a new one/)).toBeVisible();

  await page.goto(leadUrl);
  await expect(page.getByRole("list", { name: "Proposals" }).filter(shown)).toContainText("Expired");

  // The designer sends a new link. The old one stops working.
  await page.goto(proposalUrl);
  await button(page, `Resend to ${contact.name}`).click();
  await page.getByLabel("New Link Expires After").filter(shown).selectOption("7");
  await button(page, "Send a New Link").click();
  await expect(text(page, /Sent again with a new link/)).toBeVisible();
  await expect.poll(() => mailTo(contact.email).filter((m) => m.subject.startsWith("Please Sign:")).length, { timeout: 15_000 }).toBeGreaterThan(sentBefore);
  const second = signingLink(contact.email);
  expect(second).not.toBe(first);
  await client.page.goto(first!);
  await expect(heading(client.page)).toHaveText("This Link Is Not Available");

  // The client declines with a reason. The lead goes back to Proposal Drafted.
  await client.page.goto(second!);
  await expect(heading(client.page)).toHaveText("Please Read and Sign");
  await button(client.page, "Decline to Sign").click();
  await form(client.page, "Decline to sign").getByLabel("What Needs to Change").fill("Please add the laundry.");
  await form(client.page, "Decline to sign").getByRole("button", { name: "Decline to Sign" }).click();
  await expect(text(client.page, /This was declined/)).toBeVisible();
  await client.context.close();
  await expect.poll(() => mailTo(people.pm.email).some((m) => m.subject.startsWith(`Declined by ${contact.name}`)), { timeout: 15_000 }).toBe(true);
  await page.goto(leadUrl);
  await expect(page.getByRole("list", { name: "Proposals" }).filter(shown)).toContainText("Declined");
  await expect(page.locator("dl > div", { hasText: "Stage" }).locator("dd").filter(shown)).toHaveText("Proposal Drafted");

  // They then sign on paper. The lead is marked as signed and started from New Project.
  await button(page, "Signed Elsewhere").click();
  await button(page, "Confirm Signed").click();
  await expect(text(page, "Marked as signed")).toBeVisible();
  await page.goto("/projects/new?start=lead");
  await page.getByRole("radio", { name: new RegExp(contact.name) }).filter(shown).check();
  await button(page, "Start the Project").click();
  await page.waitForURL(/\/projects\/[0-9a-f-]{36}$/);
  await expect(heading(page)).toHaveText("9 Sample Road");
  await page.goto(leadUrl);
  await expect(text(page, "Signed and set up.")).toBeVisible();
});

test("leads: one reminder goes out before the link runs out, with a fresh link and a way to stop reminders", async ({ page, browser }) => {
  test.setTimeout(300_000);
  const contact = { name: "Remy Example", email: `e2e-lead-reminder-${Date.now().toString(36)}@studioanju.test` };
  const reminders = () => mailTo(contact.email).filter((m) => m.subject.startsWith("Reminder, Please Sign:"));
  const runReminders = async () => {
    const response = await page.request.get("/api/cron/signing-reminders", { headers: { authorization: `Bearer ${cronSecret}` }, timeout: 80_000 });
    expect(response.status()).toBe(200);
    return response.json() as Promise<{ sent: number; skipped: number }>;
  };

  // The job is closed to anyone without the scheduler's secret.
  expect((await page.request.get("/api/cron/signing-reminders")).status()).toBe(401);

  await signIn(page, people.pm.email);
  await studioDetails(page);
  await newLead(page, { ...contact, address: "3 Reminder Street, Exampleton QLD 4000", rooms: "Study", budget: "20000", notes: "A study to furnish." });
  await draftProposal(page, "Furniture and Styling");
  const agreementId = page.url().split("/").pop()!;
  await send(page);
  const first = signingLink(contact.email);
  expect(first).toBeTruthy();

  // Sent a moment ago: nothing is due yet.
  await runReminders();
  expect(reminders()).toHaveLength(0);

  // Two days on, with two days left on the link. Reminders are on by default, three days before the link runs out.
  const day = 24 * 60 * 60 * 1000;
  await db
    .update(signatureRequests)
    .set({ sentAt: new Date(Date.now() - 2 * day), expiresAt: new Date(Date.now() + 2 * day) })
    .where(and(eq(signatureRequests.kind, "agreement"), eq(signatureRequests.targetId, agreementId), eq(signatureRequests.status, "sent")));
  expect((await runReminders()).sent).toBeGreaterThan(0);
  await expect.poll(() => reminders().length, { timeout: 15_000 }).toBe(1);
  const reminder = reminders()[0];
  expect(reminder.text).toContain("is waiting for you to read and sign");
  // An optional email: the studio's footer, the reason, and a link to stop these.
  expect(reminder.text).toContain("\n--\nSent by E2E Interiors Pty Ltd");
  expect(reminder.text).toContain("You are receiving this because an agreement E2E Studio prepared for you is still waiting to be signed.");
  expect(reminder.text).toMatch(/Unsubscribe from these emails: https?:\/\/\S+\/unsubscribe\/\S+/);
  expect(/[\u2013\u2014]/.test(reminder.text)).toBe(false);

  // The reminder carries a fresh link. The earlier one stops working.
  const fresh = reminder.text.match(/https?:\/\/\S+\/sign\/[A-Za-z0-9_-]{43}/)?.[0];
  expect(fresh).toBeTruthy();
  expect(new URL(fresh!).pathname).not.toBe(first);
  const client = await guest(browser);
  await client.page.goto(new URL(fresh!).pathname);
  await expect(heading(client.page)).toHaveText("Please Read and Sign");
  await client.page.goto(first!);
  await expect(heading(client.page)).toHaveText("This Link Is Not Available");
  await client.context.close();

  // Only ever one reminder for a request.
  await runReminders();
  expect(reminders()).toHaveLength(1);
});

test("clients: give portal access from the client page for chosen projects, resend the invite and remove it", async ({ page, browser }) => {
  test.setTimeout(240_000);
  // A fresh address each run, so an account left by an earlier run cannot carry a different name.
  const person = { name: "Piper Portal", email: `e2e-portal-access-${Date.now().toString(36)}@studioanju.test` };
  await signIn(page, people.pm.email);

  // A client with two projects.
  await page.goto("/projects/new?start=scratch");
  const create = page.locator("form", { has: page.getByRole("button", { name: "Create Project" }) }).filter(shown);
  await create.getByLabel("Project Name").fill("Portal Check Lounge");
  await create.getByLabel("Client", { exact: true }).selectOption("new");
  await create.getByLabel("New Client Name").fill("Portal Check Client");
  await create.getByRole("button", { name: "Create Project" }).click();
  await page.waitForURL(/\/projects\/[0-9a-f-]{36}$/);
  await page.goto("/clients");
  await page.getByRole("link", { name: /Portal Check Client/ }).filter(shown).first().click();
  await page.waitForURL(/\/clients\/[0-9a-f-]{36}$/);
  const clientUrl = page.url();
  await page.getByRole("link", { name: "New Project" }).filter(shown).first().click();
  await page.waitForURL(/\/projects\/new\?client=/);
  // The New Project wizard opens with this client already chosen.
  const step = (name: string) => page.getByRole("heading", { level: 2, name: new RegExp(`^${name}`) }).filter(shown);
  const next = () => page.getByRole("button", { name: /^Continue/ }).filter(shown).click();
  await expect(step("Start From")).toBeVisible();
  await next();
  await expect(step("Client")).toBeVisible();
  await next();
  await expect(step("Project")).toBeVisible();
  await page.getByLabel("Project Name").filter(shown).fill("Portal Check Study");
  for (const name of ["Rooms", "Brief and Inspiration", "Team and Client", "Next Step", "Review"]) {
    await next();
    await expect(step(name)).toBeVisible();
  }
  await page.getByRole("button", { name: /^Create$/ }).filter(shown).click();
  await page.waitForURL(/\/projects\/[0-9a-f-]{36}$/);

  // Give access to the first project only.
  await page.goto(clientUrl);
  // The name starts filled with the client's name; wait for the page so typing replaces it.
  await settled(page);
  const invite = form(page, "Give portal access");
  await invite.getByLabel("Client Name").fill(person.name);
  await invite.getByLabel("Email Address").fill(person.email);
  await invite.getByRole("checkbox", { name: "Portal Check Study" }).uncheck();
  await invite.getByRole("button", { name: "Give Portal Access" }).click();
  await expect(text(page, /Access given/)).toBeVisible();
  const list = page.getByRole("list", { name: "People with portal access" }).filter(shown);
  await expect(list).toContainText(person.name);
  await expect(list).toContainText("Portal Check Lounge");
  await expect(list).not.toContainText("Portal Check Study");
  await expect(list).toContainText("not signed in yet");
  await expect.poll(() => mailTo(person.email).filter((m) => m.subject.startsWith("Your Client Portal Is Ready")).length, { timeout: 15_000 }).toBe(1);

  // They can sign in and see that project.
  const theirs = await browser.newContext();
  const them = await theirs.newPage();
  const codes = () => mailTo(person.email).filter((m) => m.subject.includes("Sign In Code"));
  const had = codes().length;
  await them.goto("/sign-in");
  await them.getByLabel("Email Address").filter(shown).fill(person.email);
  await button(them, "Email Me a Code").click();
  await expect.poll(() => codes().length, { timeout: 15_000 }).toBeGreaterThan(had);
  await them.getByLabel("Sign In Code").filter(shown).fill(codes().at(-1)!.text.match(/\b(\d{6})\b/)![1]);
  await them.waitForURL("**/dashboard");
  await them.goto("/portal");
  await expect(text(them, "Portal Check Lounge").first()).toBeVisible();
  await theirs.close();

  // Resend the invite.
  await page.reload();
  await button(page, `Resend invite to ${person.name}`).click();
  await expect(text(page, `Invite sent to ${person.email}`)).toBeVisible();
  await expect.poll(() => mailTo(person.email).filter((m) => m.subject.startsWith("Your Client Portal Is Ready")).length, { timeout: 15_000 }).toBe(2);
  await expect(page.getByRole("list", { name: "People with portal access" }).filter(shown)).toContainText("Last signed in");

  // Remove their access, with a confirm.
  await button(page, `Remove access for ${person.name}`).click();
  await button(page, "Confirm Remove Access").click();
  await expect(text(page, "Access removed")).toBeVisible();
  await expect(page.getByRole("list", { name: "People with portal access" })).toHaveCount(0);
  await expect(form(page, "Give portal access")).toBeVisible();
});
