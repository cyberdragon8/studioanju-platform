import { expect, test, type Page } from "@playwright/test";
import { continuePastMargin, mailTo, people, signIn } from "./fixtures";

const shown = { visible: true } as const;
const form = (page: Page, name: string) => page.getByRole("form", { name }).filter(shown);
const text = (page: Page, value: string | RegExp) => page.getByText(value).filter(shown);
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" }).filter(shown);
const figure = (page: Page, label: string) => page.locator("dl > div", { hasText: label }).locator("dd").filter(shown).first();
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const newbie = { name: "Nina Newhire", email: "e2e-new-designer@studioanju.test" };

async function codeSignIn(page: Page, email: string) {
  const codes = () => mailTo(email).filter((m) => m.subject.includes("Sign In Code"));
  const before = codes().length;
  await page.goto("/sign-in");
  await page.getByLabel("Email Address").filter(shown).fill(email);
  await button(page, "Email Me a Code").click();
  await expect.poll(() => codes().length, { timeout: 15_000 }).toBeGreaterThan(before);
  await page.getByLabel("Sign In Code").filter(shown).fill(codes().at(-1)!.text.match(/\b(\d{6})\b/)![1]);
  await page.waitForURL("**/dashboard");
}

test("team: add a designer, change role, safeguards, and removal signs them out", async ({ page, browser }) => {
  test.setTimeout(240_000);
  await signIn(page, people.pm.email);
  await page.getByRole("link", { name: "Settings", exact: true }).filter(shown).click();
  await page.getByRole("link", { name: /^Team/ }).filter(shown).click();
  const members = page.getByRole("list", { name: "Team members" }).filter(shown);
  await expect(members).toContainText("Parker Manager (You)");
  // A row opens its details under it. Your own role cannot be changed there.
  const open = (name: string) => members.locator(":scope > li").filter({ hasText: name }).getByText(name, { exact: true }).click();
  await open("Parker Manager");
  await expect(page.getByLabel("Role for Parker Manager").filter(shown)).toBeDisabled();

  await button(page, "Send Invite").click();
  await expect(text(page, "Enter their name")).toBeVisible();
  await expect(text(page, "Enter an email address like name@example.com")).toBeVisible();
  const invite = form(page, "Add a team member");
  await invite.getByLabel("Name").fill("Devon Draft");
  await invite.getByLabel("Email Address").fill(people.pmDesigner.email);
  await button(page, "Send Invite").click();
  await expect(text(page, "That person is already on your team.")).toBeVisible();
  await invite.getByLabel("Email Address").fill(people.admin.email);
  await button(page, "Send Invite").click();
  await expect(text(page, "That email already has an account with another studio")).toBeVisible();
  await invite.getByLabel("Name").fill(newbie.name);
  await invite.getByLabel("Email Address").fill(newbie.email);
  await button(page, "Send Invite").click();
  await expect(text(page, "Added to the team and emailed")).toBeVisible();
  expect(mailTo(newbie.email).at(-1)!.subject).toBe("You Have Been Added to E2E Studio on Studio Anju");

  // The new designer can sign in and run projects, but cannot manage the team or branding.
  const context = await browser.newContext();
  const theirs = await context.newPage();
  await codeSignIn(theirs, newbie.email);
  await expect(theirs.getByRole("link", { name: "Projects", exact: true }).filter(shown)).toBeVisible();
  await expect(theirs.getByRole("link", { name: "Team", exact: true }).filter(shown)).toHaveCount(0);
  await theirs.goto("/settings/team");
  await expect(theirs).toHaveURL(/\/dashboard$/);

  // Promote them, and they gain the Team page.
  await open(newbie.name);
  await page.getByLabel(`Role for ${newbie.name}`).filter(shown).selectOption("studio_admin");
  await expect(text(page, "Role changed")).toBeVisible();
  await theirs.goto("/settings");
  await expect(theirs.getByRole("link", { name: /^Team/ }).filter(shown)).toBeVisible();
  await page.getByLabel(`Role for ${newbie.name}`).filter(shown).selectOption("designer");
  await expect(text(page, "Role changed")).toBeVisible();

  // Removing them, from their own page, ends their session at once.
  await members.getByRole("link", { name: `Open ${newbie.name}`, exact: true }).click();
  await page.waitForURL(/\/settings\/team\/[^/]+$/);
  await button(page, "Remove From Studio").click();
  await button(page, "Confirm Remove").click();
  await expect(text(page, "Removed from the team and signed out")).toBeVisible();
  await page.waitForURL(/\/settings\/team$/);
  await expect(members).not.toContainText(newbie.name);
  await theirs.goto("/projects");
  await expect(theirs).toHaveURL(/\/sign-in$/);
  await context.close();
});

test("branding: logo upload is checked by content and served publicly", async ({ page, browser }) => {
  await signIn(page, people.pm.email);
  await page.goto("/settings/branding");
  const light = page.getByLabel("Replace Logo for Light Backgrounds").filter(shown);
  await light.setInputFiles({ name: "logo.svg", mimeType: "image/svg+xml", buffer: Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>") });
  await expect(text(page, "Upload a PNG, JPG or WebP")).toBeVisible();
  await light.setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: Buffer.from("<svg>pretending to be a png</svg>") });
  await expect(text(page, "Upload a PNG, JPG or WebP")).toBeVisible();
  await light.setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: png });
  await expect(text(page, "Logo replaced")).toBeVisible();
  const src = await page.getByAltText("E2E Studio logo on a light background").filter(shown).getAttribute("src");
  expect(src).toMatch(/^\/api\/branding\/[0-9a-f-]{36}\/light\?v=/);

  // Logos appear on client presentations and emails, so they load without signing in.
  const anonymous = await (await browser.newContext()).newPage();
  const response = await anonymous.request.get(src!);
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toBe("image/png");
  expect((await anonymous.request.get(src!.replace("/light", "/secret"))).status()).toBe(404);
  // Only a studio admin can replace it.
  expect((await anonymous.request.post("/api/branding/logo", { multipart: { which: "light", file: { name: "x.png", mimeType: "image/png", buffer: png } } })).status()).toBe(403);
});

test("client pricing: markup, discount and an exact price on one item", async ({ page }) => {
  test.setTimeout(240_000);
  await signIn(page, people.pm.email);
  await page.goto("/suppliers/new");
  await form(page, "Supplier details").getByLabel("Supplier Name").fill("Pricing Policy Supplier");
  await form(page, "Supplier details").getByLabel("Trade Discount (%)").fill("40");
  await button(page, "Add Supplier").click();
  await page.waitForURL(/\/suppliers\/[0-9a-f-]{36}$/);
  await page.goto(`/catalogue/new?supplier=${page.url().split("/").pop()}`);
  await form(page, "Product details").getByLabel("Product Name").fill("Policy Test Table");
  await form(page, "Product details").getByLabel("Retail Price (AUD)").fill("5500");
  await button(page, "Add Product").click();
  await page.waitForURL(/\/catalogue\/[0-9a-f-]{36}$/);

  await page.goto("/projects/new?start=scratch");
  const create = page.locator("form", { has: page.getByRole("button", { name: "Create Project" }) }).filter(shown);
  await create.getByLabel("Project Name").fill("Pricing Policy Check");
  await create.getByRole("button", { name: "Create Project" }).click();
  await page.waitForURL(/\/projects\/[0-9a-f-]{36}$/);
  const projectUrl = page.url();
  // Rooms are added on the project's Rooms tab.
  await page.goto(`${projectUrl}/rooms`);
  await button(page, "Add a Room").click();
  await form(page, "Add room").getByLabel("Room Name").fill("Dining");
  await form(page, "Add room").getByRole("button", { name: "Add Room" }).click();
  await expect(button(page, "Edit Dining")).toBeVisible();
  await page.goto(`${projectUrl}/schedule`);
  await button(page, "Add an item to Dining").click();
  await form(page, "Add item").getByLabel("What Is Needed").fill("Dining Table");
  await form(page, "Add item").getByRole("button", { name: "Add Item" }).click();
  await button(page, "0 Options").click();
  const search = page.getByRole("search", { name: "Search the catalogue" }).filter(shown);
  await search.getByLabel("Add a Product From the Catalogue").fill("policy test table");
  await search.getByRole("button", { name: "Search" }).click();
  await button(page, "Add Policy Test Table as an option").click();
  await button(page, "Select Policy Test Table").click();

  // Retail: $5,500 sold, $3,300 cost, margin before GST $2,000.
  await expect(text(page, "Client prices on this project are the retail price")).toBeVisible();
  await expect(figure(page, "Selected So Far")).toHaveText("$5,500");
  await expect(figure(page, "Invoiced Margin")).toHaveText("$2,000");

  // Cost plus 30%: $4,290 sold, margin before GST $900.
  const setPolicy = async (policy: string, percent: string) => {
    await page.goto(`${projectUrl}/edit`);
    await page.getByLabel("Client Prices Are").filter(shown).selectOption(policy);
    if (percent) await page.getByLabel(policy === "markup" ? "Markup on Trade Cost (%)" : "Discount Off Retail (%)").filter(shown).fill(percent);
    await button(page, "Save Project").click();
  };
  await page.goto(`${projectUrl}/edit`);
  await page.getByLabel("Client Prices Are").filter(shown).selectOption("markup");
  await button(page, "Save Project").click();
  await expect(text(page, "Enter the percentage to use")).toBeVisible();
  await page.getByLabel("Markup on Trade Cost (%)").filter(shown).fill("30");
  await button(page, "Save Project").click();
  // Cost plus 30% earns 23% of the price, under the 25% target, so the margin check asks for a reason.
  expect(await continuePastMargin(page)).toBe(true);
  await page.waitForURL(/\/projects\/[0-9a-f-]{36}$/);
  await page.goto(`${projectUrl}/schedule`);
  await expect(text(page, "Client prices on this project are trade cost plus 30%")).toBeVisible();
  await expect(figure(page, "Selected So Far")).toHaveText("$4,290");
  await expect(figure(page, "Trade Cost")).toHaveText("$3,300");
  await expect(figure(page, "Invoiced Margin")).toHaveText("$900");

  // Retail less 10%: $4,950 sold, margin before GST $1,500. A discount over 90% is refused.
  await page.goto(`${projectUrl}/edit`);
  await page.getByLabel("Client Prices Are").filter(shown).selectOption("discount");
  await page.getByLabel("Discount Off Retail (%)").filter(shown).fill("95");
  await button(page, "Save Project").click();
  await expect(text(page, "A discount off retail can be 90% at most")).toBeVisible();
  await setPolicy("discount", "10");
  await page.waitForURL(/\/projects\/[0-9a-f-]{36}$/);
  await page.goto(`${projectUrl}/schedule`);
  await expect(figure(page, "Selected So Far")).toHaveText("$4,950");
  await expect(figure(page, "Invoiced Margin")).toHaveText("$1,500");

  // An exact price on the item wins: $4,400 sold, margin before GST $1,000.
  await button(page, "1 Option").click();
  await button(page, "Edit Item").click();
  await form(page, "Edit item").getByLabel("Client Price Each (AUD)").fill("lots");
  await form(page, "Edit item").getByRole("button", { name: "Save Item" }).click();
  await expect(text(page, "Enter an amount like 45000 or 45,000.50")).toBeVisible();
  await form(page, "Edit item").getByLabel("Client Price Each (AUD)").fill("4400");
  await form(page, "Edit item").getByRole("button", { name: "Save Item" }).click();
  await expect(figure(page, "Selected So Far")).toHaveText("$4,400");
  await expect(figure(page, "Invoiced Margin")).toHaveText("$1,000");
});

test("client pricing: a designer cannot change the policy", async ({ page }) => {
  await signIn(page, people.pmDesigner.email);
  await page.goto("/projects/new?start=scratch");
  await expect(page.getByLabel("Client Prices Are").filter(shown)).toHaveAttribute("aria-disabled", "true");
});

test("renders: one item can be changed in a finished render, and furniture can be placed on the plan", async ({ page }) => {
  test.setTimeout(300_000);
  await signIn(page, people.pm.email);
  await page.goto("/suppliers/new");
  await form(page, "Supplier details").getByLabel("Supplier Name").fill("Render Change Supplier");
  await button(page, "Add Supplier").click();
  await page.waitForURL(/\/suppliers\/[0-9a-f-]{36}$/);
  await page.goto(`/catalogue/new?supplier=${page.url().split("/").pop()}`);
  const product = form(page, "Product details");
  await product.getByLabel("Product Name").fill("Change Test Sofa");
  await product.getByLabel("Retail Price (AUD)").fill("4000");
  await product.getByLabel("Width (mm)").fill("2400");
  await product.getByLabel("Depth (mm)").fill("950");
  await product.getByLabel("Height (mm)").fill("800");
  await button(page, "Add Product").click();
  await page.waitForURL(/\/catalogue\/[0-9a-f-]{36}$/);

  await page.goto("/projects/new?start=scratch");
  const create = page.locator("form", { has: page.getByRole("button", { name: "Create Project" }) }).filter(shown);
  await create.getByLabel("Project Name").fill("Render Change Check");
  await create.getByRole("button", { name: "Create Project" }).click();
  await page.waitForURL(/\/projects\/[0-9a-f-]{36}$/);
  const projectUrl = page.url();
  // Rooms are added on the project's Rooms tab.
  await page.goto(`${projectUrl}/rooms`);
  await button(page, "Add a Room").click();
  await form(page, "Add room").getByLabel("Room Name").fill("Lounge");
  await form(page, "Add room").getByRole("button", { name: "Add Room" }).click();
  await expect(button(page, "Edit Lounge")).toBeVisible();
  await page.goto(`${projectUrl}/schedule`);
  await button(page, "Add an item to Lounge").click();
  await form(page, "Add item").getByLabel("What Is Needed").fill("Sofa");
  await form(page, "Add item").getByRole("button", { name: "Add Item" }).click();
  await button(page, "0 Options").click();
  const search = page.getByRole("search", { name: "Search the catalogue" }).filter(shown);
  await search.getByLabel("Add a Product From the Catalogue").fill("change test sofa");
  await search.getByRole("button", { name: "Search" }).click();
  await button(page, "Add Change Test Sofa as an option").click();
  await button(page, "Select Change Test Sofa").click();

  // A first render, then change one item in it.
  await page.goto(`${projectUrl}/renders`);
  await button(page, "Make Render").click();
  await page.waitForURL(/\/renders\/[0-9a-f-]{36}$/);
  const firstUrl = page.url();
  await expect(page.getByRole("img", { name: "Render of Lounge" }).filter(shown)).toBeVisible({ timeout: 40_000 });
  await button(page, "Change This Item").click();
  await expect(text(page, "Choose the item to change")).toBeVisible();
  await page.getByLabel("Item to Change").filter(shown).selectOption({ label: "Sofa: Change Test Sofa" });
  await button(page, "Change This Item").click();
  await page.waitForURL((url) => /\/renders\/[0-9a-f-]{36}$/.test(url.pathname) && url.toString() !== firstUrl);
  await expect(page.getByRole("img", { name: "Before the Change" }).filter(shown)).toBeVisible({ timeout: 40_000 });
  await expect(page.getByRole("img", { name: "Render of Lounge" }).filter(shown)).toBeVisible();
  await page.getByText("Show the Full Instruction Used").filter(shown).click();
  await expect(text(page, /Change one thing only: the sofa\. Replace it with this product: Change Test Sofa/)).toBeVisible();
  await expect(text(page, /Keep everything else exactly as it is in image 1/)).toBeVisible();
  await page.goto(`${projectUrl}/renders`);
  await expect(page.getByRole("link", { name: /Version 2/ }).filter(shown)).toContainText("One item changed");

  // Deleting the first render keeps the picture the changed version was made from.
  await page.goto(firstUrl);
  await button(page, "Delete This Render").click();
  await button(page, "Confirm Delete").click();
  await page.waitForURL(/\/renders$/);
  await page.getByRole("link", { name: /Version 1/ }).filter(shown).click();
  await expect(page.getByRole("img", { name: "Before the Change" }).filter(shown)).toBeVisible();
  const before = await page.request.get(`/api/renders/${page.url().split("/").pop()}/image?which=base`);
  expect(before.status()).toBe(200);

  // The selected sofa can be placed on a plan at its true size, turned, and is kept after a reload.
  await page.goto(`${projectUrl}/plans`);
  await page.getByLabel("Plan Name", { exact: true }).filter(shown).fill("Layout");
  await button(page, "Or Draw the Plan Yourself").click();
  await page.waitForURL(/\/plans\/[0-9a-f-]{36}$/);
  await button(page, "Place Furniture").click();
  await button(page, "Place Sofa on the plan").click();
  await expect(button(page, "Piece Sofa, 2.4 m by 0.95 m")).toBeVisible();
  await expect(text(page, /1 piece of furniture/)).toBeVisible();
  await button(page, "Turn a Quarter").click();
  await expect(text(page, "Rotation, 90 degrees")).toBeVisible();
  await expect(text(page, "Layout saved.")).toBeVisible({ timeout: 15_000 });
  await button(page, "Edit Plan").click();
  await button(page, "Draw a Wall").click();
  const drawing = page.getByRole("group", { name: "Floor plan drawing" }).filter(shown);
  const box = (await drawing.boundingBox())!;
  // Near the top, so both clicks land on screen on a tall drawing.
  await page.mouse.click(box.x + box.width * 0.1, box.y + box.height * 0.1);
  await page.mouse.click(box.x + box.width * 0.6, box.y + box.height * 0.11);
  await button(page, "Save Plan").click();
  await expect(text(page, "Plan saved")).toBeVisible();
  await page.reload();
  await button(page, "Place Furniture").click();
  await button(page, "Piece Sofa, 2.4 m by 0.95 m").focus();
  await page.keyboard.press("Enter");
  await expect(text(page, "Rotation, 90 degrees")).toBeVisible();
  await page.getByRole("link", { name: "View in 3D" }).filter(shown).click();
  await expect(text(page, "1 placed piece is shown as a block at its true size, where you put it on the plan.")).toBeVisible({ timeout: 30_000 });
});
