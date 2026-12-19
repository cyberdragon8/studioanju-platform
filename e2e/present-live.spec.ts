import { expect, test, type Page } from "@playwright/test";
import { people, signIn } from "./fixtures";

const shown = { visible: true } as const;
const form = (page: Page, name: string) => page.getByRole("form", { name }).filter(shown);
const text = (page: Page, value: string | RegExp) => page.getByText(value).filter(shown);
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" }).filter(shown);
const heading = (page: Page, name: string) => page.getByRole("heading", { name }).filter(shown);

test("present live: the designer presents, a client joins by code and follows, and their approval lands on the presenter's screen", async ({ page, browser }) => {
  test.setTimeout(300_000);
  await signIn(page, people.pm.email);

  // A project with a short published presentation: the opening screen, a note, a moodboard, then the summary.
  await page.goto("/projects/new?start=scratch");
  const create = page.locator("form", { has: page.getByRole("button", { name: "Create Project" }) }).filter(shown);
  await create.getByLabel("Project Name").fill("Live Presenting Check");
  await create.getByRole("button", { name: "Create Project" }).click();
  await page.waitForURL(/\/projects\/[0-9a-f-]{36}$/);
  const projectUrl = page.url();

  await page.goto(`${projectUrl}/presentations`);
  await form(page, "New presentation").getByLabel("Title").fill("Live Concept");
  await button(page, "Create Presentation").click();
  await page.waitForURL(/\/presentations\/[0-9a-f-]{36}$/);
  const builderUrl = page.url();

  // Present Live only appears once the presentation is published.
  await expect(button(page, "Present Live")).toHaveCount(0);
  const add = form(page, "Add a section");
  await add.getByLabel("What to Add").selectOption("note");
  await add.getByLabel("Heading").fill("Welcome Note");
  await add.getByLabel("Note", { exact: true }).fill("Thank you for coming in.");
  await add.getByRole("button", { name: "Add Section" }).click();
  await expect(text(page, "1. Welcome Note")).toBeVisible();
  await add.getByLabel("What to Add").selectOption("moodboard");
  await add.getByRole("button", { name: "Add Section" }).click();
  await expect(text(page, "2. Style and Moodboard")).toBeVisible();
  await button(page, "Publish to Clients").click();
  await expect(text(page, /^Published/)).toBeVisible();

  // The client holds a one time link for this presentation on their phone.
  await form(page, "Make a one time link").getByLabel("Who Is It For").fill("Riley Guest");
  await button(page, "Make Link").click();
  const shareUrl = (await page.getByTestId("share-url").filter(shown).innerText()).trim();
  const clientContext = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const client = await clientContext.newPage();
  await client.goto(shareUrl);
  await button(client, "Open Presentation").click();
  await client.waitForURL(/\/present\/view\//);

  // The designer starts presenting. The join code is shown large, with no one following yet.
  await button(page, "Present Live").click();
  await page.waitForURL(/\/present\/live\/[0-9a-f-]{36}$/);
  const liveUrl = page.url();
  await expect(text(page, "Presenting Live")).toBeVisible();
  await expect(page.getByTestId("live-followers")).toHaveText("No one following yet");
  const code = (await page.getByTestId("live-code").filter(shown).innerText()).replace(/\s/g, "");
  expect(code).toMatch(/^\d{6}$/);
  await expect(heading(page, "Live Concept")).toBeVisible();

  // Someone with no access cannot join with the code alone, and a wrong code says so.
  const strangerContext = await browser.newContext();
  const stranger = await strangerContext.newPage();
  await stranger.goto("/present/live");
  await stranger.getByLabel("Join Code").filter(shown).fill("12345");
  await button(stranger, "Join").click();
  await expect(text(stranger, "Enter the 6 digit code shown on your designer's screen.")).toBeVisible();
  await stranger.getByLabel("Join Code").filter(shown).fill(code);
  await button(stranger, "Join").click();
  await expect(text(stranger, /You do not have access to this presentation yet/)).toBeVisible();
  await stranger.goto(liveUrl);
  await expect(heading(stranger, "This Presentation Is Not Available")).toBeVisible();
  await strangerContext.close();

  // The client joins by code and follows.
  await client.goto("/present/live");
  await client.getByLabel("Join Code").filter(shown).fill(`${code.slice(0, 3)} ${code.slice(3)}`);
  await button(client, "Join").click();
  await client.waitForURL(liveUrl);
  await expect(text(client, "Following the Presenter")).toBeVisible();
  await expect(heading(client, "Live Concept")).toBeVisible();
  // The client never sees the presenter's controls.
  await expect(text(client, "Presenting Live")).toHaveCount(0);
  await expect(button(client, "End Session")).toHaveCount(0);
  await expect(page.getByTestId("live-followers")).toHaveText("1 following", { timeout: 20_000 });

  // The presenter moves and the client's phone follows.
  await button(page, "Hide").click();
  await button(page, "Next").click();
  await expect(heading(page, "Welcome Note")).toBeVisible();
  await expect(heading(client, "Welcome Note")).toBeVisible({ timeout: 10_000 });
  await button(page, "Next").click();
  await expect(heading(client, "Style and Moodboard")).toBeVisible({ timeout: 10_000 });

  // Looking around stops following until Follow Again.
  await button(client, "Look Around").click();
  await expect(text(client, "Looking Around")).toBeVisible();
  await button(page, "Back").click();
  await expect(heading(page, "Welcome Note")).toBeVisible();
  // Give the client's phone time to have polled at least twice, then check it stayed put.
  await client.waitForTimeout(2_500);
  await expect(heading(client, "Style and Moodboard")).toBeVisible();
  await button(client, "Follow Again").click();
  await expect(text(client, "Following the Presenter")).toBeVisible();
  await expect(heading(client, "Welcome Note")).toBeVisible({ timeout: 10_000 });

  // Moving on the phone also switches to looking around.
  await button(client, "Next").click();
  await expect(text(client, "Looking Around")).toBeVisible();
  await expect(heading(client, "Style and Moodboard")).toBeVisible();
  await button(client, "Follow Again").click();
  await button(page, "Next").click();
  await expect(heading(client, "Style and Moodboard")).toBeVisible({ timeout: 10_000 });

  // The client approves. The presenter sees a message and the decision without reloading.
  await expect(button(page, /^Approve/)).toHaveCount(0);
  await button(client, "Approve Style and Moodboard").click();
  await expect(text(client, /Approved by Riley Guest/)).toBeVisible();
  await expect(text(page, "Riley Guest approved Style and Moodboard")).toBeVisible({ timeout: 15_000 });
  await expect(text(page, /Approved by Riley Guest/)).toBeVisible({ timeout: 15_000 });

  // Ending the session takes the designer back to the builder, and tells the client.
  await button(page, "End Session").click();
  await page.waitForURL(builderUrl);
  await expect(text(client, /The live session has ended/)).toBeVisible({ timeout: 15_000 });
  await expect(button(client, "Follow Again")).toHaveCount(0);
  await expect(button(client, "Look Around")).toHaveCount(0);
  await client.reload();
  await expect(heading(client, "This Live Session Has Ended")).toBeVisible();

  // The old code no longer finds anything.
  await client.goto(`/present/live?code=${code}`);
  await expect(text(client, /No live presentation has that code/)).toBeVisible();

  await clientContext.close();
});
