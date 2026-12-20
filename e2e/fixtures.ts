import { existsSync, readFileSync } from "node:fs";
import { expect, type Page } from "@playwright/test";
import { captureFile } from "../playwright.config";

export const people = {
  admin: { email: "e2e-admin@studioanju.test", name: "Edie Admin", role: "studio_admin" },
  designer: { email: "e2e-designer@studioanju.test", name: "Dana Designer", role: "designer" },
  client: { email: "e2e-client@studioanju.test", name: "Casey Client", role: "client" },
  // These two work in a throwaway studio so project tests never touch real studio data.
  pm: { email: "e2e-pm@studioanju.test", name: "Parker Manager", role: "studio_admin" },
  pmDesigner: { email: "e2e-pm-designer@studioanju.test", name: "Devon Draft", role: "designer" },
  // Has a studio to itself, so its catalogue holds only what its own test adds.
  sel: { email: "e2e-selections@studioanju.test", name: "Sam Selector", role: "studio_admin" },
} as const;

export const testStudios = { main: "e2e-studio", other: "e2e-other-studio", selections: "e2e-selections-studio" } as const;
export const otherStudioProjectName = "Other Studio Secret Project";

/**
 * A page link in the navigation under a project's header, such as Rooms. Its name can carry a count after it, such
 * as "Rooms, 1 room". A small area shows its pages as buttons in the second row. A bigger area, such as Design, shows
 * each small set of pages as a dropdown button (The Space, The Look, ...), whose links show once it is opened. A page of
 * another area shows once its area's tab is chosen, so clicking goes through the set buttons, then the area tabs,
 * until the link shows.
 */
export function projectTab(page: Page, name: string) {
  const nav = page.getByRole("navigation", { name: "Project sections" }).filter({ visible: true });
  const pattern = new RegExp(`^${name}\\b`);
  // A set's dropdown is drawn outside the navigation, so its links are found on the whole page.
  const link = nav.getByRole("link", { name: pattern }).or(page.getByRole("menuitem", { name: pattern })).filter({ visible: true }).first();
  const click = link.click.bind(link);
  const shows = () => link.waitFor({ timeout: 750 }).then(() => true, () => false);
  const trySets = async () => {
    for (const opener of await nav.locator("[data-set-opener]").filter({ visible: true }).all()) {
      await opener.click();
      if (await shows()) return true;
      await page.keyboard.press("Escape");
    }
    return false;
  };
  link.click = async (options) => {
    await nav.first().waitFor();
    if (!(await link.isVisible()) && !(await trySets())) {
      for (const area of await nav.locator('[data-guide^="project.menu."]').filter({ visible: true }).all()) {
        await area.click();
        // The area's pages show once its page has loaded.
        if ((await shows()) || (await trySets())) break;
      }
    }
    await click(options);
  };
  return link;
}

/** The current page's button in a project's second row, such as "The Space: Rooms", or the page's own button in a small area. */
export function currentProjectPage(page: Page) {
  const row = page.locator("[data-page-row]").filter({ visible: true });
  return row.locator('[data-current-set], [aria-current="page"]').first();
}

/**
 * A product's card on a catalogue page: the link that opens the product. The card also carries a "Find similar to
 * {name}" link, which a search by the product's name alone would match as well.
 */
export function productCard(page: Page, name: string) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return page.getByRole("link", { name: new RegExp(`^(?!Find similar to ).*${escaped}`) }).filter({ visible: true });
}

/** Opens a project page that is not in the current area, such as Site Visits. Kept for the specs that used the old More menu. */
export async function openProjectMore(page: Page, name: string) {
  await projectTab(page, name).click();
}

// Next.js keeps the previous page mounted but hidden, so every locator in these tests filters to visible elements.
export function mailTo(email: string): { to: string; subject: string; text: string; replyTo?: string | null; attachments?: string[] }[] {
  if (!existsSync(captureFile)) return [];
  return readFileSync(captureFile, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line))
    .filter((m) => m.to === email);
}

export async function latestCode(email: string, after = 0): Promise<string> {
  await expect.poll(() => mailTo(email).length, { timeout: 15_000 }).toBeGreaterThan(after);
  const code = mailTo(email).at(-1)!.text.match(/\b(\d{6})\b/)?.[1];
  if (!code) throw new Error("No code in captured email");
  return code;
}

export async function signIn(page: Page, email: string) {
  const before = mailTo(email).length;
  await page.goto("/sign-in");
  await page.getByLabel("Email Address").filter({ visible: true }).fill(email);
  await page.getByRole("button", { name: "Email Me a Code" }).filter({ visible: true }).click();
  await expect(page.getByRole("heading", { name: "Check Your Email" }).filter({ visible: true })).toBeVisible();
  await page.getByLabel("Sign In Code").filter({ visible: true }).fill(await latestCode(email, before));
  await page.waitForURL("**/dashboard");
}

/** Waits until the page has loaded its scripts, so a form is not filled before it is ready (which can reset or double up a value). */
export async function settled(page: Page) {
  await page.waitForLoadState("networkidle");
}

/** Opens accounting settings with Xero disconnected. A test that stopped part way can leave the shared studio connected. */
export async function accountingFromDisconnected(page: Page) {
  if (!page.url().includes("/settings/accounting")) await page.goto("/settings/accounting");
  await settled(page);
  await expect(page.getByRole("region", { name: "Xero connection" }).filter({ visible: true })).toBeVisible();
  const disconnect = page.getByRole("button", { name: "Disconnect Xero" }).filter({ visible: true });
  if (await disconnect.count()) {
    await disconnect.click();
    await page.getByRole("button", { name: "Confirm Disconnect" }).filter({ visible: true }).click();
    await expect(page.getByText(/Not connected\./).filter({ visible: true })).toBeVisible();
  }
}

/**
 * A purchase order cannot be sent until the client has paid their share, or someone records why it can go ahead.
 * On a draft order's page this records that reason when the page asks for one, and does nothing when the client has paid.
 */
export async function allowOrderBeforePayment(page: Page, reason = "Payment is on its way, agreed with the client") {
  await settled(page);
  await expect(page.getByRole("region", { name: "Client payment" }).filter({ visible: true })).toBeVisible();
  const override = page.getByRole("form", { name: "Order before payment" }).filter({ visible: true });
  if (!(await override.count())) return;
  await override.getByLabel("Reason for Ordering Before Payment").fill(reason);
  await override.getByRole("button", { name: "Record Override" }).click();
  await expect(page.getByText("Ordering before payment was allowed").filter({ visible: true })).toBeVisible();
}

/**
 * The margin check stops an action that commits prices to a client when the project's margin is under target, and
 * asks for a reason. This gives the reason and continues when the warning appears, and does nothing when it does not.
 * Call it straight after the click that publishes, invoices or reprices.
 */
export async function continuePastMargin(page: Page, reason = "Agreed with the client as a package price") {
  const dialog = page.getByRole("dialog", { name: /^Margin Is Below/ });
  try {
    await dialog.waitFor({ state: "visible", timeout: 5000 });
  } catch {
    return false;
  }
  await dialog.getByLabel("Reason for Continuing").fill(reason);
  await dialog.getByRole("button", { name: "Continue Anyway" }).click();
  await dialog.waitFor({ state: "hidden" });
  return true;
}
