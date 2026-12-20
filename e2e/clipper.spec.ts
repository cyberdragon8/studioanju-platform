import { expect, test, type Page } from "@playwright/test";
import { people, projectTab, settled, signIn } from "./fixtures";

// Add From a Link, Refresh From the Supplier Page and the Web Clipper's API.
//
// The supplier pages here are pretend ones the app serves itself, under /api/clipper/test-page, switched on
// for these tests by CLIPPER_TEST_PAGES=1 (see playwright.config.ts). No real website is visited.

const shown = { visible: true } as const;
const form = (page: Page, name: string) => page.getByRole("form", { name }).filter(shown);
const text = (page: Page, value: string | RegExp) => page.getByText(value).filter(shown);
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name }).filter(shown);
const link = (page: Page, name: string | RegExp) => page.getByRole("link", { name }).filter(shown);

const extensionOrigin = `chrome-extension://${"abcdefghijklmnop".repeat(2)}`;

test("clipper: add from a link, refresh from the supplier page, and clip with a token", async ({ page, request, baseURL }) => {
  test.setTimeout(360_000);
  const pages = `${baseURL}/api/clipper/test-page`;
  const setPage = (data: { price?: string; inStock?: boolean }) => request.put(`${pages}/state`, { data });
  await setPage({ price: "2450.00", inStock: true });

  await signIn(page, people.pm.email);

  // A supplier whose website is where the pretend pages live, at 30% off retail.
  await page.goto("/suppliers/new");
  await form(page, "Supplier details").getByLabel("Supplier Name").fill("Clipper Fieldwork");
  await form(page, "Supplier details").getByLabel("Website").fill(baseURL!);
  await form(page, "Supplier details").getByLabel("Trade Discount (%)").fill("30");
  await button(page, "Add Supplier").click();
  await page.waitForURL(/\/suppliers\/[0-9a-f-]{36}$/);

  // A project with one room and one item to send products to.
  await page.goto("/projects/new?start=scratch");
  const create = page.locator("form", { has: page.getByRole("button", { name: "Create Project" }) }).filter(shown);
  await create.getByLabel("Project Name").fill("Clipper Check");
  await create.getByRole("button", { name: "Create Project" }).click();
  await page.waitForURL(/\/projects\/[0-9a-f-]{36}$/);
  const projectId = page.url().split("/").pop()!;
  await projectTab(page, "Rooms").click();
  await page.waitForURL(/\/rooms$/);
  await button(page, "Add a Room").click();
  await form(page, "Add room").getByLabel("Room Name").fill("Dining Room");
  await form(page, "Add room").getByRole("button", { name: "Add Room" }).click();
  await expect(button(page, "Edit Dining Room")).toBeVisible();
  await projectTab(page, "Selections").click();
  await page.waitForURL(/\/schedule$/);
  await button(page, "Add an item to Dining Room").click();
  await form(page, "Add item").getByLabel("What Is Needed").fill("Dining Table");
  await form(page, "Add item").getByRole("button", { name: "Add Item" }).click();
  await expect(text(page, "Item added")).toBeVisible();

  // ----- Add From a Link, from the catalogue -----
  await page.goto("/catalogue");
  await button(page, "Add Products").click();
  await page.getByRole("menuitem", { name: /Add From a Link/ }).filter({ visible: true }).click();
  await page.waitForURL(/\/catalogue\/add-from-link$/);
  await settled(page);
  const paste = form(page, "Product link");

  // Not a link, an internal address and a site that refuses are each explained, and nothing is fetched or saved.
  await paste.getByLabel("Product Page Link").fill("fieldwork");
  await paste.getByRole("button", { name: "Read the Page" }).click();
  await expect(text(page, "Paste the full link to the product's page")).toBeVisible();
  await paste.getByLabel("Product Page Link").fill("http://169.254.169.254/latest/meta-data/");
  await paste.getByRole("button", { name: "Read the Page" }).click();
  await expect(text(page, "That address cannot be reached.")).toBeVisible();
  await paste.getByLabel("Product Page Link").fill("file:///etc/passwd");
  await paste.getByRole("button", { name: "Read the Page" }).click();
  await expect(text(page, "Paste the full link to the product's page")).toBeVisible();
  await paste.getByLabel("Product Page Link").fill(`${pages}/refused`);
  await paste.getByRole("button", { name: "Read the Page" }).click();
  await expect(text(page, "The Site Did Not Allow It")).toBeVisible();
  await expect(text(page, /would not let this page be read automatically \(it answered 403\)/)).toBeVisible();
  await expect(link(page, "Enter the Product by Hand")).toBeVisible();

  // A page with product data fills the review form.
  await paste.getByLabel("Product Page Link").fill(`${pages}/oak-table`);
  await paste.getByRole("button", { name: "Read the Page" }).click();
  const review = form(page, "Review product");
  await expect(review.getByLabel("Product Name")).toHaveValue("Harbour Oak Dining Table");
  await expect(review.getByLabel("Brand")).toHaveValue("Fieldwork");
  await expect(review.getByLabel("Product Code")).toHaveValue("HB-DT-220");
  await expect(review.getByLabel("Retail Price (AUD)")).toHaveValue("2450");
  await expect(review.getByLabel("Width (mm)")).toHaveValue("2200");
  await expect(review.getByLabel("Materials")).toHaveValue("Solid American oak");
  await expect(review.getByLabel("Colour")).toHaveValue("Natural Oak");
  await expect(review.getByText("Matched from the link's website")).toBeVisible();
  await expect(review.getByRole("list", { name: "Pictures found on the page" }).getByRole("listitem")).toHaveCount(3);
  await expect(review.getByText("Specification Sheet", { exact: true })).toBeVisible();
  await expect(review.getByText("Care Guide", { exact: true })).toBeVisible();

  // The shared checks run in the browser before anything is sent.
  await review.getByLabel("Product Name").fill("");
  await review.getByLabel("Retail Price (AUD)").fill("lots");
  await review.getByRole("button", { name: "Save to the Catalogue" }).click();
  await expect(text(page, "Enter the product name")).toBeVisible();
  await expect(text(page, "Enter an amount like 45000 or 45,000.50")).toBeVisible();
  await review.getByLabel("Product Name").fill("Harbour Oak Dining Table");
  await review.getByLabel("Retail Price (AUD)").fill("2450");
  await review.getByLabel("Finish").fill("Hardwax oil");
  // Leave the third picture out, and keep the trade price empty so the supplier's 30% applies.
  await review.getByRole("list", { name: "Pictures found on the page" }).getByRole("listitem").nth(2).getByRole("checkbox").uncheck();
  await review.getByRole("button", { name: "Save to the Catalogue" }).click();
  await page.waitForURL(/\/catalogue\/[0-9a-f-]{36}$/);

  await expect(page.getByRole("heading", { level: 1 }).filter(shown)).toHaveText("Harbour Oak Dining Table");
  await expect(text(page, /Added From a Link by Parker Manager/)).toBeVisible();
  await expect(text(page, `${pages}/oak-table`).first()).toBeVisible();
  await expect(text(page, "Hardwax oil")).toBeVisible();
  await expect(text(page, "Supplier discount, 30% off retail")).toBeVisible();
  await expect(page.getByRole("list", { name: "Specification files" }).filter(shown).getByRole("listitem")).toHaveCount(2);

  // ----- Refresh From the Supplier Page -----
  await settled(page);
  await button(page, "Refresh From the Supplier Page").click();
  await expect(text(page, /Nothing has changed/)).toBeVisible({ timeout: 30_000 });

  await setPage({ price: "2695.00", inStock: false });
  await button(page, "Refresh From the Supplier Page").click();
  const changes = page.getByRole("region", { name: "Changes on the supplier's page" }).filter(shown);
  await expect(changes).toBeVisible({ timeout: 30_000 });
  await expect(changes).toContainText("Retail Price");
  await expect(changes).toContainText("$2,450");
  await expect(changes).toContainText("$2,695");
  await expect(changes).toContainText("Out of stock");
  // Ignoring changes nothing.
  await changes.getByRole("button", { name: "Ignore" }).click();
  await expect(changes).toHaveCount(0);
  await expect(text(page, "out of stock")).toHaveCount(0);

  // Accepting the price but not the availability.
  await button(page, "Refresh From the Supplier Page").click();
  await expect(changes).toBeVisible({ timeout: 30_000 });
  await changes.getByRole("checkbox", { name: "Accept the new availability" }).uncheck();
  await changes.getByRole("button", { name: "Accept Ticked Changes" }).click();
  await expect(text(page, "1 change saved")).toBeVisible();
  const history = page.locator("section", { has: page.getByRole("heading", { name: "Price History" }) }).filter(shown);
  await expect(history).toContainText("$2,695");
  await expect(history).toContainText("$2,450");
  await expect(history).toContainText("from the supplier's website");
  await expect(text(page, ", out of stock")).toHaveCount(0);

  // The same link again is recognised and nothing is doubled up.
  await page.goto(`/catalogue/add-from-link?url=${encodeURIComponent(`${pages}/oak-table`)}`);
  await settled(page);
  await form(page, "Product link").getByRole("button", { name: "Read the Page" }).click();
  await expect(text(page, /This link is already in your catalogue as/)).toBeVisible();

  // ----- Add From a Link, from a project item's options -----
  await page.goto(`/projects/${projectId}/schedule`);
  await settled(page);
  await button(page, "0 Options").click();
  await link(page, "Add a product from a link for Dining Table").click();
  await page.waitForURL(/\/catalogue\/add-from-link\?project=/);
  await settled(page);
  await expect(text(page, /added as an option for Dining Table in Dining Room, Clipper Check/)).toBeVisible();
  await form(page, "Product link").getByLabel("Product Page Link").fill(`${pages}/preview-only`);
  await form(page, "Product link").getByRole("button", { name: "Read the Page" }).click();
  await expect(review.getByLabel("Product Name")).toHaveValue("Dune Linen Armchair");
  // The page prices in New Zealand dollars, so the price is left for the designer.
  await expect(review.getByLabel("Retail Price (AUD)")).toHaveValue("");
  await expect(review.getByText("The page shows NZD 1890.00. Enter it in Australian dollars")).toBeVisible();
  await review.getByLabel("Retail Price (AUD)").fill("1750");
  await review.getByLabel("Trade Price (AUD)").fill("1100");
  await expect(review.getByRole("checkbox", { name: /Also Add as an Option for Dining Table/ })).toBeChecked();
  await review.getByRole("button", { name: "Save and Add to the Item" }).click();
  await page.waitForURL(/\/schedule$/);
  await button(page, "1 Option").click();
  const options = page.getByRole("list", { name: "Options for Dining Table" }).filter(shown);
  await expect(options).toContainText("Dune Linen Armchair");
  await expect(options).toContainText("$1,750 each, costs you $1,100");

  // ----- Web Clipper page and API -----
  const session = `${baseURL}/api/clipper/session`;
  expect((await request.get(session)).status()).toBe(401);
  expect((await request.get(session, { headers: { Authorization: "Bearer sac_not-a-real-token" } })).status()).toBe(401);

  // The old address in the account menu redirects to the catalogue's Web Clipper tab.
  await page.goto("/settings/clipper");
  await page.waitForURL(/\/catalogue\/clipper$/);
  await settled(page);
  await expect(page.getByRole("heading", { level: 1 }).filter(shown)).toHaveText("Web Clipper");
  await expect(page.getByRole("navigation", { name: "Catalogue views" }).getByRole("link", { name: "Web Clipper" }).filter(shown)).toHaveAttribute("aria-current", "page");
  await expect(link(page, "Download")).toHaveAttribute("href", "/downloads/studio-anju-web-clipper.zip");
  expect((await request.get(`${baseURL}/downloads/studio-anju-web-clipper.zip`)).status()).toBe(200);
  await expect(link(page, "Connect")).toHaveAttribute("href", "/catalogue/clipper/connect");
  await expect(text(page, "No browsers connected yet.")).toBeVisible();
  // One click Connect needs the extension, so the paste fallback is used here. The name starts as this browser's.
  await page.getByText("Connect by Pasting a Key").filter(shown).click();
  await form(page, "Make a key").getByLabel("Connection Name").fill("");
  await form(page, "Make a key").getByRole("button", { name: "Make a Key" }).click();
  await expect(text(page, "Give the connection a name, such as Work Laptop")).toBeVisible();
  await form(page, "Make a key").getByLabel("Connection Name").fill("E2E Laptop");
  await form(page, "Make a key").getByRole("button", { name: "Make a Key" }).click();
  const token = (await page.getByTestId("new-clipper-token").filter(shown).textContent())!.trim();
  expect(token).toMatch(/^sac_[A-Za-z0-9_-]{43}$/);
  const tokens = page.getByRole("list", { name: "Your connections" }).filter(shown);
  await expect(tokens).toContainText("E2E Laptop");
  await expect(tokens).toContainText("Not used yet");
  // The token is shown once.
  await button(page, "Done").click();
  await expect(page.getByTestId("new-clipper-token")).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText(token);

  // The token signs the extension in. The request fixture carries no cookies, so only the token counts.
  const auth = { Authorization: `Bearer ${token}` };
  const who = await request.get(`${session}?url=${encodeURIComponent(`${pages}/oak-table`)}`, { headers: { ...auth, Origin: extensionOrigin } });
  expect(who.status()).toBe(200);
  expect(who.headers()["access-control-allow-origin"]).toBe(extensionOrigin);
  const info = await who.json();
  expect(info.user.name).toBe("Parker Manager");
  expect(info.existing.name).toBe("Harbour Oak Dining Table");
  const supplier = info.suppliers.find((s: { name: string }) => s.name === "Clipper Fieldwork");
  expect(info.matchedSupplierId).toBe(supplier.id);
  expect(info.projects.some((p: { id: string }) => p.id === projectId)).toBe(true);

  // Another website may not use the token, and is given no cross-site permission.
  const elsewhere = await request.get(session, { headers: { ...auth, Origin: "https://elsewhere.example.com" } });
  expect(elsewhere.status()).toBe(403);
  expect(elsewhere.headers()["access-control-allow-origin"]).toBeUndefined();
  const preflight = await request.fetch(`${baseURL}/api/clipper/clip`, { method: "OPTIONS", headers: { Origin: extensionOrigin, "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "authorization,content-type" } });
  expect(preflight.status()).toBe(204);
  expect(preflight.headers()["access-control-allow-origin"]).toBe(extensionOrigin);
  expect((await request.fetch(`${baseURL}/api/clipper/clip`, { method: "OPTIONS", headers: { Origin: "https://elsewhere.example.com" } })).status()).toBe(403);

  // The project's rooms and items, for the extension's lists.
  const rooms = await (await request.get(`${baseURL}/api/clipper/projects/${projectId}`, { headers: auth })).json();
  expect(rooms.rooms).toHaveLength(1);
  expect(rooms.rooms[0].name).toBe("Dining Room");
  const slotId = rooms.rooms[0].items.find((i: { name: string }) => i.name === "Dining Table").id;
  expect((await request.get(`${baseURL}/api/clipper/projects/00000000-0000-4000-8000-000000000000`, { headers: auth })).status()).toBe(404);

  // A clip is checked the same way as the form.
  const product = { url: "https://clips.example.com/products/ridge-stoneware-lamp", name: "Ridge Stoneware Lamp", brand: "Ridge", category: "Lighting", description: "Hand thrown stoneware base.", sku: "RSL-1", retail: "640", trade: "", widthMm: "300", depthMm: "300", heightMm: "450", materials: "Stoneware", colour: "Chalk", finish: "Matte glaze", leadTime: "2 weeks", images: [], documents: [], supplierId: "", newSupplierName: "Ridge Ceramics", projectId, slotId };
  const bad = await request.post(`${baseURL}/api/clipper/clip`, { headers: auth, data: { destination: "item", product: { ...product, url: "javascript:alert(1)", retail: "lots", images: ["file:///etc/passwd"] } } });
  expect(bad.status()).toBe(400);
  expect(Object.keys((await bad.json()).fieldErrors).sort()).toEqual(["images", "retail", "url"]);
  expect((await request.post(`${baseURL}/api/clipper/clip`, { headers: auth, data: "not json" })).status()).toBe(400);
  expect((await request.post(`${baseURL}/api/clipper/clip`, { data: { destination: "catalogue", product } })).status()).toBe(401);

  const clipped = await request.post(`${baseURL}/api/clipper/clip`, { headers: auth, data: { destination: "item", product } });
  expect(clipped.status()).toBe(201);
  const saved = await clipped.json();
  expect(saved).toMatchObject({ created: true, addedToItem: true, itemName: "Dining Table" });
  // Sending the same page again changes nothing.
  const again = await request.post(`${baseURL}/api/clipper/clip`, { headers: auth, data: { destination: "catalogue", product } });
  expect(again.status()).toBe(200);
  expect(await again.json()).toMatchObject({ created: false, addedToItem: false, productId: saved.productId });

  await page.goto(saved.productPath);
  await expect(page.getByRole("heading", { level: 1 }).filter(shown)).toHaveText("Ridge Stoneware Lamp");
  await expect(text(page, /Added With the Web Clipper by Parker Manager/)).toBeVisible();
  await expect(text(page, "Matte glaze")).toBeVisible();
  await expect(text(page, /Ridge Ceramics/).first()).toBeVisible();
  await page.goto(`/projects/${projectId}/schedule`);
  await settled(page);
  await button(page, "2 Options").click();
  await expect(page.getByRole("list", { name: "Options for Dining Table" }).filter(shown)).toContainText("Ridge Stoneware Lamp");

  // The token shows as used, and stops working the moment it is revoked. The clip is listed under Recent Clips.
  await page.goto("/catalogue/clipper");
  await settled(page);
  await expect(page.getByRole("list", { name: "Your connections" }).filter(shown)).toContainText("Last used");
  await button(page, "Disconnect E2E Laptop").click();
  await button(page, "Confirm Disconnect").click();
  await expect(text(page, "Disconnected")).toBeVisible();
  await expect(text(page, "No browsers connected yet.")).toBeVisible();
  expect((await request.get(session, { headers: auth })).status()).toBe(401);
  expect((await request.post(`${baseURL}/api/clipper/clip`, { headers: auth, data: { destination: "catalogue", product } })).status()).toBe(401);

  // Clients never reach any of it.
  await setPage({ price: "2450.00", inStock: true });
  await page.context().clearCookies();
  await signIn(page, people.client.email);
  await page.goto("/catalogue/clipper");
  await expect(page).not.toHaveURL(/\/catalogue\/clipper/);
  await page.goto("/catalogue/add-from-link");
  await expect(page).not.toHaveURL(/\/catalogue\/add-from-link/);
});
