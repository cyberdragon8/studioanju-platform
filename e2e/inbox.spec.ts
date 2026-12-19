import { expect, test, type Page } from "@playwright/test";
import { people, signIn } from "./fixtures";

const shown = { visible: true } as const;
const form = (page: Page, name: string) => page.getByRole("form", { name }).filter(shown);
const text = (page: Page, value: string | RegExp) => page.getByText(value).filter(shown);
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" }).filter(shown);
// The bell in the side menu. Its name carries the count, such as "Notifications, 2 new".
const bell = (page: Page) => page.getByRole("complementary").getByRole("button", { name: /^Notifications/ });
const panel = (page: Page) => page.getByRole("dialog", { name: "Needs You" });
const comment = "Could the rug be a little warmer in tone?";

test("inbox: a client comment shows on the bell, in the panel, on the dashboard and in the inbox, and leaves once answered", async ({ page, browser }) => {
  test.setTimeout(300_000);
  await signIn(page, people.pm.email);

  // Start from nothing new, whatever earlier tests left behind.
  await bell(page).click();
  await expect(panel(page)).toBeVisible();
  await panel(page).getByRole("button", { name: "Mark All as Seen" }).click();
  await expect(bell(page)).toHaveAccessibleName("Notifications");
  await page.keyboard.press("Escape");
  await expect(panel(page)).toBeHidden();

  // A project with a published presentation of one note, shared by a one time link.
  await page.goto("/projects/new?start=scratch");
  const create = page.locator("form", { has: page.getByRole("button", { name: "Create Project" }) }).filter(shown);
  await create.getByLabel("Project Name").fill("Inbox Check");
  await create.getByRole("button", { name: "Create Project" }).click();
  await page.waitForURL(/\/projects\/[0-9a-f-]{36}$/);
  const projectUrl = page.url();

  await page.goto(`${projectUrl}/presentations`);
  await form(page, "New presentation").getByLabel("Title").fill("Inbox Presentation");
  await button(page, "Create Presentation").click();
  await page.waitForURL(/\/presentations\/[0-9a-f-]{36}$/);
  const builderUrl = page.url();
  const add = form(page, "Add a section");
  await add.getByLabel("What to Add").selectOption("note");
  await add.getByLabel("Heading").fill("Rug Direction");
  await add.getByLabel("Note", { exact: true }).fill("A wool rug in a warm neutral.");
  await add.getByRole("button", { name: "Add Section" }).click();
  await expect(text(page, "1. Rug Direction")).toBeVisible();
  await button(page, "Publish to Clients").click();
  await expect(button(page, "Withdraw From Clients")).toBeVisible();

  await form(page, "Make a one time link").getByLabel("Who Is It For").fill("Riley Guest");
  await button(page, "Make Link").click();
  const shareUrl = (await page.getByTestId("share-url").filter(shown).innerText()).trim();

  // The guest opens the link and comments on the note.
  const guestContext = await browser.newContext();
  const guest = await guestContext.newPage();
  await guest.goto(shareUrl);
  await button(guest, "Open Presentation").click();
  await guest.waitForURL(/\/present\/view\//);
  await button(guest, "Next").click();
  await expect(guest.getByRole("heading", { name: "Rug Direction" }).filter(shown)).toBeVisible();
  await guest.getByLabel("Add a Comment").filter(shown).fill(comment);
  await button(guest, "Send Comment").click();
  await expect(text(guest, comment)).toBeVisible();
  await guestContext.close();

  // The bell counts it, and the dashboard lists it under Needs You.
  await page.goto("/dashboard");
  await expect(bell(page)).toHaveAccessibleName(/^Notifications, [1-9]\d* new$/);
  await expect(page.getByTestId("inbox-count").filter(shown)).toHaveText(/^[1-9]\d*$/);
  const needsYou = page.getByRole("list", { name: "Needs you" }).filter(shown);
  await expect(needsYou.getByRole("link", { name: /Comment From Riley Guest/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Open Inbox/ }).filter(shown).first()).toHaveAttribute("href", "/inbox");

  // The panel shows the latest items, with the comment marked New, and links straight to the presentation.
  await bell(page).click();
  const latest = panel(page).getByRole("list", { name: "Latest items" });
  const item = latest.getByRole("link", { name: /Comment From Riley Guest/ });
  await expect(item).toBeVisible();
  await expect(item).toContainText(comment);
  await expect(item).toContainText("Inbox Check");
  await expect(item).toContainText("New");
  await expect(item).toHaveAttribute("href", new URL(builderUrl).pathname);

  // Mark All as Seen clears the count but keeps the item.
  await panel(page).getByRole("button", { name: "Mark All as Seen" }).click();
  await expect(bell(page)).toHaveAccessibleName("Notifications");
  await expect(page.getByTestId("inbox-count").filter(shown)).toHaveCount(0);
  await expect(item).toBeVisible();
  await expect(item).not.toContainText("New");
  await page.reload();
  await expect(bell(page)).toHaveAccessibleName("Notifications");

  // The Inbox opens on Needs You, where the unanswered comment waits.
  await bell(page).click();
  await panel(page).getByRole("link", { name: "Open Inbox" }).click();
  await page.waitForURL(/\/inbox$/);
  await expect(page.getByRole("heading", { level: 1 }).filter(shown)).toHaveText("Inbox");
  const tabs = page.getByRole("navigation", { name: "Inbox" }).filter(shown);
  await expect(tabs.getByRole("link", { name: /^Needs You/ })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("list", { name: "Waiting on You" }).filter(shown).getByRole("link", { name: /Comment From Riley Guest/ })).toBeVisible();

  // The Activity tab groups it under Today, and the type filters narrow the list.
  await tabs.getByRole("link", { name: /^Activity/ }).click();
  await page.waitForURL(/\/inbox\/activity$/);
  await expect(text(page, "Nothing new since you last marked the inbox as seen.")).toBeVisible();
  const today = page.getByRole("list", { name: "Today" }).filter(shown);
  await expect(today.getByRole("link", { name: /Comment From Riley Guest/ })).toBeVisible();
  const filters = page.getByRole("navigation", { name: "Filter by type" }).filter(shown);
  await filters.getByRole("link", { name: /^Comments/ }).click();
  await page.waitForURL(/\/inbox\/activity\?type=comment$/);
  await expect(filters.getByRole("link", { name: /^Comments/ })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("link", { name: /Comment From Riley Guest/ }).filter(shown)).toBeVisible();
  // An old filtered Inbox address lands on the same filter in Activity.
  await page.goto("/inbox?type=money");
  await page.waitForURL(/\/inbox\/activity\?type=money$/);
  await expect(page.getByRole("link", { name: /Comment From Riley Guest/ }).filter(shown)).toHaveCount(0);
  // Other tests add money items to the shared studio, so this view is not always empty.

  // Opening the item goes to the presentation. Replying there answers it, so it leaves the inbox.
  await page.goto("/inbox");
  await page.getByRole("link", { name: /Comment From Riley Guest/ }).filter(shown).first().click();
  await page.waitForURL(builderUrl);
  await button(page, "Reply").click();
  await page.getByLabel("Your Reply").filter(shown).fill("Yes, I will find a warmer one.");
  await button(page, "Send Reply").click();
  await expect(text(page, "Yes, I will find a warmer one.")).toBeVisible();
  await page.goto("/inbox");
  await expect(page.getByRole("link", { name: /Comment From Riley Guest/ }).filter(shown)).toHaveCount(0);
});

test("inbox: the bell sits in the phone top bar, and clients have no inbox", async ({ page, browser }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, people.pm.email);
  const topBar = page.getByRole("banner").filter(shown);
  const phoneBell = topBar.getByRole("button", { name: /^Notifications/ });
  await expect(phoneBell).toBeVisible();
  await expect(page.getByRole("complementary").filter(shown)).toHaveCount(0);
  await phoneBell.click();
  await expect(panel(page)).toBeVisible();
  await expect(panel(page).getByRole("link", { name: "Open Inbox" })).toBeVisible();
  await page.keyboard.press("Escape");
  await button(page, "Menu").click();
  // One Inbox in the menu, its number counting new items and unread email. Mail is no longer a menu item of its own.
  const menu = page.getByRole("dialog", { name: "Menu" });
  await expect(menu.getByRole("link", { name: /^Inbox/ })).toBeVisible();
  await expect(menu.getByRole("link", { name: /^Mail/ })).toHaveCount(0);

  const clientContext = await browser.newContext();
  const client = await clientContext.newPage();
  await signIn(client, people.client.email);
  await expect(client.getByRole("button", { name: /^Notifications/ }).filter(shown)).toHaveCount(0);
  await expect(client.getByRole("link", { name: "Inbox", exact: true }).filter(shown)).toHaveCount(0);
  await client.goto("/inbox");
  await expect(client).toHaveURL(/\/dashboard$/);
  await clientContext.close();
});
