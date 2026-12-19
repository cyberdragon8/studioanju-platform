import { expect, test, type Page } from "@playwright/test";
import { config } from "dotenv";
import { and, eq, isNotNull } from "drizzle-orm";
import { db } from "../lib/db";
import { products } from "../lib/db/schema";
import { people, signIn } from "./fixtures";

config({ path: ".env.local" });

const shown = { visible: true } as const;
const text = (page: Page, value: string | RegExp) => page.getByText(value).filter(shown);
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" }).filter(shown);
const form = (page: Page, name: string) => page.getByRole("form", { name }).filter(shown);
// The progress lines a scheme shows while it is being made (lib/schemes/propose.ts and render.ts).
const progressText = /Getting started|Planning the room|Drafting \w+ directions|Searching the catalogue|Reading the direction|Choosing the .+ \(\d+ of \d+\)|Fitting the pieces together|Checking the budget|Looking at the room as a whole|Saving the scheme|Rendering the room/;

test("schemes: the AI furnishes a room three ways from real products, and one is chosen into the schedule", async ({ page }) => {
  test.setTimeout(300_000);
  await signIn(page, people.pm.email);

  // A supplier with two armchairs and a rug.
  await page.goto("/suppliers/new");
  await form(page, "Supplier details").getByLabel("Supplier Name").fill("Scheme Check Supplier");
  await button(page, "Add Supplier").click();
  await page.waitForURL(/\/suppliers\/[0-9a-f-]{36}$/);
  const supplierId = page.url().split("/").pop()!;
  for (const [name, price] of [["Linen Armchair", "1200"], ["Leather Armchair", "1800"], ["Wool Rug", "900"]]) {
    await page.goto(`/catalogue/new?supplier=${supplierId}`);
    const product = form(page, "Product details");
    await product.getByLabel("Product Name").fill(name);
    await product.getByLabel("Retail Price (AUD)").fill(price);
    await button(page, "Add Product").click();
    await page.waitForURL(/\/catalogue\/[0-9a-f-]{36}$/);
  }
  // Each product is described from its photo by a background job before it can be proposed.
  await expect
    .poll(async () => (await db.select({ id: products.id }).from(products).where(and(eq(products.supplierId, supplierId), isNotNull(products.lookedAt)))).length, { timeout: 60_000 })
    .toBe(3);

  await page.goto("/projects/new?start=scratch");
  const create = page.locator("form", { has: page.getByRole("button", { name: "Create Project" }) }).filter(shown);
  await create.getByLabel("Project Name").fill("Scheme Check");
  await create.getByRole("button", { name: "Create Project" }).click();
  await page.waitForURL(/\/projects\/[0-9a-f-]{36}$/);
  const projectUrl = page.url();
  // Rooms are added on the project's Rooms tab.
  await page.goto(`${projectUrl}/rooms`);
  await button(page, "Add a Room").click();
  await form(page, "Add room").getByLabel("Room Name").fill("Study");
  await form(page, "Add room").getByRole("button", { name: "Add Room" }).click();
  await expect(button(page, "Edit Study")).toBeVisible();

  // Propose.
  await page.getByRole("list", { name: "Room schemes" }).filter(shown).getByRole("link", { name: "Study" }).click();
  await expect(page.getByRole("heading", { level: 1 }).filter(shown)).toHaveText("Study Schemes");
  await expect(text(page, "No Schemes Yet")).toBeVisible();
  await form(page, "Propose Schemes").getByLabel("Anything to Steer the Schemes").fill("x".repeat(301));
  // The field stops at 300 characters.
  await expect(form(page, "Propose Schemes").getByLabel("Anything to Steer the Schemes")).toHaveValue("x".repeat(300));
  await form(page, "Propose Schemes").getByLabel("Anything to Steer the Schemes").fill("Light and relaxed.");
  await button(page, "Propose Schemes").click();
  // While they are being made, each card says where it is up to, updating in place. The schemes start with
  // "Getting started", so a line shows even when the AI is mocked and the work is quick.
  await expect(page.getByRole("status").filter(shown).filter({ hasText: progressText }).first()).toBeVisible({ timeout: 30_000 });
  for (const name of ["Warm Minimal", "Coastal Linen", "Soft Modern"]) {
    await expect(page.getByRole("article", { name: `${name} scheme` }).filter(shown)).toBeVisible({ timeout: 90_000 });
  }
  const card = page.getByRole("article", { name: "Warm Minimal scheme" }).filter(shown);
  await expect(card.getByRole("img", { name: "Render of the Warm Minimal scheme" })).toBeVisible({ timeout: 90_000 });
  await expect(card.getByText("2 of 2")).toBeVisible();
  // Once rendered, the progress lines are gone.
  await expect(page.getByRole("status").filter(shown).filter({ hasText: progressText })).toHaveCount(0, { timeout: 90_000 });

  // Compare: the schemes side by side as columns, the pieces as rows, with the totals underneath.
  await page.getByRole("navigation", { name: "Show schemes as" }).filter(shown).getByRole("link", { name: "Compare" }).click();
  await page.waitForURL(/[?&]view=compare$/);
  const table = page.getByRole("table", { name: "Scheme comparison" }).filter(shown);
  for (const name of ["Warm Minimal", "Coastal Linen", "Soft Modern"]) await expect(table.getByRole("columnheader", { name: new RegExp(`^${name}`) })).toBeVisible();
  for (const row of [/^Armchair/, /^Rug/, /^Client Total/, /^Difference From Cheapest/, /^Trade Cost/, /^Studio Margin/]) await expect(table.getByRole("rowheader", { name: row })).toBeVisible();
  await expect(table.getByRole("cell", { name: /Cheapest|Same/ }).first()).toBeVisible();
  await page.getByRole("navigation", { name: "Show schemes as" }).filter(shown).getByRole("link", { name: "Schemes" }).click();
  await expect(card).toBeVisible();

  // Fine tune: swap the armchair, lock it, re-pick the rest.
  await card.getByRole("link", { name: "Open and Fine Tune" }).click();
  await page.waitForURL(/\/schemes\/[0-9a-f-]{36}$/);
  const armchair = page.getByRole("listitem", { name: "Armchair" }).filter(shown);
  const before = (await armchair.getByRole("heading", { level: 3 }).textContent())!;
  // Other tests may add armchairs to the same studio, so the count of alternatives varies.
  await armchair.getByText(/^\d+ Alternatives?$/).click();
  await armchair.getByRole("button", { name: /^Use / }).first().click();
  await expect(text(page, "Swapped")).toBeVisible();
  await expect(armchair.getByRole("heading", { level: 3 })).not.toHaveText(before);
  const swapped = (await armchair.getByRole("heading", { level: 3 }).textContent())!;
  // The render still shows the old armchair, so it is flagged, with its own Render Again over the picture.
  await expect(text(page, "Render Out of Date")).toBeVisible();
  await page.getByRole("figure").filter(shown).getByRole("button", { name: "Render Again" }).click();
  await expect(text(page, "Render started")).toBeVisible();
  await expect(text(page, "Render Out of Date")).toHaveCount(0);
  await armchair.getByRole("button", { name: "Lock Armchair" }).click();
  await expect(armchair.getByRole("button", { name: "Unlock Armchair" })).toBeVisible();
  await form(page, "Re-pick Unlocked Pieces").getByLabel("What Should Change").fill("Warmer tones.");
  await button(page, "Re-pick Unlocked Pieces").click();
  await expect(text(page, "Re-picking. This takes a minute or two.")).toBeVisible();
  // The re-pick runs in the background. The locked armchair stays as it was.
  await expect(async () => {
    await page.reload();
    await expect(page.getByRole("heading", { level: 1 }).filter(shown)).toHaveText("Warm Minimal", { timeout: 2000 });
  }).toPass({ timeout: 60_000 });
  await expect(armchair.getByRole("heading", { level: 3 })).toHaveText(swapped);
  await expect(armchair.getByRole("button", { name: "Unlock Armchair" })).toBeVisible();
  // The re-pick renders the scheme again, so the render matches its pieces.
  await expect(text(page, "Render Out of Date")).toHaveCount(0, { timeout: 90_000 });

  // Choose: the pieces land on the schedule as selected products.
  await button(page, "Choose This Scheme").click();
  await expect(text(page, "Scheme copied to the room's selections")).toBeVisible();
  await page.goto(`${projectUrl}/schedule`);
  await expect(text(page, swapped.split(",")[0]).first()).toBeVisible();
  await expect(text(page, "Wool Rug").first()).toBeVisible();
  // Choosing a scheme moves the project on to Selection by itself, and both show in the activity.
  await page.goto(projectUrl);
  await expect(page.getByRole("radiogroup", { name: "Project stage" }).filter(shown).getByRole("radio", { name: /Selection/ })).toHaveAttribute("aria-checked", "true");
  await expect(text(page, "Parker chose the Warm Minimal scheme for the Study")).toBeVisible();
  await expect(text(page, "The project moved on to Selection because a room scheme was chosen")).toBeVisible();
  await page.goto(`${projectUrl}/rooms`);
  await page.getByRole("list", { name: "Room schemes" }).filter(shown).getByRole("link", { name: "Study" }).click();
  await expect(page.getByRole("article", { name: "Warm Minimal scheme" }).filter(shown).getByText("Chosen", { exact: true })).toBeVisible();

  // A room's renders can now be made from its chosen products.
  await page.goto(`${projectUrl}/renders`);
  await page.getByLabel("Room", { exact: true }).filter(shown).selectOption({ label: "Study" });
  await expect(text(page, "2 chosen products will be shown, and nothing else.")).toBeVisible();

  // Changing your mind: another scheme can be chosen instead, and it replaces the first.
  await page.goto(`${projectUrl}/rooms`);
  await page.getByRole("list", { name: "Room schemes" }).filter(shown).getByRole("link", { name: "Study" }).click();
  const other = page.locator("article").filter(shown).filter({ hasNotText: "Chosen" }).first();
  const otherLabel = (await other.getAttribute("aria-label"))!;
  await other.getByRole("link", { name: "Open and Fine Tune" }).click();
  await page.waitForURL(/\/schemes\/[0-9a-f-]{36}$/);
  await button(page, "Choose This Scheme").click();
  await expect(text(page, "Scheme copied to the room's selections")).toBeVisible();
  await page.goto(`${projectUrl}/rooms`);
  await page.getByRole("list", { name: "Room schemes" }).filter(shown).getByRole("link", { name: "Study" }).click();
  await expect(page.getByRole("article", { name: otherLabel }).filter(shown).getByText("Chosen", { exact: true })).toBeVisible();
  await expect(page.getByRole("article", { name: "Warm Minimal scheme" }).filter(shown).getByText("Chosen", { exact: true })).toHaveCount(0);
});

test("schemes: clients cannot open them", async ({ page }) => {
  await signIn(page, people.client.email);
  await page.goto("/projects/00000000-0000-4000-8000-000000000000/rooms/00000000-0000-4000-8000-000000000000/schemes");
  await expect(page).toHaveURL(/\/dashboard$/);
});
