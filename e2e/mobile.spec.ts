import { writeFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { people, signIn } from "./fixtures";

// Runs on a phone and on an upright tablet. Builds a small project using the touch layout, then opens every
// main screen and checks that nothing runs off the side of the screen and that controls are big enough to tap.

const shown = { visible: true } as const;
const form = (page: Page, name: string) => page.getByRole("form", { name }).filter(shown);
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" }).filter(shown);

type Finding = { path: string; kind: "overflow" | "small"; what: string };

async function inspect(page: Page, path: string): Promise<Finding[]> {
  return page.evaluate((path) => {
    const findings: { path: string; kind: "overflow" | "small"; what: string }[] = [];
    const width = document.documentElement.clientWidth;
    const describe = (el: Element) => `${el.tagName.toLowerCase()}${el.getAttribute("aria-label") ? `[${el.getAttribute("aria-label")}]` : ""} "${(el.textContent ?? "").trim().slice(0, 40)}" .${String(el.className).slice(0, 60)}`;
    const visible = (el: Element) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden";
    };
    // Something inside a box that scrolls sideways on its own is fine. The page itself must not scroll sideways.
    const insideScroller = (el: Element) => {
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) if (["auto", "scroll", "hidden", "clip"].includes(getComputedStyle(p).overflowX)) return true;
      return false;
    };
    if (document.documentElement.scrollWidth > width + 1) {
      const wide = [...document.querySelectorAll("body *")].filter((el) => visible(el) && el.getBoundingClientRect().right > width + 1 && !insideScroller(el) && !el.closest("dialog:not([open])"));
      // Report the innermost offenders only.
      for (const el of wide.filter((el) => !wide.some((other) => other !== el && el.contains(other))).slice(0, 4)) findings.push({ path, kind: "overflow", what: `${describe(el)} right=${Math.round(el.getBoundingClientRect().right)} of ${width}` });
      if (!wide.length) findings.push({ path, kind: "overflow", what: `page is ${document.documentElement.scrollWidth} wide on a ${width} screen` });
    }
    // Buttons, fields and menu links need a comfortable tap height. Links inside a sentence are exempt.
    for (const el of document.querySelectorAll("button, select, input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=file]), summary, nav a")) {
      if (!visible(el) || el.closest("[data-nextjs-dev-tools-button], nextjs-portal, [data-sonner-toaster]")) continue;
      const r = el.getBoundingClientRect();
      const after = el.matches("[aria-label='More information']") ? 20 : 0;
      if (r.height + after < 40) findings.push({ path, kind: "small", what: `${describe(el)} ${Math.round(r.height)}px high` });
    }
    return findings;
  }, path);
}

test("every main screen fits and is comfortable to use by touch", async ({ page }, testInfo) => {
  test.setTimeout(600_000);
  const tag = testInfo.project.name;
  await signIn(page, people.pm.email);

  // The menu opens as a panel, shows every section and closes when one is chosen.
  await expect(page.getByRole("navigation", { name: "Main" }).filter(shown)).toHaveCount(0);
  await button(page, "Menu").click();
  const menu = page.getByRole("dialog", { name: "Menu" });
  await expect(menu).toBeVisible();
  for (const name of ["Dashboard", "Projects", "Clients", "Catalogue", "Suppliers", "Team", "Branding", "Accounting", "Security", "Help"]) await expect(menu.getByRole("link", { name, exact: true })).toBeVisible();
  await expect(menu.getByText("Parker Manager")).toBeVisible();
  await expect(menu.getByRole("button", { name: "Sign Out" })).toBeVisible();
  if (process.env.MOBILE_SHOTS) await page.screenshot({ path: `${process.env.MOBILE_SHOTS}/${tag}-menu.png` });
  await menu.getByRole("link", { name: "Suppliers", exact: true }).click();
  await page.waitForURL(/\/suppliers$/);
  await expect(menu).toBeHidden();
  await button(page, "Menu").click();
  await menu.getByRole("button", { name: "Close" }).click();
  await expect(menu).toBeHidden();

  // Build a small project by touch layout: supplier, product, project, room, item, selection, plan.
  await page.goto("/suppliers/new");
  await form(page, "Supplier details").getByLabel("Supplier Name").fill(`Touch Supplier ${tag}`);
  await button(page, "Add Supplier").click();
  await page.waitForURL(/\/suppliers\/[0-9a-f-]{36}$/);
  const supplierUrl = new URL(page.url()).pathname;
  await page.goto(`/catalogue/new?supplier=${supplierUrl.split("/").pop()}`);
  await form(page, "Product details").getByLabel("Product Name").fill(`Touch Sofa ${tag}`);
  await form(page, "Product details").getByLabel("Retail Price (AUD)").fill("4200");
  await form(page, "Product details").getByLabel("Width (mm)").fill("2400");
  await form(page, "Product details").getByLabel("Depth (mm)").fill("950");
  await button(page, "Add Product").click();
  await page.waitForURL(/\/catalogue\/[0-9a-f-]{36}$/);
  const productUrl = new URL(page.url()).pathname;

  await page.goto("/projects/new?start=scratch");
  const create = page.locator("form", { has: page.getByRole("button", { name: "Create Project" }) }).filter(shown);
  await create.getByLabel("Project Name").fill(`Touch Project With a Fairly Long Name ${tag}`);
  await create.getByLabel("Client", { exact: true }).selectOption({ label: "Add a New Client" });
  await create.getByLabel("New Client Name").fill(`Touch Client ${tag}`);
  await create.getByRole("button", { name: "Create Project" }).click();
  await page.waitForURL(/\/projects\/[0-9a-f-]{36}$/);
  const project = new URL(page.url()).pathname;
  // Rooms are added on the project's Rooms tab.
  await page.goto(`${project}/rooms`);
  await button(page, "Add a Room").click();
  await form(page, "Add room").getByLabel("Room Name").fill("Lounge");
  await form(page, "Add room").getByRole("button", { name: "Add Room" }).click();
  await expect(button(page, "Edit Lounge")).toBeVisible();
  await page.goto(`${project}/schedule`);
  await button(page, "Add an item to Lounge").click();
  await form(page, "Add item").getByLabel("What Is Needed").fill("Sofa");
  await form(page, "Add item").getByRole("button", { name: "Add Item" }).click();
  await button(page, "0 Options").click();
  const search = page.getByRole("search", { name: "Search the catalogue" }).filter(shown);
  await search.getByLabel("Add a Product From the Catalogue").fill(`touch sofa ${tag}`);
  await search.getByRole("button", { name: "Search" }).click();
  await button(page, `Add Touch Sofa ${tag} as an option`).click();
  await button(page, `Select Touch Sofa ${tag}`).click();
  await page.goto(`${project}/plans`);
  await page.getByLabel("Plan Name", { exact: true }).filter(shown).fill("Layout");
  await button(page, "Or Draw the Plan Yourself").click();
  await page.waitForURL(/\/plans\/[0-9a-f-]{36}$/);
  const plan = new URL(page.url()).pathname;

  // Schemes for the lounge, proposed from the catalogue once the sofa has been described from its photo.
  const lounge = page.getByRole("list", { name: "Room schemes" }).filter(shown).getByRole("link", { name: "Lounge" });
  await page.goto(`${project}/rooms`);
  const schemes = (await lounge.getAttribute("href"))!;
  await expect(async () => {
    await page.goto(schemes);
    await button(page, "Propose Schemes").click();
    await expect(page.getByRole("article", { name: "Warm Minimal scheme" }).filter(shown).getByText("1 of 1")).toBeVisible({ timeout: 30_000 });
  }).toPass({ timeout: 120_000 });
  await page.getByRole("article", { name: "Warm Minimal scheme" }).filter(shown).getByRole("link", { name: "Open and Fine Tune" }).click();
  await page.waitForURL(/\/schemes\/[0-9a-f-]{36}$/);
  const scheme = new URL(page.url()).pathname;

  // A presentation with a furniture screen and a note, opened the way a client sees it.
  await page.goto(`${project}/presentations`);
  await button(page, "Create Presentation").click();
  await form(page, "New presentation").getByLabel("Title").fill("Concept");
  await form(page, "New presentation").getByLabel("Opening Message").fill("Here is the direction for your lounge. Swipe through and tell us what you think.");
  await button(page, "Create Presentation").click();
  await page.waitForURL(/\/presentations\/[0-9a-f-]{36}$/);
  const builder = new URL(page.url()).pathname;
  const add = form(page, "Add a section");
  await add.getByLabel("What to Add").selectOption("items");
  await add.getByLabel("Room", { exact: true }).selectOption({ label: "Lounge" });
  await add.getByRole("button", { name: "Add Section" }).click();
  await expect(page.getByText("1. Lounge: Furniture and Finishes").filter(shown)).toBeVisible();
  const deck = `/present/view/${builder.split("/").pop()}`;

  const paths = [
    "/dashboard", "/projects", "/projects/new", "/projects/new?start=scratch", project, `${project}/rooms`, `${project}/messages`, `${project}/documents`, `${project}/finishes`, `${project}/edit`, `${project}/schedule`, `${project}/inspiration`, `${project}/moodboard`, `${project}/plans`, plan, `${plan}/view`,
    `${project}/renders`, schemes, scheme, `${project}/presentations`, builder, deck, `${project}/orders`, `${project}/money`, `${project}/proposal`,
    "/clients", "/clients/new", "/catalogue", "/catalogue/new", "/catalogue/import", productUrl, "/suppliers", "/suppliers/new", supplierUrl,
    "/settings/team", "/settings/branding", "/settings/accounting", "/settings/security", "/help", "/help/connecting-xero", "/help/trade-pricing", "/help/support",
  ];
  const findings: Finding[] = [];
  for (const path of paths) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 }).filter(shown)).toBeVisible();
    // Let pictures and the 3D view settle before measuring.
    await page.waitForTimeout(400);
    findings.push(...(await inspect(page, path)));
    // Pictures of each screen for a person to look over, when asked for.
    if (process.env.MOBILE_SHOTS) await page.screenshot({ path: `${process.env.MOBILE_SHOTS}/${tag}-${String(paths.indexOf(path)).padStart(2, "0")}-${path.split("/").filter((p) => !/^[0-9a-f-]{36}$/.test(p)).join("_") || "home"}.png`, fullPage: true });
  }
  // The signed out screens.
  await page.context().clearCookies();
  for (const path of ["/", "/sign-in", "/no-such-page"]) {
    await page.goto(path);
    await page.waitForTimeout(300);
    findings.push(...(await inspect(page, path)));
  }

  writeFileSync(`/tmp/studioanju-mobile-${tag}.json`, JSON.stringify(findings, null, 1));
  expect(findings.filter((f) => f.kind === "overflow"), "nothing runs off the side of the screen").toEqual([]);
  expect(findings.filter((f) => f.kind === "small"), "controls are tall enough to tap").toEqual([]);
});
