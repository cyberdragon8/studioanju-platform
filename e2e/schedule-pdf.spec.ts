import { expect, test, type Page } from "@playwright/test";
import { people, signIn } from "./fixtures";

const shown = { visible: true } as const;
const form = (page: Page, name: string) => page.getByRole("form", { name }).filter(shown);
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" }).filter(shown);

test("schedule PDF: each copy downloads, and clients cannot have the studio copy", async ({ page, browser }) => {
  test.setTimeout(300_000);
  await signIn(page, people.pm.email);

  // A supplier with one product, selected for one room.
  await page.goto("/suppliers/new");
  await form(page, "Supplier details").getByLabel("Supplier Name").fill("Schedule Trade Supplier");
  await form(page, "Supplier details").getByLabel("Trade Discount Off Retail (%)").fill("40");
  await button(page, "Add Supplier").click();
  await page.waitForURL(/\/suppliers\/[0-9a-f-]{36}$/);
  await page.goto(`/catalogue/new?supplier=${page.url().split("/").pop()}`);
  await form(page, "Product details").getByLabel("Product Name").fill("Schedule Lounge Chair");
  await form(page, "Product details").getByLabel("Retail Price (AUD)").fill("2200");
  await button(page, "Add Product").click();
  await page.waitForURL(/\/catalogue\/[0-9a-f-]{36}$/);

  await page.goto("/projects/new?start=scratch");
  const create = page.locator("form", { has: page.getByRole("button", { name: "Create Project" }) }).filter(shown);
  await create.getByLabel("Project Name").fill("Schedule Check");
  await create.getByRole("button", { name: "Create Project" }).click();
  await page.waitForURL(/\/projects\/[0-9a-f-]{36}$/);
  const projectPath = new URL(page.url()).pathname;
  const projectId = projectPath.split("/").pop()!;
  // Rooms are added on the project's Rooms tab.
  await page.goto(`${projectPath}/rooms`);
  await button(page, "Add a Room").click();
  await form(page, "Add room").getByLabel("Room Name").fill("Study");
  await form(page, "Add room").getByRole("button", { name: "Add Room" }).click();
  await expect(button(page, "Edit Study")).toBeVisible();

  await page.goto(`${projectPath}/schedule`);
  // Nothing is selected yet, so there is nothing to download.
  await expect(page.getByRole("button", { name: "Download Schedule" }).filter(shown)).toHaveCount(0);
  await button(page, "Add an item to Study").click();
  await form(page, "Add item").getByLabel("What Is Needed").fill("Reading Chair");
  await form(page, "Add item").getByRole("button", { name: "Add Item" }).click();
  await button(page, "0 Options").click();
  const search = page.getByRole("search", { name: "Search the catalogue" }).filter(shown);
  await search.getByLabel("Add a Product From the Catalogue").fill("lounge chair");
  await search.getByRole("button", { name: "Search" }).click();
  await button(page, "Add Schedule Lounge Chair as an option").click();
  await button(page, "Select Schedule Lounge Chair").click();
  await expect(page.locator("dl > div", { hasText: "Selected So Far" }).locator("dd").filter(shown).first()).toHaveText("$2,200");

  // The header button offers the three copies, and a click downloads a PDF.
  await page.reload();
  await button(page, "Download Schedule").click();
  await expect(page.getByRole("link", { name: /Studio Copy/ }).filter(shown)).toBeVisible();
  await expect(page.getByRole("link", { name: /Trade Copy/ }).filter(shown)).toBeVisible();
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: /Client Copy/ }).filter(shown).click();
  expect((await download).suggestedFilename()).toBe("Schedule-Check-Schedule-Client-Copy.pdf");
  await page.keyboard.press("Escape");
  // Each room's own schedule is in the room's menu.
  await button(page, "Study actions").click();
  await expect(page.getByRole("menuitem", { name: "Client Copy" })).toHaveAttribute("href", new RegExp(`/api/projects/${projectId}/schedule-pdf\\?copy=client&room=[0-9a-f-]{36}$`));
  await page.keyboard.press("Escape");

  const api = `/api/projects/${projectId}/schedule-pdf`;
  for (const copy of ["client", "studio", "trade"]) {
    const response = await page.request.get(`${api}?copy=${copy}`);
    expect(response.status(), copy).toBe(200);
    expect(response.headers()["content-type"]).toBe("application/pdf");
    expect(response.headers()["cache-control"]).toContain("no-store");
    expect((await response.body()).subarray(0, 5).toString()).toBe("%PDF-");
  }
  expect((await page.request.get(`${api}?copy=client&suppliers=1`)).status()).toBe(200);
  expect((await page.request.get(`${api}?copy=everything`)).status()).toBe(404);
  expect((await page.request.get(`${api}?copy=client&room=not-a-room`)).status()).toBe(404);

  // A designer in the same studio may have the studio copy too.
  const designerContext = await browser.newContext();
  const designer = await designerContext.newPage();
  await signIn(designer, people.pmDesigner.email);
  expect((await designer.request.get(`${api}?copy=studio`)).status()).toBe(200);
  await designerContext.close();

  // Signed out, or signed in as a client, the studio copy is never served.
  const clientContext = await browser.newContext();
  const client = await clientContext.newPage();
  expect((await client.request.get(`${api}?copy=studio`)).status()).toBe(404);
  expect((await client.request.get(`${api}?copy=client`)).status()).toBe(404);
  await signIn(client, people.client.email);
  for (const copy of ["studio", "trade", "client"]) expect((await client.request.get(`${api}?copy=${copy}`)).status(), copy).toBe(404);
  await clientContext.close();
});
