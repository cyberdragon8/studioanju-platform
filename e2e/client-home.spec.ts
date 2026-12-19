import { expect, test, type Page } from "@playwright/test";
import { mailTo, people, signIn } from "./fixtures";

const shown = { visible: true } as const;
const form = (page: Page, name: string) => page.getByRole("form", { name }).filter(shown);
const text = (page: Page, value: string | RegExp) => page.getByText(value).filter(shown);
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" }).filter(shown);
const link = (page: Page, name: string | RegExp) => page.getByRole("link", { name, exact: typeof name === "string" }).filter(shown);
const homeClient = { name: "Jordan Home", email: "e2e-home-client@studioanju.test" };

async function clientSignIn(page: Page) {
  const codes = () => mailTo(homeClient.email).filter((m) => m.subject.includes("Sign In Code"));
  const had = codes().length;
  await page.goto("/sign-in");
  await page.getByLabel("Email Address").filter(shown).fill(homeClient.email);
  await button(page, "Email Me a Code").click();
  await expect.poll(() => codes().length, { timeout: 15_000 }).toBeGreaterThan(had);
  await page.getByLabel("Sign In Code").filter(shown).fill(codes().at(-1)!.text.match(/\b(\d{6})\b/)![1]);
  await page.waitForURL("**/dashboard");
}

test("client home: the client sees their project, messages the studio, the studio answers from the inbox and the client sees the reply", async ({ page, browser }) => {
  test.setTimeout(300_000);
  await signIn(page, people.pm.email);

  // The studio's side of the pages is not for clients, and the client pages send the studio back to its own.
  await page.goto("/portal");
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/messages");
  await expect(page).toHaveURL(/\/inbox\?type=message$/);

  // A project with a published presentation, shared with an invited client.
  await page.goto("/projects/new?start=scratch");
  const create = page.locator("form", { has: page.getByRole("button", { name: "Create Project" }) }).filter(shown);
  await create.getByLabel("Project Name").fill("Client Home Check");
  await create.getByRole("button", { name: "Create Project" }).click();
  await page.waitForURL(/\/projects\/[0-9a-f-]{36}$/);
  const projectUrl = page.url();
  const projectPath = new URL(projectUrl).pathname;
  await expect(page.getByRole("heading", { name: "Messages", exact: true }).filter(shown)).toBeVisible();
  await expect(text(page, /No messages yet/)).toBeVisible();

  await page.goto(`${projectUrl}/presentations`);
  await form(page, "New presentation").getByLabel("Title").fill("Welcome Home Presentation");
  await button(page, "Create Presentation").click();
  await page.waitForURL(/\/presentations\/[0-9a-f-]{36}$/);
  const builderUrl = page.url();
  const add = form(page, "Add a section");
  await add.getByLabel("What to Add").selectOption("note");
  await add.getByLabel("Heading").fill("Hello");
  await add.getByLabel("Note", { exact: true }).fill("Thank you for having us.");
  await add.getByRole("button", { name: "Add Section" }).click();
  await expect(text(page, "1. Hello")).toBeVisible();

  await page.goto(`${projectUrl}/presentations`);
  const invite = form(page, "Invite a client");
  await invite.getByLabel("Client Name").fill(homeClient.name);
  await invite.getByLabel("Email Address").fill(homeClient.email);
  await button(page, "Invite Client").click();
  await expect(text(page, "Client invited. They will be told when you publish.")).toBeVisible();
  await page.goto(builderUrl);
  await button(page, "Publish to Clients").click();
  await expect(text(page, "Published. 1 client was told.")).toBeVisible();

  // The client lands on their home after signing in, with a menu of their own.
  const clientContext = await browser.newContext();
  const client = await clientContext.newPage();
  await clientSignIn(client);
  for (const name of ["Home", "Messages", "Help", "Security"]) await expect(link(client, name)).toBeVisible();
  for (const name of ["Dashboard", "Presentations", "Projects", "Inbox"]) await expect(link(client, name)).toHaveCount(0);
  await expect(client.getByRole("heading", { name: "Client Home Check" }).filter(shown)).toBeVisible();

  await link(client, "Home").click();
  await client.waitForURL(/\/portal$/);
  await expect(link(client, "Home")).toHaveAttribute("aria-current", "page");
  await expect(client.getByRole("heading", { name: "Client Home Check" }).filter(shown)).toBeVisible();
  // Publishing moved the project on to the Presentation stage.
  await expect(text(client, "Step 4 of 7")).toBeVisible();
  await expect(client.getByRole("list", { name: "Project stages" }).filter(shown).locator("[aria-current=step]")).toContainText("Presentation");
  await expect(text(client, "Nothing needs you right now.")).toBeVisible();
  await expect(text(client, "Your designer is Parker Manager.")).toBeVisible();
  await expect(link(client, /Welcome Home Presentation/)).toHaveAttribute("href", /\/present\/view\/[0-9a-f-]{36}$/);
  // Trade information never reaches the client's home.
  const page1 = await client.locator("body").innerText();
  for (const word of ["Trade", "Margin", "Supplier"]) expect(page1).not.toContain(word);

  // The client writes to the studio. An empty message is caught first.
  const clientMessages = client.locator("#messages").filter(shown);
  await clientMessages.getByRole("button", { name: "Send Message" }).click();
  await expect(clientMessages.getByText("Write a message first")).toBeVisible();
  const question = "Could we see the dining chairs in a lighter oak?";
  await clientMessages.getByLabel("Your Message").fill(question);
  await clientMessages.getByRole("button", { name: "Send Message" }).click();
  await expect(clientMessages.getByRole("list", { name: "Messages" }).getByText(question)).toBeVisible();
  await expect(clientMessages.getByLabel("Your Message")).toHaveValue("");

  // The project's designer is emailed with a link to the project.
  const toStudio = () => mailTo(people.pm.email).filter((m) => m.subject === "New Message From Jordan Home: Client Home Check");
  await expect.poll(() => toStudio().length, { timeout: 15_000 }).toBe(1);
  expect(toStudio()[0].text).toContain(question);
  expect(toStudio()[0].text).toContain(`${projectPath}/messages`);

  // The studio sees it in the inbox, under its own filter, and opens the project's Messages tab from there.
  await page.goto("/inbox");
  await expect(link(page, /Message From Jordan Home/)).toBeVisible();
  const filters = page.getByRole("navigation", { name: "Filter by type" }).filter(shown);
  await filters.getByRole("link", { name: /^Messages/ }).click();
  await page.waitForURL(/\/inbox\?type=message$/);
  await link(page, /Message From Jordan Home/).first().click();
  await page.waitForURL((url) => url.pathname === `${projectPath}/messages`);
  const studioMessages = page.locator("#messages").filter(shown);
  await expect(studioMessages.getByText(question)).toBeVisible();
  await expect(studioMessages.getByText("1 new message")).toBeVisible();

  // The studio replies. The client is emailed and the message leaves the inbox.
  const reply = "Yes, I will add a lighter oak option to the presentation this week.";
  await studioMessages.getByLabel("Reply to the Client").fill(reply);
  await studioMessages.getByRole("button", { name: "Send Message" }).click();
  await expect(studioMessages.getByRole("list", { name: "Messages" }).getByText(reply)).toBeVisible();
  const toClient = () => mailTo(homeClient.email).filter((m) => m.subject === "New Message From E2E Studio");
  await expect.poll(() => toClient().length, { timeout: 15_000 }).toBe(1);
  expect(toClient()[0].text).toContain(reply);
  expect(toClient()[0].text).toMatch(/\/messages\?project=[0-9a-f-]{36}/);
  await page.goto("/inbox?type=message");
  await expect(link(page, /Message From Jordan Home/)).toHaveCount(0);

  // The client sees the reply, marked new until they have seen it.
  await link(client, "Messages").click();
  await client.waitForURL(/\/messages$/);
  await expect(link(client, "Messages")).toHaveAttribute("aria-current", "page");
  const thread = client.getByRole("list", { name: "Messages" }).filter(shown);
  await expect(thread.getByText(question)).toBeVisible();
  await expect(thread.getByText(reply)).toBeVisible();
  await expect(thread.getByText("New", { exact: true })).toHaveCount(1);
  await expect(async () => {
    await client.reload();
    await expect(client.getByRole("list", { name: "Messages" }).filter(shown).getByText("New", { exact: true })).toHaveCount(0);
  }).toPass({ timeout: 15_000 });

  // The help link on the client pages goes to the client's own article.
  await link(client, "Help for This Page").click();
  await client.waitForURL(/\/help\/client-home$/);
  await expect(client.getByRole("heading", { name: "Your Home Page and Messages" }).filter(shown)).toBeVisible();

  await clientContext.close();
});
