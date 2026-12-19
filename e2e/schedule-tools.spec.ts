import { expect, test, type Page } from "@playwright/test";
import { people, projectTab, settled, signIn } from "./fixtures";

const shown = { visible: true } as const;
const form = (page: Page, name: string) => page.getByRole("form", { name }).filter(shown);
const text = (page: Page, value: string | RegExp) => page.getByText(value).filter(shown);
const figure = (page: Page, label: string) => page.locator("dl > div", { hasText: label }).locator("dd").filter(shown).first();
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name }).filter(shown);
const exact = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).filter(shown);
const region = (page: Page, name: string) => page.getByRole("region", { name, exact: true }).filter(shown);
const drawer = (page: Page, item: string) => page.getByRole("dialog", { name: item }).filter(shown);

const importFile = `Room,Item,Qty,Product,Unit Price
Dining,Hall Table,1,,880
Study,Reading Chair,two,Tools Dining Chair,
`;

test("schedule tools: rooms, codes, specification, components, views, export and import", async ({ page, browser }) => {
  // A long flow, and the dev server compiles each page on first visit.
  test.setTimeout(420_000);
  await signIn(page, people.pm.email);

  // A supplier at 40% off retail with one $660 product, so each chair costs the studio $396.
  await page.goto("/suppliers/new");
  await form(page, "Supplier details").getByLabel("Supplier Name").fill("Schedule Tools Supplier");
  await form(page, "Supplier details").getByLabel("Trade Discount Off Retail (%)").fill("40");
  await button(page, "Add Supplier").click();
  await page.waitForURL(/\/suppliers\/[0-9a-f-]{36}$/);
  await page.goto(`/catalogue/new?supplier=${page.url().split("/").pop()}`);
  await form(page, "Product details").getByLabel("Product Name").fill("Tools Dining Chair");
  await form(page, "Product details").getByLabel("Retail Price (AUD)").fill("660");
  await button(page, "Add Product").click();
  await page.waitForURL(/\/catalogue\/[0-9a-f-]{36}$/);

  await page.goto("/projects/new?start=scratch");
  const create = page.locator("form", { has: page.getByRole("button", { name: "Create Project" }) }).filter(shown);
  await create.getByLabel("Project Name").fill("Schedule Tools Check");
  await create.getByRole("button", { name: "Create Project" }).click();
  await page.waitForURL(/\/projects\/[0-9a-f-]{36}$/);
  const projectUrl = page.url();
  const projectId = projectUrl.split("/").pop()!;
  await page.goto(`${projectUrl}/rooms`);
  for (const room of ["Dining", "Kitchen"]) {
    await button(page, "Add a Room").click();
    await form(page, "Add room").getByLabel("Room Name").fill(room);
    await form(page, "Add room").getByRole("button", { name: "Add Room" }).click();
    await expect(button(page, `Edit ${room}`)).toBeVisible();
  }
  await projectTab(page, "Selections").click();
  await page.waitForURL(/\/schedule$/);
  await settled(page);

  // ----- Document codes number themselves -----
  await button(page, "Add an item to Dining").click();
  await form(page, "Add item").getByLabel("What Is Needed").fill("Dining Chair");
  await form(page, "Add item").getByLabel("Quantity").fill("6");
  await form(page, "Add item").getByRole("button", { name: "Add Item" }).click();
  await expect(text(page, "Item added")).toBeVisible();
  await expect(region(page, "Dining")).toContainText("FF-01");
  await button(page, "0 Options").click();
  const chair = drawer(page, "Dining Chair");
  await chair.getByLabel("Add a Product From the Catalogue").fill("tools dining chair");
  await chair.getByRole("button", { name: "Search" }).click();
  await chair.getByRole("button", { name: "Add Tools Dining Chair as an option" }).click();
  await chair.getByRole("button", { name: "Select Tools Dining Chair" }).click();
  await expect(figure(page, "Selected So Far")).toHaveText("$3,960");

  // ----- One item in two rooms: six in Dining and four in Kitchen, ten in total, counted once -----
  await chair.getByRole("tab", { name: /^Rooms/ }).click();
  await chair.getByLabel("Kitchen", { exact: true }).fill("4");
  await chair.getByRole("button", { name: "Save Quantities" }).click();
  await expect(text(page, "Quantities saved")).toBeVisible();
  await expect(figure(page, "Selected So Far")).toHaveText("$6,600");
  await chair.getByRole("button", { name: "Close" }).click();
  await expect(chair).toHaveCount(0);
  await expect(region(page, "Dining")).toContainText("6 here, 10 across 2 rooms");
  await expect(region(page, "Dining")).toContainText("$3,960 selected, no room budget");
  await expect(region(page, "Kitchen")).toContainText("Also used here. Belongs to Dining.");
  await expect(region(page, "Kitchen")).toContainText("$2,640 selected, no room budget");
  // The quantity in the other room is changed in the table. The total follows and the first room is left alone.
  const kitchenQuantity = page.getByLabel("Quantity of Dining Chair in Kitchen").filter(shown);
  await kitchenQuantity.fill("2");
  await kitchenQuantity.press("Enter");
  await expect(figure(page, "Selected So Far")).toHaveText("$5,280");
  await expect(region(page, "Dining")).toContainText("6 here, 8 across 2 rooms");

  // ----- A duplicate code is pointed out as it is typed, and specification fields follow the category -----
  await button(page, "Add an item to Dining").click();
  await form(page, "Add item").getByLabel("What Is Needed").fill("Pendant");
  await form(page, "Add item").getByRole("button", { name: "Add Item" }).click();
  await expect(region(page, "Dining")).toContainText("FF-02");
  await button(page, "More actions for Pendant").click();
  await page.getByRole("menuitem", { name: "Edit Item" }).click();
  const pendant = drawer(page, "Pendant");
  const details = pendant.getByRole("form", { name: "Edit item" });
  await details.getByLabel("Document Code").fill("ff1");
  await expect(pendant.getByText("FF-01 is already on another item")).toBeVisible();
  await details.getByLabel("Document Code").fill("LT-01");
  await expect(pendant.getByText("is already on another item")).toHaveCount(0);
  await details.getByLabel("Schedule", { exact: true }).selectOption("lighting");
  await details.getByLabel("Category").selectOption("lighting");
  await details.getByLabel("Wattage (W)").fill("bright");
  await details.getByRole("button", { name: "Save Item" }).click();
  await expect(pendant.getByText("Enter a number for Wattage")).toBeVisible();
  await details.getByLabel("Wattage (W)").fill("9");
  await details.getByRole("button", { name: "Save Item" }).click();
  await expect(text(page, "Item saved")).toBeVisible();
  await pendant.getByRole("button", { name: "Close" }).click();
  await expect(pendant).toHaveCount(0);
  await expect(region(page, "Dining")).toContainText("LT-01");

  // ----- Schedules: Lighting shows only lighting items, with its own columns -----
  const schedules = page.getByRole("group", { name: "Schedule", exact: true }).filter(shown);
  await schedules.getByRole("button", { name: /^Lighting/ }).click();
  await expect(region(page, "Dining").getByRole("columnheader", { name: "Wattage" })).toBeVisible();
  await expect(region(page, "Dining")).toContainText("9 W");
  await expect(region(page, "Dining")).not.toContainText("Tools Dining Chair");
  await expect(region(page, "Kitchen")).toContainText("Nothing here on this schedule.");
  await schedules.getByRole("button", { name: /^All Schedules/ }).click();
  await expect(region(page, "Dining")).toContainText("Tools Dining Chair");

  // ----- Components: fabric and making add to the cost of each chair, and follow the quantity -----
  await exact(page, "Change the product for Dining Chair").click();
  await chair.getByRole("tab", { name: /^Components/ }).click();
  await chair.getByRole("button", { name: "Add a Component" }).click();
  const component = chair.getByRole("form", { name: "Add component" });
  await component.getByLabel("Component", { exact: true }).fill("Seat Fabric");
  await component.getByLabel("For Each Finished Item").fill("lots");
  await chair.getByRole("button", { name: "Add Component" }).click();
  await expect(chair.getByText("Enter how much one finished item needs, like 2.5")).toBeVisible();
  await component.getByLabel("For Each Finished Item").fill("1.5");
  await component.getByLabel("Unit", { exact: true }).selectOption("m");
  await component.getByLabel("Cost for One Unit (AUD)").fill("40");
  await chair.getByRole("button", { name: "Add Component" }).click();
  await expect(text(page, "Component added")).toBeVisible();
  // 1.5 metres at $40 is $60 a chair. Eight chairs need 12 metres.
  await expect(chair.getByRole("list", { name: "Components of Dining Chair" })).toContainText("1.5 m each, 12 m for 8");
  await chair.getByRole("form", { name: "Making cost" }).getByLabel("Assembly or Making Cost Each (AUD)").fill("20");
  await chair.getByRole("form", { name: "Making cost" }).getByRole("button", { name: "Save" }).click();
  await expect(text(page, "Making cost saved")).toBeVisible();
  await expect(chair.locator("dl > div", { hasText: "Parts and Making for One" }).locator("dd")).toHaveText("$80");
  await expect(chair.locator("dl > div", { hasText: "For All 8" }).locator("dd")).toHaveText("$640");
  // Eight chairs at $396 is $3,168, plus $640 of parts and making.
  await expect(figure(page, "Trade Cost")).toHaveText("$3,808");
  await chair.getByRole("button", { name: "Close" }).click();
  await expect(chair).toHaveCount(0);
  await expect(region(page, "Dining")).toContainText("Made from 1 component");

  // ----- Views: the Financial layout, grouped by supplier, saved for the project team and opened first -----
  await button(page, "Financial: cost, margin and budget").click();
  await expect(region(page, "Dining").getByRole("columnheader", { name: "Margin Rate" })).toBeVisible();
  await exact(page, "Group").click();
  await page.getByRole("radio", { name: "Supplier" }).check();
  await page.keyboard.press("Escape");
  // Grouped by supplier the chair appears once, with its total of eight.
  const supplierGroup = region(page, "Schedule Tools Supplier");
  await expect(supplierGroup).toContainText("1 item, $5,280 selected");
  await expect(region(page, "No Supplier Yet")).toContainText("Pendant");
  await exact(page, "Views").click();
  await button(page, "Save as a New View").click();
  const save = form(page, "Save this view");
  await save.getByRole("button", { name: "Save View" }).click();
  await expect(save.getByText("Name the view, like Lighting for the Electrician")).toBeVisible();
  await save.getByLabel("View Name").fill("Ordering by Supplier");
  await save.getByLabel("Who It Is For").selectOption("team");
  await save.getByLabel("Open This View First").check();
  await save.getByRole("button", { name: "Save View" }).click();
  await expect(text(page, "View saved")).toBeVisible();
  await page.reload();
  await settled(page);
  await expect(region(page, "Schedule Tools Supplier")).toBeVisible();
  await expect(button(page, "Views, Ordering by Supplier")).toBeVisible();

  // ----- Export: Excel and PDF with options. Never for someone signed out. -----
  const xlsx = await page.request.get(`/api/projects/${projectId}/schedule-xlsx`);
  expect(xlsx.status()).toBe(200);
  expect(xlsx.headers()["content-type"]).toBe("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  expect(xlsx.headers()["content-disposition"]).toContain("Schedule-Tools-Check-Schedule-Studio.xlsx");
  expect((await xlsx.body()).subarray(0, 2).toString()).toBe("PK");
  expect((await page.request.get(`/api/projects/${projectId}/schedule-xlsx?type=lighting&costs=0`)).status()).toBe(200);
  expect((await page.request.get(`/api/projects/${projectId}/schedule-xlsx?type=plumbing`)).status()).toBe(404);
  const pdf = await page.request.get(`/api/projects/${projectId}/schedule-pdf?copy=client&cover=1&prices=0&cols=size,lead`);
  expect(pdf.status()).toBe(200);
  expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");
  expect((await page.request.get(`/api/projects/${projectId}/schedule-pdf?copy=client&type=plumbing`)).status()).toBe(404);
  const signedOut = await browser.newContext();
  expect((await signedOut.request.get(`/api/projects/${projectId}/schedule-xlsx`)).status()).toBe(404);
  await signedOut.close();

  // ----- Import: columns are guessed, problems are flagged, a new room is created and a product is matched -----
  await page.goto(`${projectUrl}/schedule/import`);
  await settled(page);
  await page.getByLabel("Schedule File").filter(shown).setInputFiles({ name: "schedule.csv", mimeType: "text/csv", buffer: Buffer.from(importFile) });
  await button(page, "Read This File").click();
  const columns = region(page, "Match the columns");
  await expect(columns.getByLabel("Item", { exact: true })).toHaveValue("1");
  await expect(columns.getByLabel("Room", { exact: true })).toHaveValue("0");
  await expect(columns.getByLabel("Quantity", { exact: true })).toHaveValue("2");
  await expect(columns.getByLabel("Product Name", { exact: true })).toHaveValue("3");
  await expect(columns.getByLabel("Client Price Each", { exact: true })).toHaveValue("4");
  const check = region(page, "Check the rows");
  await expect(check).toContainText("2 rows are ready to import, 1 with something put right");
  await expect(check).toContainText('Quantity "two" is not a whole number from 1 to 200, so 1 is used');
  await expect(check).toContainText("Dining: already on the project, 1 row");
  await expect(check.getByRole("checkbox", { name: "Create Study, 1 row" })).toBeChecked();
  await button(page, "Import 2 Items").click();
  const finished = region(page, "Import finished");
  await expect(finished).toContainText("2 items were added to the schedule, and 1 room was created.");
  await expect(finished).toContainText("1 item was matched to a product in your catalogue.");
  await finished.getByRole("link", { name: "Open Selections" }).click();
  await page.waitForURL(/\/schedule$/);
  await settled(page);
  // The saved view opens first, grouped by supplier. Neither imported item has a product chosen yet.
  await expect(region(page, "No Supplier Yet")).toContainText("Hall Table");
  await expect(region(page, "No Supplier Yet")).toContainText("Reading Chair");
  // The matched product is waiting as an option on the imported item.
  await exact(page, "Choose a product for Reading Chair").click();
  await expect(drawer(page, "Reading Chair").getByRole("list", { name: "Options for Reading Chair" })).toContainText("Tools Dining Chair");
});
