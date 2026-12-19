import { expect, test, type Page } from "@playwright/test";
import { mailTo, people, signIn } from "./fixtures";

const shown = { visible: true } as const;
const form = (page: Page, name: string) => page.getByRole("form", { name }).filter(shown);
const text = (page: Page, value: string | RegExp) => page.getByText(value).filter(shown);
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" }).filter(shown);
const region = (page: Page, name: string) => page.getByRole("region", { name }).filter(shown);
const signer = { name: "Sienna Signer", email: "e2e-signer@studioanju.test" };

async function clientSignIn(page: Page) {
  const codes = () => mailTo(signer.email).filter((m) => m.subject.includes("Sign In Code"));
  const had = codes().length;
  await page.goto("/sign-in");
  await page.getByLabel("Email Address").filter(shown).fill(signer.email);
  await button(page, "Email Me a Code").click();
  await expect.poll(() => codes().length, { timeout: 15_000 }).toBeGreaterThan(had);
  await page.getByLabel("Sign In Code").filter(shown).fill(codes().at(-1)!.text.match(/\b(\d{6})\b/)![1]);
  await page.waitForURL("**/dashboard");
}

test("signatures: studio sends a proposal, the client signs with a typed name, the studio sees it signed", async ({ page, browser }) => {
  test.setTimeout(300_000);
  await signIn(page, people.pm.email);

  await page.goto("/projects/new?start=scratch");
  const create = page.locator("form", { has: page.getByRole("button", { name: "Create Project" }) }).filter(shown);
  await create.getByLabel("Project Name").fill("Signature Check");
  await create.getByRole("button", { name: "Create Project" }).click();
  await page.waitForURL(/\/projects\/[0-9a-f-]{36}$/);
  const projectUrl = page.url();

  // Nobody to send to until a client is invited.
  await page.goto(`${projectUrl}/proposal`);
  await button(page, "Write Proposal").click();
  await expect(text(page, "Proposal written. Read it through before sending.")).toBeVisible({ timeout: 60_000 });
  await expect(region(page, "Signature")).toContainText("Invite the client to this project first");

  await page.goto(`${projectUrl}/presentations`);
  const invite = form(page, "Invite a client");
  await invite.getByLabel("Client Name").fill(signer.name);
  await invite.getByLabel("Email Address").fill(signer.email);
  await button(page, "Invite Client").click();
  await expect(text(page, /Client invited/)).toBeVisible();

  // Send the proposal. It is locked while it waits.
  await page.goto(`${projectUrl}/proposal`);
  const send = form(page, "Send for signature");
  await send.getByLabel("Who Signs").selectOption({ label: `${signer.name}, ${signer.email}` });
  await send.getByLabel("Time to Sign").selectOption("14");
  await button(page, "Send for Signature").click();
  await expect(text(page, "Sent for signature")).toBeVisible();
  const requests = page.getByRole("list", { name: "Signature requests" }).filter(shown);
  await expect(requests).toContainText(signer.name);
  await expect(requests).toContainText("Sent");
  await expect(text(page, "Locked while it is out for signature or signed.")).toBeVisible();
  await expect(page.getByRole("form", { name: "Edit proposal" })).toHaveCount(0);
  const email = mailTo(signer.email).filter((m) => m.subject.startsWith("Please Sign:")).at(-1);
  expect(email?.text).toMatch(/\/sign\/[A-Za-z0-9_-]{43}/);

  // The emailed link opens the document without signing in. Opening it signs nothing.
  const link = email!.text.match(/https?:\/\/\S+\/sign\/[A-Za-z0-9_-]{43}/)![0];
  await page.goto(new URL(link).pathname);
  await expect(page.getByRole("heading", { name: "Please Read and Sign" }).filter(shown)).toBeVisible();
  await expect(form(page, "Sign this document")).toBeVisible();

  // The client signs from their portal.
  const clientContext = await browser.newContext();
  const client = await clientContext.newPage();
  await clientSignIn(client);
  await client.goto("/portal");
  await region(client, "Documents to sign").getByRole("link").first().click();
  await client.waitForURL(/\/portal\/signatures\/[0-9a-f-]{36}$/);
  await expect(client.getByRole("article", { name: "Document to sign" }).filter(shown)).toBeVisible();
  const sign = form(client, "Sign this document");
  await sign.getByLabel("Your Full Name").fill("");
  await button(client, "Sign").click();
  await expect(text(client, "Type your full name")).toBeVisible();
  await expect(text(client, "Tick the box to agree to the terms")).toBeVisible();
  await sign.getByLabel("Your Full Name").fill(signer.name);
  await sign.getByRole("checkbox").check();
  await button(client, "Sign").click();
  const certificate = region(client, "Signature certificate");
  await expect(certificate).toBeVisible();
  await expect(certificate).toContainText(`${signer.name}, ${signer.email}`);
  await expect(certificate).toContainText("Document Fingerprint");
  await expect(certificate).toContainText(/\.x|Not recorded|:x:x/);
  await expect(form(client, "Sign this document")).toHaveCount(0);
  await clientContext.close();

  // The studio sees it signed, is emailed, and the proposal stays locked.
  await page.goto(`${projectUrl}/proposal`);
  await expect(requests).toContainText("Signed");
  await expect(requests).toContainText(`Signed as ${signer.name}`);
  await expect(page.getByRole("form", { name: "Send for signature" })).toHaveCount(0);
  await expect.poll(() => mailTo(people.pm.email).some((m) => m.subject.startsWith(`Signed by ${signer.name}`)), { timeout: 15_000 }).toBe(true);
  const pdf = await page.request.get(await page.getByRole("link", { name: "Download PDF" }).filter(shown).getAttribute("href").then((h) => h!));
  expect(pdf.headers()["content-type"]).toBe("application/pdf");
  expect(pdf.headers()["content-disposition"]).toContain("-Signed.pdf");

  // The emailed link now shows the signed copy and cannot be signed again.
  await page.goto(new URL(link).pathname);
  await expect(page.getByRole("heading", { name: "Signed Document" }).filter(shown)).toBeVisible();
  await expect(page.getByRole("form", { name: "Sign this document" })).toHaveCount(0);
});
