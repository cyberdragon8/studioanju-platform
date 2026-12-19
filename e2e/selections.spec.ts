import { expect, test, type Page } from "@playwright/test";
import { people, projectTab, settled, signIn } from "./fixtures";

const shown = { visible: true } as const;
const form = (page: Page, name: string) => page.getByRole("form", { name }).filter(shown);
const text = (page: Page, value: string | RegExp) => page.getByText(value).filter(shown);
const figure = (page: Page, label: string) => page.locator("dl > div", { hasText: label }).locator("dd").filter(shown).first();
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name }).filter(shown);

const priceList = `name,sku,category,retail_price
Linen Sofa Large,S1,Sofas,5500
Linen Sofa Compact,S2,Sofas,3300
Velvet Sofa,S3,Sofas,4400
Oak Coffee Table,T1,Tables,1100
Marble Coffee Table,T2,Tables,2200
Wool Rug,R1,Rugs,1650
Jute Rug,R2,Rugs,880
`;

test("selections: suggest items, find products, select, change a quantity, lock and take the best margin within budget", async ({ page }) => {
  // A long flow, and the dev server compiles each page on first visit.
  test.setTimeout(360_000);
  await signIn(page, people.sel.email);

  // A supplier at 40% off retail, with a small price list.
  await page.goto("/suppliers/new");
  await form(page, "Supplier details").getByLabel("Supplier Name").fill("Selection Supplier");
  await form(page, "Supplier details").getByLabel("Trade Discount Off Retail (%)").fill("40");
  await button(page, "Add Supplier").click();
  await page.waitForURL(/\/suppliers\/[0-9a-f-]{36}$/);
  const supplierId = page.url().split("/").pop()!;
  await page.goto(`/catalogue/import?supplier=${supplierId}`);
  await page.getByLabel("Price List File").filter(shown).setInputFiles({ name: "prices.csv", mimeType: "text/csv", buffer: Buffer.from(priceList) });
  await button(page, "Check This File").click();
  await button(page, "Import 7 Products").click();
  await page.waitForURL(/\/catalogue\?supplier=/);

  // A project with an $8,800 budget and one room.
  await page.goto("/projects/new?start=scratch");
  const create = page.locator("form", { has: page.getByRole("button", { name: "Create Project" }) }).filter(shown);
  await create.getByLabel("Project Name").fill("Selection Check");
  await create.getByLabel("Client Budget (AUD)").fill("8800");
  await create.getByRole("button", { name: "Create Project" }).click();
  await page.waitForURL(/\/projects\/[0-9a-f-]{36}$/);
  await projectTab(page, "Rooms").click();
  await page.waitForURL(/\/rooms$/);
  await button(page, "Add a Room").click();
  await form(page, "Add room").getByLabel("Room Name").fill("Living Room");
  await form(page, "Add room").getByRole("button", { name: "Add Room" }).click();
  await expect(button(page, "Edit Living Room")).toBeVisible();
  await projectTab(page, "Selections").click();
  await page.waitForURL(/\/schedule$/);
  await expect(figure(page, "Selected So Far")).toHaveText("$0");

  // Adding an item by hand validates.
  await button(page, "Add an item to Living Room").click();
  await form(page, "Add item").getByLabel("Quantity").fill("0");
  await form(page, "Add item").getByRole("button", { name: "Add Item" }).click();
  await expect(text(page, "Enter what is needed, like Sofa")).toBeVisible();
  await expect(text(page, "Enter a quantity between 1 and 200")).toBeVisible();
  await form(page, "Add item").getByRole("button", { name: "Cancel" }).click();

  // Items are suggested for the room. The designer chooses which to add.
  await button(page, "Suggest items for Living Room").click();
  await expect(text(page, "Suggested for Living Room")).toBeVisible();
  await button(page, "Add Ticked Items").click();
  await expect(text(page, "3 items added")).toBeVisible();
  // Each item is a row of the room's table. Finding products opens the item's options in a drawer over the schedule.
  const room = page.getByRole("region", { name: "Living Room" }).filter(shown);
  await expect(room.getByRole("row").filter({ hasText: "Sofa" })).toContainText("Not Chosen");
  const drawer = (item: string) => page.getByRole("dialog", { name: item }).filter(shown);
  const closeDrawer = async (item: string) => {
    await drawer(item).getByRole("button", { name: "Close" }).click();
    await expect(drawer(item)).toHaveCount(0);
  };
  for (const item of ["Sofa", "Coffee Table", "Floor Rug"]) {
    await button(page, `Find products for ${item}`).click();
    await expect(page.getByRole("list", { name: `Options for ${item}` }).filter(shown)).toBeVisible({ timeout: 30_000 });
    await closeDrawer(item);
  }
  const sofas = page.getByRole("list", { name: "Options for Sofa" }).filter(shown);
  await button(page, "Choose a product for Sofa").click();
  await expect(sofas.getByRole("listitem")).toHaveCount(3);
  await expect(sofas).toContainText("$5,500 each, costs you $3,300, margin $2,000");
  await expect(sofas).toContainText("Style fit 90 of 100");
  // Finding options never selects anything.
  await expect(figure(page, "Selected So Far")).toHaveText("$0");
  await closeDrawer("Sofa");

  // The best mix for $8,800: large sofa, marble table, jute rug. $8,580 spent, $3,120 margin.
  await page.getByLabel("Only Use Options With a Style Fit Of").filter(shown).selectOption("0");
  await button(page, "Show Me the Best Mix").click();
  await expect(text(page, "3 changes would take margin from $0 to $3,120 before GST.")).toBeVisible();
  await expect(text(page, "select Linen Sofa Large")).toBeVisible();
  await expect(figure(page, "Selected So Far")).toHaveText("$0");
  await button(page, "Apply These Changes").click();
  await expect(text(page, "3 selections updated")).toBeVisible();
  await expect(figure(page, "Selected So Far")).toHaveText("$8,580");
  await expect(figure(page, "Budget Left")).toHaveText("$220");
  await expect(figure(page, "Trade Cost")).toHaveText("$5,148");
  await expect(figure(page, "Margin So Far")).toHaveText("$3,120");
  await expect(text(page, "40% of sales, before GST")).toBeVisible();
  // The project's figures stay at the top while scrolling, and each room shows its own spend.
  const projectBudget = page.getByRole("region", { name: "Project budget" }).filter(shown);
  await expect(projectBudget).toContainText("$8,580 selected of $8,800");
  await expect(room).toContainText("$8,580 selected, no room budget");
  // The table shows what is chosen for each item, its price, cost, margin and where it is up to.
  const sofaRow = room.getByRole("row").filter({ hasText: "Linen Sofa Large" });
  await expect(sofaRow).toContainText("Linen Sofa Large, Selection Supplier");
  await expect(sofaRow).toContainText("$5,500");
  await expect(sofaRow).toContainText("$3,300");
  await expect(sofaRow).toContainText("$2,000");
  await expect(sofaRow).toContainText("Chosen");
  await page.mouse.wheel(0, 2000);
  await expect(projectBudget).toBeInViewport();
  await expect(page.getByRole("region", { name: "Budget tools" }).filter(shown).getByRole("row", { name: /Selection Supplier/ })).toContainText("$3,120");

  // Asking again changes nothing.
  await button(page, "Show Me the Best Mix").click();
  await expect(text(page, "Your current selections are already the best mix")).toBeVisible();

  // A quantity is changed in the table and the totals follow straight away.
  const rugQuantity = room.getByLabel("Quantity of Floor Rug");
  await rugQuantity.fill("2");
  await rugQuantity.press("Enter");
  await expect(figure(page, "Selected So Far")).toHaveText("$9,460");
  await rugQuantity.fill("0");
  await rugQuantity.press("Enter");
  await expect(text(page, "Enter a quantity between 1 and 200")).toBeVisible();
  await expect(rugQuantity).toHaveValue("2");
  await rugQuantity.fill("1");
  await rugQuantity.press("Enter");
  await expect(figure(page, "Selected So Far")).toHaveText("$8,580");

  // Lock a different sofa. The rest is reworked around it and stays in budget.
  await button(page, "Change the product for Sofa").click();
  await sofas.getByRole("button", { name: "Select Velvet Sofa" }).click();
  await expect(figure(page, "Selected So Far")).toHaveText("$7,480");
  await sofas.getByRole("button", { name: "Lock This Choice" }).click();
  await expect(sofas).toContainText("Selected and Locked");
  await closeDrawer("Sofa");
  await expect(room.getByRole("row").filter({ hasText: "Velvet Sofa" })).toContainText("Locked");
  await button(page, "Show Me the Best Mix").click();
  await expect(text(page, /1 change would take margin from \$2,720 to \$3,000/)).toBeVisible();
  await expect(text(page, "Jute Rug becomes Wool Rug")).toBeVisible();
  await button(page, "Apply These Changes").click();
  await expect(figure(page, "Selected So Far")).toHaveText("$8,250");
  await expect(room.getByRole("row").filter({ hasText: "Velvet Sofa" })).toContainText("Locked");

  // Add a product by searching the catalogue, with validation.
  await button(page, "Change the product for Floor Rug").click();
  const rugSearch = drawer("Floor Rug").getByRole("search", { name: "Search the catalogue" });
  await rugSearch.getByLabel("Add a Product From the Catalogue").fill("x");
  await rugSearch.getByRole("button", { name: "Search" }).click();
  await expect(text(page, "Type at least 2 letters to search")).toBeVisible();
  await rugSearch.getByLabel("Add a Product From the Catalogue").fill("zzzz");
  await rugSearch.getByRole("button", { name: "Search" }).click();
  await expect(text(page, "No current, priced products match that search.")).toBeVisible();
  // Escape closes the drawer and puts the keyboard back on the row it was opened from.
  await page.keyboard.press("Escape");
  await expect(drawer("Floor Rug")).toHaveCount(0);
  await expect(button(page, "Change the product for Floor Rug")).toBeFocused();

  // With a single room there is no room list to move between.
  await expect(page.getByRole("navigation", { name: "Rooms" }).filter(shown)).toHaveCount(0);

  // Locked items that cost more than the budget are reported, not silently ignored.
  await page.goto(page.url().replace("/schedule", "/edit"));
  await settled(page);
  await page.getByLabel("Client Budget (AUD)").filter(shown).fill("4000");
  await button(page, "Save Project").click();
  await page.waitForURL(/\/projects\/[0-9a-f-]{36}$/);
  await projectTab(page, "Selections").click();
  await expect(figure(page, "Over Budget By")).toHaveText("$4,250");
  await expect(page.getByRole("region", { name: "Project budget" }).filter(shown)).toContainText("$8,250 selected, $4,250 over the $4,000 budget");
  await button(page, "Show Me the Best Mix").click();
  await expect(text(page, "The items you have locked already cost more than the budget.")).toBeVisible();
});

test("selections: clients cannot open the schedule", async ({ page }) => {
  await signIn(page, people.client.email);
  await page.goto("/projects/00000000-0000-4000-8000-000000000000/schedule");
  await expect(page).toHaveURL(/\/dashboard$/);
});
