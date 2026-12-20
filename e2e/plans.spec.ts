import { expect, test, type Page } from "@playwright/test";
import { people, projectTab, signIn } from "./fixtures";

const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const shown = { visible: true } as const;
const text = (page: Page, value: string | RegExp) => page.getByText(value).filter(shown);
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name }).filter(shown);
const field = (page: Page, name: string) => page.getByLabel(name, { exact: true }).filter(shown);

test("floor plans: upload, AI redraw, check and correct, save, view in 3D, and privacy", async ({ page, browser }) => {
  test.setTimeout(180_000);
  await signIn(page, people.pm.email);
  await page.goto("/projects/new?start=scratch");
  const create = page.locator("form", { has: page.getByRole("button", { name: "Create Project" }) }).filter(shown);
  await create.getByLabel("Project Name").fill("Plan Check");
  await create.getByRole("button", { name: "Create Project" }).click();
  await page.waitForURL(/\/projects\/[0-9a-f-]{36}$/);
  const projectUrl = page.url();
  // Rooms are added on the project's Rooms tab.
  await page.goto(`${projectUrl}/rooms`);
  await button(page, "Add a Room").click();
  await page.getByRole("form", { name: "Add room" }).filter(shown).getByLabel("Room Name").fill("Living Room");
  await page.getByRole("form", { name: "Add room" }).filter(shown).getByRole("button", { name: "Add Room" }).click();
  await expect(button(page, "Edit Living Room")).toBeVisible();
  await projectTab(page, "Floor Plans").click();
  await page.waitForURL(/\/plans$/);

  // Upload form validation, including a file that only pretends to be an image.
  await button(page, "Upload and Read Plan").click();
  await expect(text(page, "Give the plan a name, like Ground Floor")).toBeVisible();
  await expect(text(page, "Choose a plan to upload")).toBeVisible();
  await field(page, "Plan File").setInputFiles({ name: "plan.docx", mimeType: "application/msword", buffer: Buffer.from("x") });
  await expect(text(page, "Upload a PDF, JPG, PNG or WebP")).toBeVisible();
  await field(page, "Plan Name").fill("Ground Floor");
  await field(page, "Plan File").setInputFiles({ name: "fake.png", mimeType: "image/png", buffer: Buffer.from("<html>not an image at all</html>") });
  await button(page, "Upload and Read Plan").click();
  await expect(text(page, "That file is not a PDF, JPG, PNG or WebP.")).toBeVisible({ timeout: 30_000 });

  await field(page, "Plan File").setInputFiles({ name: "ground.png", mimeType: "image/png", buffer: png });
  await button(page, "Upload and Read Plan").click();
  await page.waitForURL(/\/plans\/[0-9a-f-]{36}$/, { timeout: 30_000 });
  const planUrl = page.url();
  const planId = planUrl.split("/").pop()!;
  await expect(text(page, "This plan was redrawn from your upload and is a starting point, not a survey.")).toBeVisible({ timeout: 30_000 });
  await expect(text(page, "5 walls, 2 doors and windows, 2 rooms.")).toBeVisible();
  await expect(button(page, "Save Plan")).toBeDisabled();

  // Rename a room and link it to the project room, with validation.
  await button(page, "Room Living, 5 m by 4 m").focus();
  await page.keyboard.press("Enter");
  await field(page, "Room Name").fill("");
  await expect(text(page, "Enter a room name")).toBeVisible();
  await field(page, "Room Name").fill("Living Room");
  await field(page, "Project Room").selectOption({ label: "Living Room" });
  await field(page, "Width (mm)").fill("12");
  await expect(text(page, "Enter between 300 and 100,000")).toBeVisible();
  await field(page, "Width (mm)").fill("5200");
  await expect(button(page, "Room Living Room, 5.2 m by 4 m")).toBeVisible();

  // Edit a wall, add a window, and set the scale from a known length.
  await button(page, "Inside wall, 4 m long").focus();
  await page.keyboard.press("Enter");
  await field(page, "Thickness (mm)").fill("9000");
  await expect(text(page, "Enter between 40 and 600")).toBeVisible();
  await field(page, "Thickness (mm)").fill("110");
  await button(page, "Add a Window").click();
  await expect(page.getByRole("heading", { name: "Window" }).filter(shown)).toBeVisible();
  await expect(text(page, "5 walls, 3 doors and windows, 2 rooms.")).toBeVisible();
  await field(page, "Sill Height (mm)").fill("600");

  await button(page, "Inside wall, 4 m long").focus();
  await page.keyboard.press("Enter");
  await field(page, "This Wall Is Really (mm)").fill("abc");
  await button(page, "Rescale Plan").click();
  await expect(text(page, "Enter the wall's real length in whole millimetres")).toBeVisible();
  await field(page, "This Wall Is Really (mm)").fill("8000");
  await button(page, "Rescale Plan").click();
  await expect(button(page, "Inside wall, 8 m long")).toBeVisible();
  await expect(button(page, "Room Living Room, 10.4 m by 8 m")).toBeVisible();

  await button(page, "Save Plan").click();
  await expect(text(page, "Plan saved")).toBeVisible();
  await page.reload();
  await expect(text(page, "Checked and saved.")).toBeVisible();
  await expect(button(page, "Room Living Room, 10.4 m by 8 m")).toBeVisible();
  await expect(text(page, "5 walls, 3 doors and windows, 2 rooms.")).toBeVisible();

  // The original image can be shown underneath for tracing, and an earlier save can be restored.
  await expect(field(page, "Show the Original Plan Underneath")).toBeChecked();
  await button(page, "Room Living Room, 10.4 m by 8 m").focus();
  await page.keyboard.press("Enter");
  await field(page, "Width (mm)").fill("9000");
  await button(page, "Save Plan").click();
  await expect(text(page, "Plan saved")).toBeVisible();
  await expect(button(page, "Room Living Room, 9 m by 8 m")).toBeVisible();
  const versions = page.getByRole("list", { name: "Earlier versions" }).filter(shown);
  await expect(versions.getByRole("listitem")).toHaveCount(1);
  await versions.getByRole("button", { name: "Restore This Version" }).click();
  await expect(text(page, "Version restored")).toBeVisible();
  await expect(button(page, "Room Living Room, 10.4 m by 8 m")).toBeVisible();
  await expect(versions.getByRole("listitem")).toHaveCount(2);

  // 3D view.
  await page.getByRole("link", { name: "View in 3D" }).filter(shown).click();
  await page.waitForURL(/\/view$/);
  await expect(page.locator("canvas").filter(shown)).toBeVisible({ timeout: 30_000 });
  await expect(text(page, "No furniture is shown yet.")).toBeVisible();
  await field(page, "View").selectOption({ label: "Standing in Living Room" });
  await expect(page.getByRole("img", { name: "3D view of the plan, standing in Living Room" }).filter(shown)).toBeVisible();
  // Walking controls appear once standing in a room.
  const walk = page.getByRole("group", { name: "Walk controls" }).filter(shown);
  for (const name of ["Walk Forward", "Turn Left", "Step Back", "Turn Right"]) await walk.getByRole("button", { name }).click();
  await page.keyboard.press("ArrowUp");
  await expect(page.locator("canvas").filter(shown)).toBeVisible();

  // The uploaded plan is private.
  const source = `/api/plans/${planId}/source`;
  const mine = await page.request.get(source);
  expect(mine.status()).toBe(200);
  expect(mine.headers()["content-type"]).toBe("image/png");
  const outsider = await browser.newContext();
  const other = await outsider.newPage();
  expect((await other.request.get(source)).status()).toBe(404);
  await signIn(other, people.designer.email);
  expect((await other.request.get(source)).status()).toBe(404);
  await other.goto(new URL(planUrl).pathname);
  await expect(other.getByText("That page is not here.").filter(shown)).toBeVisible();
  await outsider.close();

  // Drawing a plan by hand starts from the project's rooms and needs a wall before it can be saved.
  await page.goto(`${projectUrl}/plans`);
  await field(page, "Plan Name").fill("Sketch");
  await page.getByRole("tab", { name: "Draw It Yourself" }).filter({ visible: true }).click();
  await button(page, "Start Drawing").click();
  await page.waitForURL(/\/plans\/[0-9a-f-]{36}$/);
  await expect(button(page, /Room Living Room/)).toBeVisible();
  await field(page, "Ceiling Height (mm)").fill("3000");
  await button(page, "Save Plan").click();
  await expect(text(page, "Draw at least one wall before saving.")).toBeVisible();

  // Draw one wall with two clicks, then save.
  await button(page, "Draw a Wall").click();
  const drawing = page.getByRole("group", { name: "Floor plan drawing" }).filter(shown);
  const box = (await drawing.boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.2, box.y + box.height * 0.2);
  await expect(text(page, "Click where the wall ends.")).toBeVisible();
  await page.mouse.click(box.x + box.width * 0.7, box.y + box.height * 0.21);
  await expect(text(page, /^1 wall, 0 doors and windows, 1 room\./)).toBeVisible();
  await expect(page.getByRole("heading", { name: /^Wall, / }).filter(shown)).toBeVisible();
  await button(page, "Save Plan").click();
  await expect(text(page, "Plan saved")).toBeVisible();

  await button(page, "Delete This Plan").click();
  await button(page, "Confirm Delete").click();
  await page.waitForURL(/\/plans$/);
  await expect(page.getByRole("link", { name: "Sketch" }).filter(shown)).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Ground Floor" }).filter(shown)).toBeVisible();
});
