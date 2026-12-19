import { expect, test, type Page } from "@playwright/test";
import { people, productCard, signIn } from "./fixtures";

const shown = { visible: true } as const;
const form = (page: Page, name: string) => page.getByRole("form", { name }).filter(shown);
const text = (page: Page, value: string | RegExp) => page.getByText(value).filter(shown);
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" }).filter(shown);

test("search: Cmd K finds a project and a product, and Quick View adds a product to a room", async ({ page }, testInfo) => {
  // A long flow, and the dev server compiles each page on first visit.
  test.setTimeout(300_000);
  // Each device run makes its own records, since all runs share the throwaway studio.
  const tag = `${testInfo.project.name}${Date.now().toString(36)}`.replace(/[^a-z0-9]/gi, "");
  const productName = `Oat Boucle Armchair ${tag}`;
  const projectName = `Search Check ${tag}`;
  await signIn(page, people.pm.email);

  // A supplier and one product.
  await page.goto("/suppliers/new");
  await form(page, "Supplier details").getByLabel("Supplier Name").fill(`Search Supplier ${tag}`);
  await form(page, "Supplier details").getByLabel("Trade Discount Off Retail (%)").fill("30");
  await button(page, "Add Supplier").click();
  await page.waitForURL(/\/suppliers\/[0-9a-f-]{36}$/);
  const supplierId = page.url().split("/").pop()!;
  await page.goto(`/catalogue/new?supplier=${supplierId}`);
  const product = form(page, "Product details");
  await product.getByLabel("Product Name").fill(productName);
  await product.getByLabel("Category").fill("Armchairs");
  await product.getByLabel("Retail Price (AUD)").fill("1800");
  await product.getByLabel("Width (mm)").fill("900");
  await product.getByLabel("Depth (mm)").fill("850");
  await product.getByLabel("Height (mm)").fill("780");
  await button(page, "Add Product").click();
  await page.waitForURL(/\/catalogue\/[0-9a-f-]{36}$/);
  const productUrl = new URL(page.url()).pathname;

  // A project with one room.
  await page.goto("/projects/new?start=scratch");
  const create = page.locator("form", { has: page.getByRole("button", { name: "Create Project" }) }).filter(shown);
  await create.getByLabel("Project Name").fill(projectName);
  await create.getByRole("button", { name: "Create Project" }).click();
  await page.waitForURL(/\/projects\/[0-9a-f-]{36}$/);
  const projectUrl = new URL(page.url()).pathname;
  // Rooms are added on the project's Rooms tab.
  await page.goto(`${projectUrl}/rooms`);
  await button(page, "Add a Room").click();
  await form(page, "Add room").getByLabel("Room Name").fill("Reading Nook");
  await form(page, "Add room").getByRole("button", { name: "Add Room" }).click();
  await expect(button(page, "Edit Reading Nook")).toBeVisible();

  // Cmd K or Ctrl K opens Search from anywhere. Arrows move through results and Enter opens one.
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { level: 1 }).filter(shown)).toBeVisible();
  const palette = page.getByRole("dialog", { name: "Search" });
  // The shortcut is listened for once the page has finished loading, so keep trying until it opens.
  await expect(async () => {
    await page.keyboard.press("ControlOrMeta+k");
    await expect(palette).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 15_000 });
  const box = palette.getByRole("combobox");
  await expect(box).toBeFocused();
  await box.fill(projectName);
  await expect(palette.getByRole("option", { name: projectName, exact: true })).toBeVisible();
  const selections = palette.getByRole("option", { name: `Open Selections for ${projectName}` });
  await expect(selections).toBeVisible();
  // Results open with the first option highlighted. Move down until Open Selections is highlighted.
  for (let i = 0; i < 6 && (await selections.getAttribute("aria-selected")) !== "true"; i++) await box.press("ArrowDown");
  await expect(selections).toHaveAttribute("aria-selected", "true");
  await box.press("Enter");
  await page.waitForURL(`**${projectUrl}/schedule`);
  await expect(palette).toBeHidden();

  // "/" opens it too when not typing in a field. A product is found by a description, with its picture and price.
  await page.locator("main").click({ position: { x: 5, y: 5 } });
  await page.keyboard.press("/");
  await expect(palette).toBeVisible();
  await palette.getByRole("combobox").fill(`oat boucle armchair ${tag} under 2k`);
  const productOption = palette.getByRole("option", { name: new RegExp(productName) });
  await expect(productOption).toBeVisible();
  await expect(productOption).toContainText("$1,800");
  // Escape closes without going anywhere.
  await palette.getByRole("combobox").press("Escape");
  await expect(palette).toBeHidden();
  await expect(async () => {
    await page.keyboard.press("ControlOrMeta+k");
    await expect(palette).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 15_000 });
  await palette.getByRole("combobox").fill(productName);
  await palette.getByRole("option", { name: new RegExp(productName) }).click();
  await page.waitForURL(`**${productUrl}`);
  await expect(page.getByRole("heading", { level: 1 }).filter(shown)).toHaveText(productName);

  // A price limit below the product leaves it out of the catalogue search.
  await page.goto(`/catalogue?q=${encodeURIComponent(`armchair ${tag} under 1k`)}`);
  await expect(page.getByRole("status").filter(shown).first()).toHaveText("0 products");
  await page.goto(`/catalogue?q=${encodeURIComponent(`armchair ${tag} under 2k`)}`);
  await expect(page.getByRole("status").filter(shown).first()).toHaveText("1 product");

  // Sizes typed in the words: 90cm wide matches the 900 mm armchair, under 80 wide does not.
  await page.goto(`/catalogue?q=${encodeURIComponent(`armchair ${tag} 90cm wide`)}`);
  await expect(page.getByRole("status").filter(shown).first()).toHaveText("1 product");
  await expect(text(page, /width 85\.5 to 94\.5 cm/)).toBeVisible();
  await expect(productCard(page, productName)).toContainText("W 90 x D 85 x H 78 cm");
  await page.goto(`/catalogue?q=${encodeURIComponent(`armchair ${tag} under 80 wide`)}`);
  await expect(page.getByRole("status").filter(shown).first()).toHaveText("0 products");

  // The size fields sit under More Filters, and each shows as a chip that can be removed.
  await page.goto(`/catalogue?q=${encodeURIComponent(`armchair ${tag}`)}`);
  const filters = page.getByRole("search", { name: "Filter products" }).filter(shown);
  const more = filters.getByRole("button", { name: /More Filters/ });
  await expect(more).toHaveAttribute("aria-expanded", "false");
  await more.click();
  await expect(more).toHaveAttribute("aria-expanded", "true");
  await filters.getByLabel("Width From (cm)").fill("100");
  await expect(page.getByRole("status").filter(shown).first()).toHaveText("0 products");
  await expect(text(page, /Only products with sizes on file/).first()).toBeVisible();
  await filters.getByRole("button", { name: "Remove Width: from 100 cm" }).click();
  await expect(page.getByRole("status").filter(shown).first()).toHaveText("1 product");
  await filters.getByLabel("Depth To (cm)").fill("90");
  await expect(filters.getByRole("button", { name: "Remove Depth: up to 90 cm" })).toBeVisible();
  await expect(page.getByRole("status").filter(shown).first()).toHaveText("1 product");
  // More Filters opens by itself when one of its filters is in the address.
  await page.goto(`/catalogue?q=${encodeURIComponent(`armchair ${tag}`)}&hmax=70`);
  await expect(filters.getByRole("button", { name: /More Filters/ })).toHaveAttribute("aria-expanded", "true");
  await expect(filters.getByLabel("Height To (cm)")).toHaveValue("70");
  await expect(page.getByRole("status").filter(shown).first()).toHaveText("0 products");

  // Suggestions while typing: a supplier applies that filter, and a product opens it.
  await page.goto("/catalogue");
  const searchBox = filters.getByRole("combobox", { name: "Search", exact: true });
  await searchBox.fill(`Search Supplier ${tag}`);
  const suggestions = filters.getByRole("listbox", { name: "Suggestions" });
  const supplierOption = suggestions.getByRole("option", { name: `Search Supplier ${tag}` });
  await expect(supplierOption).toBeVisible();
  await expect(searchBox).toHaveAttribute("aria-expanded", "true");
  // Arrows move through the suggestions until the supplier is highlighted, then Enter chooses it.
  for (let i = 0; i < 12 && (await supplierOption.getAttribute("aria-selected")) !== "true"; i++) await searchBox.press("ArrowDown");
  await expect(supplierOption).toHaveAttribute("aria-selected", "true");
  await searchBox.press("Enter");
  await page.waitForURL(new RegExp(`/catalogue\\?(.*&)?supplier=${supplierId}`));
  await expect(filters.getByRole("button", { name: `Remove Supplier: Search Supplier ${tag}` })).toBeVisible();
  await expect(searchBox).toHaveValue("");
  await searchBox.fill(productName);
  await suggestions.getByRole("option", { name: new RegExp(productName) }).click();
  await page.waitForURL(`**${productUrl}`);
  await page.goto(`/catalogue?q=${encodeURIComponent(`armchair ${tag} under 2k`)}`);

  // Quick View shows prices and margin, and adds the product to a new item in the room.
  await button(page, `Quick View for ${productName}`).click();
  const panel = page.getByRole("dialog", { name: productName });
  await expect(panel).toBeVisible();
  await expect(panel).toContainText("$1,800");
  await expect(panel).toContainText("Costs You");
  await expect(panel).toContainText("$1,260");
  const add = panel.getByRole("form", { name: "Add to room" });
  await add.getByRole("button", { name: "Add to Room" }).click();
  await expect(add.getByRole("alert")).toHaveText("Choose a project");
  await add.getByLabel("Project", { exact: true }).selectOption({ label: projectName });
  await expect(add.getByLabel("Room", { exact: true })).toHaveValue(/[0-9a-f-]{36}/);
  await expect(add.getByLabel("Item", { exact: true })).toHaveValue("__new__");
  await add.getByLabel("New Item Name").fill("Armchair");
  await add.getByRole("button", { name: "Add to Room" }).click();
  await expect(text(page, "Added to Armchair in Reading Nook")).toBeVisible();
  // The new item is now offered for the next product.
  await expect(add.getByLabel("Item", { exact: true })).toContainText("Armchair");
  await panel.getByRole("button", { name: "Close" }).click();
  await expect(panel).toBeHidden();

  // The product is an option on the new item, not selected.
  await page.goto(`${projectUrl}/schedule`);
  await button(page, "1 Option").click();
  const options = page.getByRole("list", { name: "Options for Armchair" }).filter(shown);
  await expect(options).toContainText(productName);
  await expect(options.getByRole("button", { name: `Select ${productName}` })).toBeVisible();

  // The product detail link still opens the product page.
  await page.goto(`/catalogue?q=${encodeURIComponent(productName)}`);
  await productCard(page, productName).click();
  await page.waitForURL(`**${productUrl}`);
});

test("clients get no search", async ({ page }) => {
  await signIn(page, people.client.email);
  await expect(button(page, "Search")).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+k");
  await expect(page.getByRole("dialog", { name: "Search" })).toHaveCount(0);
});
