import { expect, test, type Page } from "@playwright/test";
import { people, signIn } from "./fixtures";

// Runs with AI_MOCK=1: the visit draft is built from what was captured, so a note and a measurement tagged to a
// new room come back as that room with its size. Camera and microphone are not used here.

const visible = (page: Page) => ({
  button: (name: string) => page.getByRole("button", { name, exact: true }).filter({ visible: true }),
  label: (name: string) => page.getByLabel(name, { exact: true }).filter({ visible: true }),
});

async function createProject(page: Page, name: string) {
  await page.goto("/projects/new?start=scratch");
  const form = page.locator("form", { has: page.getByRole("button", { name: "Create Project" }).filter({ visible: true }) });
  await form.getByLabel("Project Name").filter({ visible: true }).fill(name);
  await form.getByRole("button", { name: "Create Project" }).filter({ visible: true }).click();
  await page.waitForURL(/\/projects\/[0-9a-f-]{36}$/);
}

test.describe("site visit", () => {
  test.beforeEach(async ({ page }) => {
    await signIn(page, people.pm.email);
  });

  test("capture a note and a measurement, finish, review the draft and apply it", async ({ page }) => {
    const v = visible(page);
    await createProject(page, "Site Visit Check");
    const projectUrl = page.url();

    await page.getByRole("link", { name: /Site Visit/ }).filter({ visible: true }).first().click();
    await page.waitForURL(/\/visits$/);
    await expect(page.getByText("No site visits yet").filter({ visible: true })).toBeVisible();
    await v.button("Start a Site Visit").click();
    await page.waitForURL(/\/visit\/[0-9a-f-]{36}$/);
    await expect(v.button("Finish Visit")).toBeDisabled();

    // Tag what follows to a room that is not in the project yet.
    await v.button("New Room").click();
    await v.label("Room Name").fill("Sunroom");
    await v.button("Use Room").click();
    await expect(v.button("Sunroom")).toHaveAttribute("aria-pressed", "true");

    await v.button("Note").click();
    await v.button("Save Note").click();
    await expect(page.getByText("Write a note first").filter({ visible: true })).toBeVisible();
    await v.label("Note").fill("Lovely morning light. Keep the cane armchair.");
    await v.button("Save Note").click();
    // The queued copy and the saved item can both show for a moment, so check the first.
    await expect(page.getByText("Lovely morning light. Keep the cane armchair.").filter({ visible: true }).first()).toBeVisible();

    await v.button("Measurement").click();
    await v.label("What You Measured").fill("Length");
    await v.label("Metres").fill("lots");
    await v.button("Save Measurement").click();
    await expect(page.getByText("Enter metres between 0.01 and 100, like 4.2").filter({ visible: true })).toBeVisible();
    await v.label("Metres").fill("4.2");
    await v.button("Save Measurement").click();
    await expect(page.getByText("Length: 4.2 m").filter({ visible: true }).first()).toBeVisible();
    await expect(page.getByText(/waiting to upload/).filter({ visible: true })).toHaveCount(0);

    await expect(v.button("Finish Visit")).toBeEnabled();
    await v.button("Finish Visit").click();

    // The page refreshes itself while the visit is read, then shows the draft.
    await expect(v.button("Apply to Project")).toBeVisible({ timeout: 60_000 });
    await expect(v.label("Add to the Design Brief")).toBeChecked();
    await expect(v.label("Room Name")).toHaveValue("Sunroom");
    await expect(v.label("Length (m)")).toHaveValue("4.2");
    await expect(v.label("Notes")).toHaveValue("Lovely morning light. Keep the cane armchair.");
    await v.label("Add to the Scope of Work").uncheck();
    await v.button("Apply to Project").click();

    await page.waitForURL(projectUrl);
    await expect(page.getByText(/lighter and more open/).filter({ visible: true })).toBeVisible();
    await expect(page.getByText("Keep the timber dining table").filter({ visible: true })).toBeVisible();
    await expect(page.getByText("Furniture layout for the living room").filter({ visible: true })).toHaveCount(0);
    await page.goto(`${projectUrl}/rooms`);
    const rooms = page.locator("#rooms").filter({ visible: true });
    await expect(rooms.getByText("Sunroom")).toBeVisible();
    await expect(rooms.getByText("4.2 m")).toBeVisible();

    // The visit is listed as applied.
    await page.goto(`${projectUrl}/visits`);
    await expect(page.getByText("Applied to Project").filter({ visible: true })).toBeVisible();
  });
});
