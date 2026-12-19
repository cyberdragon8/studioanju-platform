import { expect, test, type Page } from "@playwright/test";
import { openProjectMore, people, projectTab, signIn } from "./fixtures";

const shown = { visible: true } as const;
const text = (page: Page, value: string | RegExp) => page.getByText(value).filter(shown);
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name }).filter(shown);
const form = (page: Page, name: string) => page.getByRole("form", { name }).filter(shown);

test("finishes: add a finish, choose it for a room, request a sample and move it to Arrived", async ({ page }) => {
  test.setTimeout(240_000);
  await signIn(page, people.pm.email);

  // The library starts empty and the finish form validates.
  await page.goto("/finishes");
  await expect(page.getByRole("heading", { name: "Finishes", level: 1 }).filter(shown)).toBeVisible();
  await page.getByRole("button", { name: "Add Finish" }).filter(shown).first().click();
  const details = form(page, "Finish details");
  await details.getByLabel("Colour", { exact: true }).fill("white");
  await details.getByRole("button", { name: "Add Finish" }).click();
  await expect(details.getByText("Enter the finish name, like Natural White")).toBeVisible();
  await expect(details.getByText("Enter a colour like #E8E2D6, or leave it empty")).toBeVisible();
  await details.getByLabel("Kind").selectOption({ label: "Paint" });
  await details.getByLabel("Finish Name").fill("Spec Check White");
  await details.getByLabel("Brand").fill("Test Paints");
  await details.getByLabel("Code").fill("SW 101");
  await details.getByLabel("Surface").fill("Low sheen");
  await details.getByLabel("Colour", { exact: true }).fill("#E8E2D6");
  await details.getByLabel("Tags").fill("warm, living");
  await details.getByRole("button", { name: "Add Finish" }).click();
  await expect(text(page, "Finish added")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Test Paints Spec Check White" }).filter(shown)).toBeVisible();
  await expect(text(page, "Low sheen")).toBeVisible();

  // Request a sample from the finish.
  await button(page, "Request a Sample").click();
  const sample = form(page, "Request a sample");
  await expect(sample.getByLabel("What to Ask For")).toHaveValue("A4 drawdown");
  await sample.getByLabel("Quantity").fill("0");
  await sample.getByRole("button", { name: "Request Sample" }).click();
  await expect(sample.getByText("Enter a quantity between 1 and 50")).toBeVisible();
  await sample.getByLabel("Quantity").fill("2");
  await sample.getByRole("button", { name: "Request Sample" }).click();
  await expect(text(page, "Sample requested")).toBeVisible();
  await page.keyboard.press("Escape");

  // The grid shows the swatch and filters by kind.
  await expect(button(page, "Open Test Paints Spec Check White")).toBeVisible();
  await page.getByLabel("Kind", { exact: true }).filter(shown).selectOption({ label: "Tile" });
  await expect(button(page, "Open Test Paints Spec Check White")).toHaveCount(0);
  await page.getByLabel("Kind", { exact: true }).filter(shown).selectOption({ label: "All Kinds" });
  await page.getByLabel("Search Finishes").filter(shown).fill("sw 101");
  await expect(button(page, "Open Test Paints Spec Check White")).toBeVisible();

  // Add it to a room on a project.
  await page.goto("/projects/new?start=scratch");
  const create = page.locator("form", { has: page.getByRole("button", { name: "Create Project" }) }).filter(shown);
  await create.getByLabel("Project Name").fill("Finish Check");
  await create.getByRole("button", { name: "Create Project" }).click();
  await page.waitForURL(/\/projects\/[0-9a-f-]{36}$/);
  await projectTab(page, "Rooms").click();
  await page.waitForURL(/\/rooms$/);
  await button(page, "Add a Room").click();
  await form(page, "Add room").getByLabel("Room Name").fill("Living Room");
  await form(page, "Add room").getByRole("button", { name: "Add Room" }).click();
  await expect(button(page, "Edit Living Room")).toBeVisible();
  // A project's finishes are under More at the end of its tabs.
  await openProjectMore(page, "Finishes");
  await page.waitForURL(/\/finishes$/);

  const living = page.getByRole("region", { name: "Living Room finishes" }).filter(shown);
  await living.getByRole("button", { name: "Add a finish to Living Room" }).click();
  const add = form(page, "Add a finish to the project");
  await add.getByRole("button", { name: "Add Finish" }).click();
  await expect(add.getByText("Choose a finish from the library")).toBeVisible();
  await expect(add.getByText("Say where it goes, like Feature Wall or Floor")).toBeVisible();
  await add.getByLabel("Finish", { exact: true }).selectOption({ label: "Test Paints Spec Check White, SW 101" });
  await add.getByLabel("Where It Goes").fill("Feature Wall");
  await add.getByRole("button", { name: "Add Finish" }).click();
  await expect(text(page, "Finish added")).toBeVisible();
  await expect(living.getByText("Feature Wall")).toBeVisible();
  await expect(living.getByText("Proposed", { exact: true })).toBeVisible();
  await living.getByRole("button", { name: "Mark Approved" }).click();
  await expect(living.getByText("Approved", { exact: true })).toBeVisible();

  // The sample moves along the board and is kept after a reload.
  await page.goto("/finishes/samples");
  const requested = page.getByRole("region", { name: "Requested samples" }).filter(shown);
  await expect(requested.getByText("Test Paints Spec Check White")).toBeVisible();
  await expect(requested.getByText("2 x A4 drawdown")).toBeVisible();
  await button(page, "Move Test Paints Spec Check White to Ordered").click();
  await expect(text(page, "Test Paints Spec Check White moved to Ordered")).toBeVisible();
  await button(page, "Move Test Paints Spec Check White to Arrived").click();
  await expect(text(page, "Test Paints Spec Check White moved to Arrived")).toBeVisible();
  await page.reload();
  const arrived = page.getByRole("region", { name: "Arrived samples" }).filter(shown);
  await expect(arrived.getByText("Test Paints Spec Check White")).toBeVisible();
  await expect(page.getByRole("region", { name: "Requested samples" }).filter(shown).getByText("Test Paints Spec Check White")).toHaveCount(0);
});
