import { expect, test, type Page } from "@playwright/test";
import { people, signIn } from "./fixtures";

const shown = { visible: true } as const;
const text = (page: Page, value: string | RegExp) => page.getByText(value).filter(shown);
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name }).filter(shown);
const form = (page: Page, name: string) => page.getByRole("form", { name }).filter(shown);

test("layouts: place selected products on a plan at true size, and they stay after a reload", async ({ page }) => {
  test.setTimeout(300_000);
  await signIn(page, people.pm.email);

  // A supplier with one product that has a size and one that does not.
  await page.goto("/suppliers/new");
  await form(page, "Supplier details").getByLabel("Supplier Name").fill("Layout Check Supplier");
  await button(page, "Add Supplier").click();
  await page.waitForURL(/\/suppliers\/[0-9a-f-]{36}$/);
  const supplierId = page.url().split("/").pop();
  for (const [name, size] of [["Layout Check Sofa", ["2200", "950", "800"]], ["Layout Check Lamp", null]] as const) {
    await page.goto(`/catalogue/new?supplier=${supplierId}`);
    const product = form(page, "Product details");
    await product.getByLabel("Product Name").fill(name);
    await product.getByLabel("Retail Price (AUD)").fill("900");
    if (size) {
      await product.getByLabel("Width (mm)").fill(size[0]);
      await product.getByLabel("Depth (mm)").fill(size[1]);
      await product.getByLabel("Height (mm)").fill(size[2]);
    }
    await button(page, "Add Product").click();
    await page.waitForURL(/\/catalogue\/[0-9a-f-]{36}$/);
  }

  // A project with a living room, and both products selected for it.
  await page.goto("/projects/new?start=scratch");
  const create = page.locator("form", { has: page.getByRole("button", { name: "Create Project" }) }).filter(shown);
  await create.getByLabel("Project Name").fill("Layout Check");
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
  for (const [item, product] of [["Sofa", "Layout Check Sofa"], ["Floor Lamp", "Layout Check Lamp"]]) {
    await button(page, "Add an item to Living Room").click();
    await form(page, "Add item").getByLabel("What Is Needed").fill(item);
    await form(page, "Add item").getByRole("button", { name: "Add Item" }).click();
    const region = page.getByRole("region", { name: "Living Room" }).filter(shown);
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

  // A plan drawn by hand starts with the living room linked, plus one wall so it can be viewed in 3D.
  await page.goto(`${projectUrl}/plans`);
  await page.getByLabel("Plan Name", { exact: true }).filter(shown).fill("Layout Plan");
  await button(page, "Or Draw the Plan Yourself").click();
  await page.waitForURL(/\/plans\/[0-9a-f-]{36}$/);
  await button(page, "Draw a Wall").click();
  const drawing = page.getByRole("group", { name: "Floor plan drawing" }).filter(shown);
  const box = (await drawing.boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.1, box.y + box.height * 0.1);
  await page.mouse.click(box.x + box.width * 0.9, box.y + box.height * 0.11);
  await button(page, "Save Plan").click();
  await expect(text(page, "Plan saved")).toBeVisible();

  // Furniture mode lists the selections at their real size.
  await button(page, "Place Furniture").click();
  const tray = page.getByRole("list", { name: "Living Room furniture" }).filter(shown);
  await expect(tray).toContainText("2.2 m by 0.95 m, placed 0 of 1");
  await expect(tray).toContainText("No size on file, placed 0 of 1");

  // Place the sofa, then drag it a little.
  await button(page, "Place Sofa on the plan").click();
  const sofa = button(page, "Piece Sofa, 2.2 m by 0.95 m");
  await expect(sofa).toBeVisible();
  const at = (await sofa.boundingBox())!;
  await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
  await page.mouse.down();
  await page.mouse.move(at.x + at.width / 2 + 30, at.y + at.height / 2 + 20, { steps: 5 });
  await page.mouse.up();
  await button(page, "Turn a Quarter").click();
  await expect(text(page, "Rotation, 90 degrees")).toBeVisible();

  // A product with no size goes on as a stand in.
  // Placing a piece selects it; the list comes back with the count updated.
  await button(page, "Back to Furniture List").click();
  await expect(tray).toContainText("2.2 m by 0.95 m, placed 1 of 1");
  await button(page, "Place Floor Lamp on the plan").click();
  await expect(button(page, "Piece Floor Lamp, no size on file")).toBeVisible();
  await expect(text(page, /No size on file, so it is shown/)).toBeVisible();
  await expect(text(page, "Layout saved.")).toBeVisible({ timeout: 15_000 });

  // Still there after a reload.
  await page.reload();
  await expect(text(page, /2 pieces of furniture/)).toBeVisible();
  await button(page, "Place Furniture").click();
  await expect(button(page, "Piece Sofa, 2.2 m by 0.95 m")).toBeVisible();
  await expect(button(page, "Piece Floor Lamp, no size on file")).toBeVisible();
  await button(page, "Piece Sofa, 2.2 m by 0.95 m").focus();
  await page.keyboard.press("Enter");
  await expect(text(page, "Rotation, 90 degrees")).toBeVisible();

  // Removing a piece also saves by itself.
  await button(page, "Back to Furniture List").click();
  await button(page, "Piece Floor Lamp, no size on file").focus();
  await page.keyboard.press("Enter");
  await button(page, "Remove From Plan").click();
  await expect(text(page, "Layout saved.")).toBeVisible({ timeout: 15_000 });
  await page.reload();
  await expect(text(page, /1 piece of furniture/)).toBeVisible();

  // The 3D view shows the placed piece.
  await page.getByRole("link", { name: "View in 3D" }).filter(shown).click();
  await expect(page.locator("canvas").filter(shown)).toBeVisible({ timeout: 30_000 });
  await expect(text(page, "1 placed piece is shown as a block at its true size, where you put it on the plan.")).toBeVisible();
  await expect(text(page, "Click a block to see which product it is.")).toBeVisible();
});
