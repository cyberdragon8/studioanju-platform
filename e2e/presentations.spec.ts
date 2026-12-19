import { existsSync, readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { smsCaptureFile } from "../playwright.config";
import { mailTo, people, signIn } from "./fixtures";

const shown = { visible: true } as const;
const form = (page: Page, name: string) => page.getByRole("form", { name }).filter(shown);
const text = (page: Page, value: string | RegExp) => page.getByText(value).filter(shown);
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" }).filter(shown);
const client = { name: "Priya Client", email: "e2e-invited-client@studioanju.test" };

async function clientSignIn(page: Page) {
  const before = mailTo(client.email).length;
  await page.goto("/sign-in");
  await page.getByLabel("Email Address").filter(shown).fill(client.email);
  await button(page, "Email Me a Code").click();
  const mails = async () => mailTo(client.email).filter((m) => m.subject.includes("Sign In Code")).length;
  const had = mailTo(client.email).slice(0, before).filter((m) => m.subject.includes("Sign In Code")).length;
  await expect.poll(mails, { timeout: 15_000 }).toBeGreaterThan(had);
  const code = mailTo(client.email).filter((m) => m.subject.includes("Sign In Code")).at(-1)!.text.match(/\b(\d{6})\b/)![1];
  await page.getByLabel("Sign In Code").filter(shown).fill(code);
  await page.waitForURL("**/dashboard");
}

test("presentations: build, invite, publish, client comments and approves, one time links, and what clients can never see", async ({ page, browser }) => {
  test.setTimeout(420_000);
  await signIn(page, people.pm.email);

  // A supplier at 40% off with one product, on a project with one room and one selected item.
  await page.goto("/suppliers/new");
  await form(page, "Supplier details").getByLabel("Supplier Name").fill("Hidden Trade Supplier");
  await form(page, "Supplier details").getByLabel("Trade Discount Off Retail (%)").fill("40");
  await button(page, "Add Supplier").click();
  await page.waitForURL(/\/suppliers\/[0-9a-f-]{36}$/);
  await page.goto(`/catalogue/new?supplier=${page.url().split("/").pop()}`);
  await form(page, "Product details").getByLabel("Product Name").fill("Presentation Armchair");
  await form(page, "Product details").getByLabel("Retail Price (AUD)").fill("3300");
  await button(page, "Add Product").click();
  await page.waitForURL(/\/catalogue\/[0-9a-f-]{36}$/);

  await page.goto("/projects/new?start=scratch");
  const create = page.locator("form", { has: page.getByRole("button", { name: "Create Project" }) }).filter(shown);
  await create.getByLabel("Project Name").fill("Presentation Check");
  await create.getByRole("button", { name: "Create Project" }).click();
  await page.waitForURL(/\/projects\/[0-9a-f-]{36}$/);
  const projectUrl = page.url();
  // Rooms are added on the project's Rooms tab.
  await page.goto(`${projectUrl}/rooms`);
  await button(page, "Add a Room").click();
  await form(page, "Add room").getByLabel("Room Name").fill("Living Room");
  await form(page, "Add room").getByRole("button", { name: "Add Room" }).click();
  await expect(button(page, "Edit Living Room")).toBeVisible();

  await page.goto(`${projectUrl}/schedule`);
  await button(page, "Add an item to Living Room").click();
  await form(page, "Add item").getByLabel("What Is Needed").fill("Armchair");
  await form(page, "Add item").getByLabel("Quantity").fill("2");
  await form(page, "Add item").getByRole("button", { name: "Add Item" }).click();
  await button(page, "0 Options").click();
  const search = page.getByRole("search", { name: "Search the catalogue" }).filter(shown);
  await search.getByLabel("Add a Product From the Catalogue").fill("armchair");
  await search.getByRole("button", { name: "Search" }).click();
  await button(page, "Add Presentation Armchair as an option").click();
  await button(page, "Select Presentation Armchair").click();
  await expect(page.locator("dl > div", { hasText: "Selected So Far" }).locator("dd").filter(shown).first()).toHaveText("$6,600");

  // Build the presentation.
  await page.goto(`${projectUrl}/presentations`);
  await button(page, "Create Presentation").click();
  await expect(text(page, "Give the presentation a title")).toBeVisible();
  await form(page, "New presentation").getByLabel("Title").fill("Concept Presentation");
  await form(page, "New presentation").getByLabel("Opening Message").fill("Here is the direction for your living room.");
  await button(page, "Create Presentation").click();
  await page.waitForURL(/\/presentations\/[0-9a-f-]{36}$/);
  const builderUrl = page.url();
  const presentationId = builderUrl.split("/").pop()!;

  await button(page, "Publish to Clients").click();
  await expect(text(page, "Add at least one section before publishing.")).toBeVisible();
  await form(page, "Make a one time link").getByLabel("Who Is It For").fill("Sam Partner");
  await expect(button(page, "Make Link")).toBeDisabled();

  const add = form(page, "Add a section");
  await add.getByLabel("What to Add").selectOption("items");
  await add.getByRole("button", { name: "Add Section" }).click();
  await expect(text(page, "Choose which room's items to show")).toBeVisible();
  await add.getByLabel("Room", { exact: true }).selectOption({ label: "Living Room" });
  await add.getByRole("button", { name: "Add Section" }).click();
  await expect(text(page, "1. Living Room: Furniture and Finishes")).toBeVisible();
  await add.getByLabel("What to Add").selectOption("note");
  await add.getByRole("button", { name: "Add Section" }).click();
  await expect(text(page, "Give the note a heading")).toBeVisible();
  await add.getByLabel("Heading").fill("Welcome");
  await add.getByLabel("Note", { exact: true }).fill("Thank you for having us.");
  await add.getByRole("button", { name: "Add Section" }).click();
  await expect(text(page, "2. Welcome")).toBeVisible();
  await button(page, "Move Welcome up").click();
  await expect(text(page, "1. Welcome")).toBeVisible();

  // Invite the client, with validation. Nothing is sent until publishing.
  await page.goto(`${projectUrl}/presentations`);
  const invite = form(page, "Invite a client");
  await invite.getByLabel("Email Address").fill("nope");
  await invite.getByLabel("Mobile for Texts").fill("12345");
  await button(page, "Invite Client").click();
  await expect(text(page, "Enter the client's name")).toBeVisible();
  await expect(text(page, "Enter an email address like name@example.com")).toBeVisible();
  await expect(text(page, "Enter an Australian mobile like 0412 345 678")).toBeVisible();
  // A landline cannot be sent a text, so it is refused here too.
  await invite.getByLabel("Mobile for Texts").fill("07 5550 1234");
  await invite.getByLabel("Email Address").click();
  await expect(text(page, "Enter an Australian mobile like 0412 345 678")).toBeVisible();
  await invite.getByLabel("Client Name").fill(client.name);
  await invite.getByLabel("Email Address").fill(people.pmDesigner.email);
  await invite.getByLabel("Mobile for Texts").fill("0412 345 678");
  await button(page, "Invite Client").click();
  await expect(text(page, "That email belongs to someone on your team.")).toBeVisible();
  await invite.getByLabel("Email Address").fill(client.email);
  await button(page, "Invite Client").click();
  await expect(text(page, "Client invited. They will be told when you publish.")).toBeVisible();
  expect(mailTo(client.email)).toEqual([]);

  await page.goto(builderUrl);
  await button(page, "Publish to Clients").click();
  await expect(text(page, "Published. 1 client was told.")).toBeVisible();
  const notice = mailTo(client.email).at(-1)!;
  expect(notice.subject).toBe("Your Presentation Is Ready: Concept Presentation");
  expect(notice.text).toContain("/sign-in");
  expect(existsSync(smsCaptureFile) && readFileSync(smsCaptureFile, "utf8")).toContain('"to":"+61412345678"');

  // The client signs in and sees only their presentations.
  const clientContext = await browser.newContext();
  const clientPage = await clientContext.newPage();
  await clientSignIn(clientPage);
  await expect(clientPage.getByRole("link", { name: "Projects", exact: true }).filter(shown)).toHaveCount(0);
  await clientPage.getByRole("link", { name: "Home", exact: true }).filter(shown).click();
  // The dashboard a client lands on shows the same home, and stays in the page hidden once Home opens. Wait for
  // Home itself, so the press lands on its link and not on the one that is about to be hidden.
  await clientPage.waitForURL("**/portal");
  await clientPage.getByRole("link", { name: /Concept Presentation/ }).filter(shown).click();
  await clientPage.waitForURL(/\/present\/view\//);
  await expect(clientPage.getByRole("heading", { level: 1 }).filter(shown)).toHaveText("Concept Presentation");
  await expect(text(clientPage, "Prepared for Priya Client.")).toBeVisible();
  await expect(text(clientPage, "Preview")).toHaveCount(0);

  await button(clientPage, "Next").click();
  await expect(clientPage.getByRole("heading", { name: "Welcome" }).filter(shown)).toBeVisible();
  await expect(button(clientPage, /^Approve/)).toHaveCount(0);
  await clientPage.keyboard.press("ArrowRight");
  await expect(clientPage.getByRole("heading", { name: "Living Room: Furniture and Finishes" }).filter(shown)).toBeVisible();
  await expect(text(clientPage, "Presentation Armchair, quantity 2")).toBeVisible();
  await expect(text(clientPage, "$6,600")).toHaveCount(2);

  // Trade information never reaches the client's page.
  // Checked in the raw page (which includes the data sent to the browser), not just the visible text.
  const html = await clientPage.content();
  for (const secret of ["Hidden Trade Supplier", "1,980", "3,960", "198000", "396000", "costCents", "marginExGst", "supplierName", "supplierId", "tradeCents"]) expect(html, secret).not.toContain(secret);
  const visible = await clientPage.locator("body").innerText();
  for (const word of ["margin", "Margin", "Costs You", "trade", "Trade", "discount"]) expect(visible, word).not.toContain(word);

  // Comment and approve one item.
  await button(clientPage, "Send Comment").click();
  await expect(text(clientPage, "Write a comment first")).toBeVisible();
  await clientPage.getByLabel("Add a Comment").filter(shown).fill("Could we see this in a darker fabric?");
  await button(clientPage, "Send Comment").click();
  await expect(text(clientPage, "Could we see this in a darker fabric?")).toBeVisible();
  await button(clientPage, "Approve Armchair").click();
  await expect(text(clientPage, /Approved by Priya Client/)).toBeVisible();
  await button(clientPage, "Ask for changes to Living Room: Furniture and Finishes").click();
  await clientPage.getByLabel("What Would You Like Changed?").filter(shown).fill("Happy with the chairs, need a rug option.");
  await button(clientPage, "Send to Designer").click();
  await expect(text(clientPage, /Declined by Priya Client/)).toBeVisible();

  // The designer is told, sees it all on the presentation, and the approved item is locked.
  await expect.poll(() => mailTo(people.pm.email).filter((m) => m.subject.includes("Priya Client")).length, { timeout: 15_000 }).toBe(3);
  expect(mailTo(people.pm.email).some((m) => m.subject === "Priya Client approved Armchair in Living Room: Furniture and Finishes: Concept Presentation")).toBe(true);
  await page.reload();
  await expect(text(page, "Armchair in Living Room: Furniture and Finishes:")).toBeVisible();
  await expect(text(page, "Happy with the chairs, need a rug option.")).toBeVisible();
  await expect(text(page, /Priya Client left a comment/)).toBeVisible();
  await button(page, "Reply").click();
  await page.getByLabel("Your Reply").filter(shown).fill("Yes, I will add a charcoal option.");
  await button(page, "Send Reply").click();
  await expect(text(page, "Yes, I will add a charcoal option.")).toBeVisible();
  await page.goto(`${projectUrl}/schedule`);
  await button(page, "1 Option").click();
  await expect(text(page, "Selected and Locked")).toBeVisible();
  // The screen is kept in the address, so a refresh opens the same screen.
  await expect(clientPage).toHaveURL(/[?&]s=3(&|$)/);
  await clientPage.reload();
  await expect(clientPage.getByRole("heading", { name: "Living Room: Furniture and Finishes" }).filter(shown)).toBeVisible();
  await expect(text(clientPage, "Yes, I will add a charcoal option.")).toBeVisible();

  // One time link: shown once, works once, can be cancelled.
  await page.goto(builderUrl);
  const linkForm = form(page, "Make a one time link");
  await button(page, "Make Link").click();
  await expect(text(page, "Enter who this link is for")).toBeVisible();
  await linkForm.getByLabel("Who Is It For").fill("Sam Partner");
  await button(page, "Make Link").click();
  const shareUrl = (await page.getByTestId("share-url").filter(shown).innerText()).trim();
  expect(shareUrl).toMatch(/\/present\/[A-Za-z0-9_-]{43}$/);
  await page.reload();
  await expect(page.getByTestId("share-url")).toHaveCount(0);
  await expect(text(page, /Sam Partner, Ready to use/)).toBeVisible();

  const guestContext = await browser.newContext();
  const guest = await guestContext.newPage();
  // Loading the page does not use the link. Pressing the button does.
  await guest.goto(shareUrl);
  await guest.reload();
  await button(guest, "Open Presentation").click();
  await guest.waitForURL(/\/present\/view\//);
  await expect(text(guest, "Prepared for Sam Partner.")).toBeVisible();
  for (const path of ["/dashboard", "/projects", new URL(projectUrl).pathname]) {
    await guest.goto(path);
    await expect(guest).toHaveURL(/\/sign-in$/);
  }
  await guest.goto(`/present/view/${presentationId}`);
  await expect(text(guest, "Prepared for Sam Partner.")).toBeVisible();

  const second = await (await browser.newContext()).newPage();
  await second.goto(shareUrl);
  await button(second, "Open Presentation").click();
  await expect(text(second, "This link has already been opened.")).toBeVisible();
  await second.goto(`/present/view/${presentationId}`);
  await expect(text(second, "This Presentation Is Not Available")).toBeVisible();
  await second.goto(shareUrl.replace(/.{6}$/, "AAAAAA"));
  await button(second, "Open Presentation").click();
  await expect(text(second, "This link is not valid.")).toBeVisible();

  await page.reload();
  await expect(text(page, /Sam Partner, Opened/)).toBeVisible();
  await button(page, "Cancel link for Sam Partner").click();
  await expect(text(page, /Anyone viewing through this link loses access straight away/)).toBeVisible();
  await button(page, "Confirm Cancel Link").click();
  await expect(text(page, "Link cancelled")).toBeVisible();
  await guest.reload();
  await expect(text(guest, "This Presentation Is Not Available")).toBeVisible();

  // Withdrawing hides it from the client straight away.
  await button(page, "Withdraw From Clients").click();
  await expect(text(page, "Withdrawn. Clients can no longer open it.")).toBeVisible();
  await clientPage.reload();
  await expect(text(clientPage, "This Presentation Is Not Available")).toBeVisible();
  await clientPage.goto("/portal");
  await expect(text(clientPage, "Nothing has been shared with you yet.")).toBeVisible();
  await clientPage.goto(new URL(projectUrl).pathname);
  await expect(clientPage).toHaveURL(/\/dashboard$/);

  await clientContext.close();
  await guestContext.close();
});

test("presentations: confirm before removing, approvals tied to what was shown, closing summary, contents and place in the address", async ({ page, browser }) => {
  test.setTimeout(420_000);
  await signIn(page, people.pm.email);

  // A supplier with two side tables, and a discount rule that asks before it is removed.
  await page.goto("/suppliers/new");
  await form(page, "Supplier details").getByLabel("Supplier Name").fill("Snapshot Supplier");
  await form(page, "Supplier details").getByLabel("Trade Discount Off Retail (%)").fill("30");
  await button(page, "Add Supplier").click();
  await page.waitForURL(/\/suppliers\/[0-9a-f-]{36}$/);
  const supplierUrl = page.url();
  const supplierId = supplierUrl.split("/").pop()!;
  const rule = form(page, "Add a discount rule");
  await rule.getByLabel("Applies To").selectOption("brand");
  await rule.getByLabel("Brand or Category Name").fill("Snapshotbrand");
  await rule.getByLabel("Discount (%)").fill("10");
  await rule.getByRole("button", { name: "Add Rule" }).click();
  const snapshotRule = page.getByRole("table", { name: "Trade discount rules" }).filter(shown).getByRole("cell", { name: "Snapshotbrand", exact: true });
  await expect(snapshotRule).toBeVisible();
  await button(page, "Remove rule for Brand: Snapshotbrand").click();
  await expect(text(page, /Removing this rule puts these products back on the standard/)).toBeVisible();
  await button(page, "Keep").click();
  await expect(snapshotRule).toBeVisible();
  await button(page, "Remove rule for Brand: Snapshotbrand").click();
  await button(page, "Confirm Remove").click();
  await expect(text(page, "Discount rule removed")).toBeVisible();
  await expect(snapshotRule).toHaveCount(0);

  for (const [name, price] of [["Oak Side Table", "400"], ["Walnut Side Table", "650"]]) {
    await page.goto(`/catalogue/new?supplier=${supplierId}`);
    await form(page, "Product details").getByLabel("Product Name").fill(name);
    await form(page, "Product details").getByLabel("Retail Price (AUD)").fill(price);
    await button(page, "Add Product").click();
    await page.waitForURL(/\/catalogue\/[0-9a-f-]{36}$/);
  }

  await page.goto("/projects/new?start=scratch");
  const create = page.locator("form", { has: page.getByRole("button", { name: "Create Project" }) }).filter(shown);
  await create.getByLabel("Project Name").fill("Snapshot Check");
  await create.getByRole("button", { name: "Create Project" }).click();
  await page.waitForURL(/\/projects\/[0-9a-f-]{36}$/);
  const projectUrl = page.url();
  // Rooms are added on the project's Rooms tab.
  await page.goto(`${projectUrl}/rooms`);
  await button(page, "Add a Room").click();
  await form(page, "Add room").getByLabel("Room Name").fill("Dining Room");
  await form(page, "Add room").getByRole("button", { name: "Add Room" }).click();
  await expect(button(page, "Edit Dining Room")).toBeVisible();

  // Both tables as options, the oak one selected. Removing an option asks first.
  await page.goto(`${projectUrl}/schedule`);
  await button(page, "Add an item to Dining Room").click();
  await form(page, "Add item").getByLabel("What Is Needed").fill("Side Table");
  await form(page, "Add item").getByLabel("Quantity").fill("1");
  await form(page, "Add item").getByRole("button", { name: "Add Item" }).click();
  await button(page, "0 Options").click();
  const search = page.getByRole("search", { name: "Search the catalogue" }).filter(shown);
  for (const name of ["Oak Side Table", "Walnut Side Table"]) {
    await search.getByLabel("Add a Product From the Catalogue").fill("side table");
    await search.getByRole("button", { name: "Search" }).click();
    await button(page, `Add ${name} as an option`).click();
    await expect(button(page, `Remove option ${name}`)).toBeVisible();
  }
  await button(page, "Select Oak Side Table").click();
  await expect(button(page, "Select Oak Side Table")).toHaveCount(0);
  await button(page, "Remove option Walnut Side Table").click();
  await expect(text(page, "Walnut Side Table comes off the options for Side Table.")).toBeVisible();
  await button(page, "Keep").click();
  await expect(button(page, "Select Walnut Side Table")).toBeVisible();

  // A client to remove later, then the presentation: a moodboard, the dining room and two notes.
  await page.goto(`${projectUrl}/presentations`);
  const invite = form(page, "Invite a client");
  await invite.getByLabel("Client Name").fill("Morgan Example");
  await invite.getByLabel("Email Address").fill("e2e-snapshot-client@studioanju.test");
  await button(page, "Invite Client").click();
  await expect(text(page, "Client invited. They will be told when you publish.")).toBeVisible();
  await form(page, "New presentation").getByLabel("Title").fill("Snapshot Presentation");
  await button(page, "Create Presentation").click();
  await page.waitForURL(/\/presentations\/[0-9a-f-]{36}$/);
  const builderUrl = page.url();

  const add = form(page, "Add a section");
  await add.getByLabel("What to Add").selectOption("moodboard");
  await add.getByRole("button", { name: "Add Section" }).click();
  await expect(text(page, "1. Style and Moodboard")).toBeVisible();
  await add.getByLabel("What to Add").selectOption("items");
  await add.getByLabel("Room", { exact: true }).selectOption({ label: "Dining Room" });
  await add.getByRole("button", { name: "Add Section" }).click();
  await expect(text(page, "2. Dining Room: Furniture and Finishes")).toBeVisible();
  for (const heading of ["Welcome Note", "Spare Note"]) {
    await add.getByLabel("What to Add").selectOption("note");
    await add.getByLabel("Heading").fill(heading);
    await add.getByLabel("Note", { exact: true }).fill("A few words from the studio.");
    await add.getByRole("button", { name: "Add Section" }).click();
    await expect(text(page, new RegExp(`\\d\\. ${heading}$`))).toBeVisible();
  }

  // Removing a section asks first and says what would be lost.
  await button(page, "Remove Spare Note").click();
  await expect(text(page, "No comments or decisions will be lost.")).toBeVisible();
  await button(page, "Keep").click();
  await expect(text(page, "4. Spare Note")).toBeVisible();
  await button(page, "Remove Spare Note").click();
  await button(page, "Confirm Remove").click();
  await expect(text(page, "Section removed")).toBeVisible();
  await expect(text(page, "4. Spare Note")).toHaveCount(0);

  await button(page, "Publish to Clients").click();
  await expect(text(page, /^Published/)).toBeVisible();
  await form(page, "Make a one time link").getByLabel("Who Is It For").fill("Taylor Guest");
  await button(page, "Make Link").click();
  const shareUrl = (await page.getByTestId("share-url").filter(shown).innerText()).trim();

  const guestContext = await browser.newContext();
  const guest = await guestContext.newPage();
  await guest.goto(shareUrl);
  await button(guest, "Open Presentation").click();
  await guest.waitForURL(/\/present\/view\//);
  await expect(guest).toHaveURL(/[?&]s=1(&|$)/);

  // Contents jumps straight to a screen, and the place is kept in the address across a refresh.
  await button(guest, "Contents").click();
  const contents = guest.getByRole("dialog", { name: "Contents" });
  await expect(contents).toBeVisible();
  await contents.getByRole("button", { name: "Go to Dining Room: Furniture and Finishes" }).click();
  await expect(contents).toHaveCount(0);
  const dining = guest.getByRole("heading", { name: "Dining Room: Furniture and Finishes" }).filter(shown);
  await expect(dining).toBeVisible();
  await expect(guest).toHaveURL(/[?&]s=3(&|$)/);
  await guest.reload();
  await expect(dining).toBeVisible();
  await button(guest, "Back").click();
  await expect(guest.getByRole("heading", { name: "Style and Moodboard" }).filter(shown)).toBeVisible();
  await expect(guest).toHaveURL(/[?&]s=2(&|$)/);
  await guest.keyboard.press("ArrowRight");
  await expect(dining).toBeVisible();

  // Tapping an item opens its details, with the price and the approve button.
  await button(guest, "View details for Side Table").click();
  const sheet = guest.getByRole("dialog", { name: "Side Table" });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByText("Oak Side Table")).toBeVisible();
  await expect(sheet.getByText("$400").first()).toBeVisible();
  await sheet.getByRole("button", { name: "Approve Side Table" }).click();
  await expect(sheet.getByText(/Approved by Taylor Guest/)).toBeVisible();
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(sheet).toHaveCount(0);

  // A comment on the note, so removing it would say what is lost.
  await button(guest, "Contents").click();
  await guest.getByRole("dialog", { name: "Contents" }).getByRole("button", { name: "Go to Welcome Note" }).click();
  await guest.getByLabel("Add a Comment").filter(shown).fill("Lovely start.");
  await button(guest, "Send Comment").click();
  await expect(text(guest, "Lovely start.")).toBeVisible();
  await page.goto(builderUrl);
  await button(page, "Remove Welcome Note").click();
  await expect(text(page, "This also deletes 1 comment on this section. They cannot be brought back.")).toBeVisible();
  await button(page, "Keep").click();

  // The designer swaps the approved table. The approval is flagged with what changed, for both sides.
  await page.goto(`${projectUrl}/schedule`);
  await button(page, "2 Options").click();
  await button(page, "Unlock").click();
  await expect(text(page, "Unlocked")).toBeVisible();
  await button(page, "Select Walnut Side Table").click();
  // The client approved the oak table, so the designer is asked about a variation before it changes.
  await expect(text(page, "This item was approved. Raise a Variation?")).toBeVisible();
  await expect(page.getByRole("link", { name: "Raise a Variation" }).filter(shown)).toHaveAttribute("href", /\/variations\/new\?slot=[0-9a-f-]{36}&to=[0-9a-f-]{36}$/);
  await button(page, "Change Without a Variation").click();
  await expect(button(page, "Select Oak Side Table")).toBeVisible();
  await page.goto(builderUrl);
  await expect(text(page, "Changed Since Approval")).toBeVisible();
  await expect(text(page, "Approved Oak Side Table at $400. Now Walnut Side Table at $650.")).toBeVisible();

  await guest.goto(new URL(guest.url()).pathname + "?s=3");
  await expect(dining).toBeVisible();
  await expect(text(guest, "Changed Since Approval")).toBeVisible();
  await expect(text(guest, "You approved Oak Side Table at $400. It is now Walnut Side Table at $650.")).toBeVisible();
  await expect(button(guest, "Approve Side Table")).toBeEnabled();

  // The closing summary: what is approved, asked about and waiting, with links to each waiting screen.
  await button(guest, "Next").click();
  await button(guest, "Next").click();
  await expect(guest.getByRole("heading", { name: "Where Things Stand" }).filter(shown)).toBeVisible();
  await expect(guest).toHaveURL(/[?&]s=5(&|$)/);
  await expect(button(guest, "Next")).toBeDisabled();
  const stat = (label: string) => guest.locator("dl > div", { has: guest.getByText(label, { exact: true }) }).locator("dd").filter(shown).first();
  await expect(stat("Approved")).toHaveText("0");
  await expect(stat("Changes Asked For")).toHaveText("0");
  await expect(stat("Waiting")).toHaveText("2");
  const waiting = guest.getByRole("region", { name: "Still waiting for a decision" });
  await expect(waiting.getByText("Changed Since Approval")).toBeVisible();
  await waiting.getByRole("link", { name: "Style and Moodboard" }).click();
  await expect(guest.getByRole("heading", { name: "Style and Moodboard" }).filter(shown)).toBeVisible();
  await expect(guest).toHaveURL(/[?&]s=2(&|$)/);
  await button(guest, "Contents").click();
  await guest.getByRole("dialog", { name: "Contents" }).getByRole("button", { name: "Go to Summary" }).click();

  // Approve Everything Shown asks first, then approves both, and the flag clears.
  await button(guest, "Approve Everything Shown").click();
  await expect(text(guest, /This approves all 2 things listed above, exactly as shown/)).toBeVisible();
  await button(guest, "Not Yet").click();
  await button(guest, "Approve Everything Shown").click();
  await button(guest, "Confirm Approve Everything").click();
  await expect(text(guest, "Approved 2 things. Thank you.")).toBeVisible();
  await expect(text(guest, /Everything has a decision/)).toBeVisible();
  await expect(stat("Approved")).toHaveText("2");
  await expect(stat("Waiting")).toHaveText("0");

  await page.reload();
  await expect(text(page, "Side Table in Dining Room: Furniture and Finishes:")).toBeVisible();
  await expect(text(page, "Changed Since Approval")).toHaveCount(0);

  // Removing a client's access asks first.
  await page.goto(`${projectUrl}/presentations`);
  await button(page, "Remove Morgan Example").click();
  await expect(text(page, "Morgan Example will no longer be able to open this project's presentations. Their comments and decisions are kept.")).toBeVisible();
  await button(page, "Confirm Remove Access").click();
  await expect(text(page, "Access removed")).toBeVisible();
  await expect(text(page, "No clients invited to this project yet.")).toBeVisible();

  await guestContext.close();
});
