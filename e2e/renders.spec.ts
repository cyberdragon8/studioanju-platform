import { expect, test, type Page } from "@playwright/test";
import { people, projectTab, signIn } from "./fixtures";

const shown = { visible: true } as const;
const text = (page: Page, value: string | RegExp) => page.getByText(value).filter(shown);
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name }).filter(shown);
const field = (page: Page, name: string) => page.getByLabel(name, { exact: true }).filter(shown);

test("renders: from a description, new versions, from the 3D plan, and privacy", async ({ page, browser }) => {
  test.setTimeout(300_000);
  await signIn(page, people.pm.email);
  await page.goto("/projects/new?start=scratch");
  const create = page.locator("form", { has: page.getByRole("button", { name: "Create Project" }) }).filter(shown);
  await create.getByLabel("Project Name").fill("Render Check");
  await create.getByRole("button", { name: "Create Project" }).click();
  await page.waitForURL(/\/projects\/[0-9a-f-]{36}$/);
  const projectUrl = page.url();

  // With no rooms there is nothing to render.
  await projectTab(page, "Renders").click();
  await expect(text(page, "This project has no rooms yet.")).toBeVisible();
  await page.goto(`${projectUrl}/rooms`);
  for (const name of ["Living Room", "Study"]) {
    await button(page, "Add a Room").click();
    await page.getByRole("form", { name: "Add room" }).filter(shown).getByLabel("Room Name").fill(name);
    await page.getByRole("form", { name: "Add room" }).filter(shown).getByRole("button", { name: "Add Room" }).click();
    await expect(button(page, `Edit ${name}`)).toBeVisible();
  }

  // A room must be chosen, and a room with no products cannot be rendered: renders only show real products.
  await page.goto(`${projectUrl}/renders`);
  await button(page, "Make Render").click();
  await expect(text(page, "Choose a room")).toBeVisible();
  await field(page, "Room").selectOption({ label: "Living Room" });
  await expect(text(page, "No products are chosen for this room yet. Propose schemes for it and choose one first.")).toBeVisible();
  await expect(button(page, "Make Render")).toBeDisabled();

  // Choose a real product for each room.
  await page.goto("/suppliers/new");
  await page.getByRole("form", { name: "Supplier details" }).filter(shown).getByLabel("Supplier Name").fill("Render Check Supplier");
  await button(page, "Add Supplier").click();
  await page.waitForURL(/\/suppliers\/[0-9a-f-]{36}$/);
  const supplierId = page.url().split("/").pop();
  for (const name of ["Zebrawood Armchair", "Quillon Desk"]) {
    await page.goto(`/catalogue/new?supplier=${supplierId}`);
    const product = page.getByRole("form", { name: "Product details" }).filter(shown);
    await product.getByLabel("Product Name").fill(name);
    await product.getByLabel("Retail Price (AUD)").fill("1500");
    await button(page, "Add Product").click();
    await page.waitForURL(/\/catalogue\/[0-9a-f-]{36}$/);
  }
  await page.goto(`${projectUrl}/schedule`);
  for (const [room, item, product] of [["Living Room", "Armchair", "Zebrawood Armchair"], ["Study", "Desk", "Quillon Desk"]]) {
    await button(page, `Add an item to ${room}`).click();
    await page.getByRole("form", { name: "Add item" }).filter(shown).getByLabel("What Is Needed").fill(item);
    await page.getByRole("form", { name: "Add item" }).filter(shown).getByRole("button", { name: "Add Item" }).click();
    const region = page.getByRole("region", { name: room }).filter(shown);
    await region.getByRole("button", { name: "0 Options" }).click();
    // The item's options open in a drawer over the schedule. It is closed again before the next item is added.
    const drawer = page.getByRole("dialog", { name: item }).filter(shown);
    const search = drawer.getByRole("search", { name: "Search the catalogue" });
    await search.getByLabel("Add a Product From the Catalogue").fill(product.toLowerCase());
    await search.getByRole("button", { name: "Search" }).click();
    await drawer.getByRole("button", { name: `Add ${product} as an option` }).click();
    await drawer.getByRole("button", { name: `Select ${product}` }).click();
    await expect(drawer.getByRole("button", { name: `Select ${product}` })).toHaveCount(0);
    await drawer.getByRole("button", { name: "Close" }).click();
    await expect(drawer).toHaveCount(0);
  }
  await page.goto(`${projectUrl}/renders`);
  await field(page, "Room").selectOption({ label: "Living Room" });
  await expect(text(page, "1 chosen product will be shown, and nothing else.")).toBeVisible();
  await field(page, "Notes for This Render").fill("Evening light.");
  await button(page, "Make Render").click();
  await page.waitForURL(/\/renders\/[0-9a-f-]{36}$/);
  const firstUrl = page.url();
  await expect(page.getByRole("img", { name: "Render of Living Room" }).filter(shown)).toBeVisible({ timeout: 40_000 });
  await expect(text(page, "Indicative visualisation only.")).toBeVisible();
  await expect(text(page, /Armchair: Zebrawood Armchair from Render Check Supplier/)).toBeVisible();
  await expect(text(page, "Evening light.")).toBeVisible();
  await page.getByText("Show the Full Instruction Used").filter(shown).click();
  await expect(text(page, /No people, no text, no logos/)).toBeVisible();

  // The picture is private.
  const imageUrl = `/api/renders/${firstUrl.split("/").pop()}/image`;
  const mine = await page.request.get(imageUrl);
  expect(mine.status()).toBe(200);
  expect(mine.headers()["content-type"]).toBe("image/png");
  const outsider = await browser.newContext();
  const other = await outsider.newPage();
  expect((await other.request.get(imageUrl)).status()).toBe(404);
  await signIn(other, people.designer.email);
  expect((await other.request.get(imageUrl)).status()).toBe(404);
  await other.goto(new URL(firstUrl).pathname);
  await expect(other.getByText("That page is not here.").filter(shown)).toBeVisible();
  await outsider.close();

  // A new version keeps the earlier one.
  await page.getByRole("form", { name: "Make another version" }).filter(shown).getByLabel("Notes for This Render").fill("Show the fireplace lit.");
  await button(page, "Make Another Version").click();
  await page.waitForURL((url) => /\/renders\/[0-9a-f-]{36}$/.test(url.pathname) && url.toString() !== firstUrl);
  await expect(page.getByRole("img", { name: "Render of Living Room" }).filter(shown)).toBeVisible({ timeout: 40_000 });
  await expect(text(page, "Show the fireplace lit.")).toBeVisible();
  await page.goto(`${projectUrl}/renders`);
  const living = page.getByRole("region", { name: "Living Room renders" }).filter(shown);
  await expect(living.getByRole("link", { name: /Version 2/ })).toBeVisible();
  await expect(living.getByRole("link", { name: /Version 1/ })).toContainText("From a description");


  // From the 3D plan: draw a wall, open the 3D view, capture it.
  await page.goto(`${projectUrl}/plans`);
  await field(page, "Plan Name").fill("Ground");
  await button(page, "Or Draw the Plan Yourself").click();
  await page.waitForURL(/\/plans\/[0-9a-f-]{36}$/);
  await button(page, "Draw a Wall").click();
  const drawing = page.getByRole("group", { name: "Floor plan drawing" }).filter(shown);
  const box = (await drawing.boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.15, box.y + box.height * 0.15);
  await page.mouse.click(box.x + box.width * 0.6, box.y + box.height * 0.16);
  await button(page, "Save Plan").click();
  await expect(text(page, "Plan saved")).toBeVisible();
  await page.getByRole("link", { name: "View in 3D" }).filter(shown).click();
  await expect(page.locator("canvas").filter(shown)).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  await button(page, "Use This View for a Render").click();
  await expect(text(page, "Choose which room this view shows")).toBeVisible();
  await field(page, "This View Shows").selectOption({ label: "Study" });
  await button(page, "Use This View for a Render").click();
  await page.waitForURL(/\/renders\/[0-9a-f-]{36}$/, { timeout: 60_000 });
  await expect(page.getByRole("heading", { level: 1 }).filter(shown)).toHaveText("Study Render");
  await expect(page.getByRole("img", { name: "View From the 3D Plan" }).filter(shown)).toBeVisible({ timeout: 40_000 });
  const base = await page.request.get(`/api/renders/${page.url().split("/").pop()}/image?which=base`);
  expect(base.status()).toBe(200);
  expect((await base.body()).length).toBeGreaterThan(1000);

  // Deleting removes the render and its picture.
  await page.goto(firstUrl);
  await button(page, "Delete This Render").click();
  await button(page, "Confirm Delete").click();
  await page.waitForURL(/\/renders$/);
  expect((await page.request.get(imageUrl)).status()).toBe(404);
  await expect(page.getByRole("region", { name: "Living Room renders" }).filter(shown).getByRole("link")).toHaveCount(1);
});
