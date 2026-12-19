import { expect, test, type Page } from "@playwright/test";
import { people, projectTab, signIn } from "./fixtures";

const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const shown = { visible: true } as const;
const form = (page: Page, name: string) => page.getByRole("form", { name }).filter(shown);
const tab = (page: Page, name: string) => page.getByRole("tab", { name }).filter(shown).click();

async function newProject(page: Page, name: string) {
  await page.goto("/projects/new?start=scratch");
  const create = page.locator("form", { has: page.getByRole("button", { name: "Create Project" }) }).filter(shown);
  await create.getByLabel("Project Name").fill(name);
  await create.getByLabel("Design Brief").fill("A relaxed coastal family home with natural timber and linen.");
  await create.getByRole("button", { name: "Create Project" }).click();
  await page.waitForURL(/\/projects\/[0-9a-f-]{36}$/);
  const projectUrl = page.url();
  await projectTab(page, "Rooms").click();
  await page.waitForURL(/\/rooms$/);
  await page.getByRole("button", { name: "Add a Room" }).filter(shown).click();
  await form(page, "Add room").getByLabel("Room Name").fill("Living Room");
  await form(page, "Add room").getByRole("button", { name: "Add Room" }).click();
  await expect(page.getByRole("button", { name: "Edit Living Room" }).filter(shown)).toBeVisible();
  await projectTab(page, "Inspiration").click();
  await page.waitForURL(/\/inspiration$/);
  return projectUrl;
}

test("inspiration: links and boards are validated, and private addresses are refused", async ({ page }) => {
  await signIn(page, people.pm.email);
  await newProject(page, "Inspiration Links");

  const link = form(page, "Add from a link");
  await link.getByRole("button", { name: "Find Images" }).click();
  await expect(page.getByText("Paste a link").filter(shown)).toBeVisible();
  await link.getByLabel("Web Page Link").fill("not a link");
  await link.getByRole("button", { name: "Find Images" }).click();
  await expect(page.getByText("Enter a full web link starting with https://").filter(shown)).toBeVisible();
  for (const internal of ["http://127.0.0.1:3100/dashboard", "http://169.254.169.254/latest/meta-data/", "http://localhost/"]) {
    await link.getByLabel("Web Page Link").fill(internal);
    await link.getByRole("button", { name: "Find Images" }).click();
    await expect(page.getByText("That address cannot be reached.").filter(shown)).toBeVisible();
    await link.getByLabel("Web Page Link").fill("");
  }

  await tab(page, "Pinterest Board");
  const board = form(page, "Link a Pinterest board");
  await board.getByLabel("Pinterest Board Link").fill("https://www.pinterest.com/pin/12345/");
  await board.getByRole("button", { name: "Link Board" }).click();
  await expect(page.getByText("That is not a Pinterest board link.").filter(shown)).toBeVisible();
});

test("inspiration: upload, AI concepts, style profile, moodboard and privacy", async ({ page, browser }) => {
  await signIn(page, people.pm.email);
  const projectUrl = await newProject(page, "Inspiration Flow");

  // Upload: a file that only pretends to be an image is refused by the server.
  await tab(page, "Upload");
  const upload = form(page, "Upload images");
  await upload.getByRole("button", { name: "Upload" }).click();
  await expect(page.getByText("Choose one or more images to upload").filter(shown)).toBeVisible();
  await upload.getByLabel("Images").setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") });
  await expect(page.getByText("Upload a JPG, PNG, WebP or GIF image").filter(shown)).toBeVisible();
  await upload.getByLabel("Images").setInputFiles({ name: "fake.png", mimeType: "image/png", buffer: Buffer.from("<html>this is not a real image file</html>") });
  await upload.getByRole("button", { name: "Upload" }).click();
  await expect(page.getByText("That file is not a JPG, PNG, WebP or GIF image.").filter(shown)).toBeVisible({ timeout: 30_000 });

  await upload.getByLabel("Images").setInputFiles({ name: "slipcover chair.png", mimeType: "image/png", buffer: png });
  await upload.getByRole("button", { name: "Upload" }).click();
  await expect(page.getByText("1 image uploaded").filter(shown)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("link", { name: /slipcover chair/ }).filter(shown)).toContainText("coastal, relaxed, natural", { timeout: 30_000 });

  // A photo of the existing room is kept apart from inspiration.
  await upload.getByLabel("Images").setInputFiles({ name: "before.png", mimeType: "image/png", buffer: png });
  await upload.getByLabel("These Are").selectOption("photo");
  await upload.getByLabel("For", { exact: true }).selectOption({ label: "Living Room" });
  await upload.getByRole("button", { name: "Upload" }).click();
  await expect(page.getByRole("heading", { name: /Room Photos \(1\)/ }).filter(shown)).toBeVisible({ timeout: 30_000 });

  // AI concept images.
  await tab(page, "Describe a Look");
  const describe = form(page, "Describe a look");
  await describe.getByLabel("Describe the Look").fill("short");
  await describe.getByRole("button", { name: "Make Concept Images" }).click();
  await expect(page.getByText("Describe the look you want in a sentence or two").filter(shown)).toBeVisible();
  await describe.getByLabel("Describe the Look").fill("Warm coastal living room with a linen sofa and oak coffee table.");
  await describe.getByRole("button", { name: "Make Concept Images" }).click();
  await expect(page.getByText("2 concept images made").filter(shown)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("heading", { name: /All Inspiration \(3\)/ }).filter(shown)).toBeVisible();

  // Style profile: AI drafts, the designer edits and saves.
  const profile = form(page, "Style profile");
  await expect(profile.getByRole("button", { name: "Save Style Profile" })).toBeDisabled();
  await profile.getByRole("button", { name: "Draft From Inspiration" }).click();
  await expect(page.getByText(/Drafted from the brief and 3 images/).filter(shown)).toBeVisible({ timeout: 30_000 });
  await expect(profile.getByLabel("Design Direction")).toHaveValue(/relaxed coastal scheme/);
  await profile.getByLabel("Colour Palette").fill("sand\n#8a9a8b Sage");
  await profile.getByLabel("Colour Palette").blur();
  await expect(page.getByText("Write each colour on its own line as a hex code then a name").filter(shown)).toBeVisible();
  await profile.getByLabel("Colour Palette").fill("#e8dfd0 Warm Sand\n#8a9a8b Sage");
  await profile.getByRole("button", { name: "Save Style Profile" }).click();
  await expect(page.getByText("Style profile saved").filter(shown)).toBeVisible();
  await page.reload();
  await expect(form(page, "Style profile").getByLabel("Colour Palette")).toHaveValue("#e8dfd0 Warm Sand\n#8a9a8b Sage");

  // Image details: note, moodboard toggle.
  await page.getByRole("link", { name: /slipcover chair/ }).filter(shown).click();
  await page.waitForURL(/\/inspiration\/[0-9a-f-]{36}$/);
  const imageUrl = `/api/inspiration/${page.url().split("/").pop()}/image`;
  await expect(page.getByText("A light filled living room with a linen sofa").filter(shown)).toBeVisible();
  const details = form(page, "Image details");
  await details.getByLabel("Your Note").fill("Love the relaxed slipcover.");
  await details.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Saved", { exact: true }).filter(shown)).toBeVisible();

  await page.goto(`${projectUrl}/moodboard`);
  await expect(page.getByRole("heading", { level: 1 }).filter(shown)).toHaveText("Inspiration Flow");
  await expect(page.getByText("A relaxed coastal scheme built on warm neutrals").filter(shown)).toBeVisible();
  // The first board is laid out from the moodboard images. The tray offers the same images to add again.
  await expect(page.locator('[data-item-id][data-kind="inspiration"]').filter(shown)).toHaveCount(3);
  await expect(page.locator("main li img").filter(shown)).toHaveCount(3);

  // The stored image is private: the studio can load it, another studio and a signed-out visitor cannot.
  const mine = await page.request.get(imageUrl);
  expect(mine.status()).toBe(200);
  expect(mine.headers()["content-type"]).toBe("image/png");
  expect(mine.headers()["cache-control"]).toContain("private");

  const outsider = await browser.newContext();
  const outsiderPage = await outsider.newPage();
  expect((await outsiderPage.request.get(imageUrl)).status()).toBe(404);
  await signIn(outsiderPage, people.designer.email);
  expect((await outsiderPage.request.get(imageUrl)).status()).toBe(404);
  await outsiderPage.goto(`${new URL(projectUrl).pathname}/inspiration`);
  await expect(outsiderPage.getByText("That page is not here.").filter(shown)).toBeVisible();
  await outsider.close();

  // Removing an image takes it off the board.
  await page.goto(`${projectUrl}/inspiration`);
  await page.getByRole("link", { name: /slipcover chair/ }).filter(shown).click();
  await page.getByRole("button", { name: "Remove Image" }).filter(shown).click();
  await page.getByRole("button", { name: "Confirm Remove" }).filter(shown).click();
  await page.waitForURL(/\/inspiration$/);
  await expect(page.getByRole("heading", { name: /All Inspiration \(2\)/ }).filter(shown)).toBeVisible();
  expect((await page.request.get(imageUrl)).status()).toBe(404);
});
