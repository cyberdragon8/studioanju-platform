import { expect, test, type Page } from "@playwright/test";
import { people, settled, signIn } from "./fixtures";

const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const shown = { visible: true } as const;
const form = (page: Page, name: string) => page.getByRole("form", { name }).filter(shown);
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name }).filter(shown);
const saved = (page: Page) => expect(page.getByRole("status").filter({ hasText: "All Changes Saved" }).filter(shown)).toBeVisible({ timeout: 15_000 });

test("moodboard: arrange a board, it saves itself, and exports a PDF", async ({ page, browser }) => {
  test.setTimeout(240_000);
  await signIn(page, people.pm.email);

  // A project with one uploaded inspiration image.
  await page.goto("/projects/new?start=scratch");
  const create = page.locator("form", { has: page.getByRole("button", { name: "Create Project" }) }).filter(shown);
  await create.getByLabel("Project Name").fill("Moodboard Arrange");
  await create.getByRole("button", { name: "Create Project" }).click();
  await page.waitForURL(/\/projects\/[0-9a-f-]{36}$/);
  const projectUrl = page.url();
  const projectPath = new URL(projectUrl).pathname;
  await page.goto(`${projectUrl}/inspiration`);
  await page.getByRole("tab", { name: "Upload" }).filter(shown).click();
  const upload = form(page, "Upload images");
  await upload.getByLabel("Images").setInputFiles({ name: "linen chair.png", mimeType: "image/png", buffer: png });
  await upload.getByRole("button", { name: "Upload" }).click();
  await expect(page.getByText("1 image uploaded").filter(shown)).toBeVisible({ timeout: 30_000 });

  // The first board is laid out for you: a heading and the image.
  await page.goto(`${projectUrl}/moodboard`);
  await expect(page.getByRole("heading", { level: 1 }).filter(shown)).toHaveText("Moodboard Arrange");
  await expect(page.getByRole("status").filter({ hasText: "Not Saved Yet" }).filter(shown)).toBeVisible();
  const picture = page.locator('[data-item-id][data-kind="inspiration"]').filter(shown).first();
  await expect(picture).toBeVisible();
  // Wait for the page to finish loading and the board to settle before measuring where the picture is.
  await settled(page);
  await picture.scrollIntoViewIfNeeded();
  const startX = Number(await picture.getAttribute("data-x"));
  const startY = Number(await picture.getAttribute("data-y"));

  // Drag it with the mouse. The board is 1000 units wide, so measure how far a pixel goes.
  const board = await page.locator("[data-board]").filter(shown).boundingBox();
  const box = await picture.boundingBox();
  if (!board || !box) throw new Error("Board not laid out");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 - 20, box.y + box.height / 2 + 10, { steps: 4 });
  await page.mouse.move(box.x + box.width / 2 - 40, box.y + box.height / 2 + 20, { steps: 4 });
  await page.mouse.up();
  await expect(picture).toHaveAttribute("aria-pressed", "true");
  const movedX = Number(await picture.getAttribute("data-x"));
  const movedY = Number(await picture.getAttribute("data-y"));
  expect(movedX).toBeLessThan(startX);
  expect(movedY).toBeGreaterThan(startY);
  await saved(page);

  // Undo puts it back, redo moves it again, and both save.
  await page.keyboard.press("ControlOrMeta+z");
  await expect(picture).toHaveAttribute("data-x", String(startX));
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect(picture).toHaveAttribute("data-x", String(movedX));
  await saved(page);

  // After a reload the board is as it was left.
  await page.reload();
  const again = page.locator('[data-item-id][data-kind="inspiration"]').filter(shown).first();
  await expect(again).toHaveAttribute("data-x", String(movedX));
  await expect(again).toHaveAttribute("data-y", String(movedY));
  await expect(page.getByRole("status").filter({ hasText: "All Changes Saved" }).filter(shown)).toBeVisible();

  // Add a text label from the tray and change the board shape.
  await page.getByRole("tab", { name: "Text" }).filter(shown).click();
  await form(page, "Add text").getByLabel("Label Text").fill("Soft and Layered");
  await form(page, "Add text").getByRole("button", { name: "Add Text" }).click();
  await expect(button(page, "Text: Soft and Layered")).toBeVisible();
  await button(page, "Portrait A4").click();
  await expect(button(page, "Portrait A4")).toHaveAttribute("aria-pressed", "true");
  await saved(page);

  // Export: a branded PDF of the board.
  const pdf = await page.request.get(`${projectPath.replace("/projects/", "/api/projects/")}/moodboard-pdf`);
  expect(pdf.status()).toBe(200);
  expect(pdf.headers()["content-type"]).toBe("application/pdf");
  expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");
  await expect(page.getByRole("link", { name: "Download PDF" }).filter(shown)).toHaveAttribute("href", /\/moodboard-pdf$/);

  // Nobody outside the studio can export it.
  const outsider = await browser.newContext();
  const outsiderPage = await outsider.newPage();
  expect((await outsiderPage.request.get(`${projectPath.replace("/projects/", "/api/projects/")}/moodboard-pdf`)).status()).toBe(404);
  await signIn(outsiderPage, people.designer.email);
  expect((await outsiderPage.request.get(`${projectPath.replace("/projects/", "/api/projects/")}/moodboard-pdf`)).status()).toBe(404);
  await outsider.close();
});
