import { expect, test } from "@playwright/test";
import { people, signIn } from "./fixtures";

test("every response carries the security headers", async ({ request }) => {
  for (const path of ["/", "/sign-in", "/api/auth/get-session"]) {
    const headers = (await request.get(path)).headers();
    expect(headers["content-security-policy"], path).toContain("frame-ancestors 'none'");
    expect(headers["content-security-policy"], path).toContain("object-src 'none'");
    expect(headers["strict-transport-security"], path).toContain("max-age=63072000");
    expect(headers["x-content-type-options"], path).toBe("nosniff");
    expect(headers["x-frame-options"], path).toBe("DENY");
    expect(headers["referrer-policy"], path).toBe("no-referrer");
    expect(headers["x-powered-by"], path).toBeUndefined();
  }
});

test("an unknown address shows the not found page", async ({ page }) => {
  const response = await page.goto("/no-such-page-here");
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "That page is not here." })).toBeVisible();
  await expect(page.getByRole("link", { name: "Contact Support" })).toBeVisible();
});

test("the content policy does not block anything the main screens load", async ({ page }) => {
  const blocked: string[] = [];
  page.on("console", (message) => {
    if (/Content Security Policy|Refused to (load|connect|execute|apply|frame)/i.test(message.text())) blocked.push(message.text().slice(0, 200));
  });
  await signIn(page, people.admin.email);
  for (const path of ["/dashboard", "/projects", "/catalogue", "/suppliers", "/settings/branding", "/settings/team", "/help", "/help/getting-started"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 }).filter({ visible: true })).toBeVisible();
  }
  expect(blocked).toEqual([]);
});

test("a studio admin sees what is left to set up", async ({ page }) => {
  await signIn(page, people.admin.email);
  const setup = page.getByRole("region", { name: "Studio setup" }).filter({ visible: true });
  await expect(setup.getByRole("heading", { name: "Set Up Your Studio" })).toBeVisible();
  // A compact strip on the dashboard: open it to see the steps.
  await setup.getByRole("heading", { name: "Set Up Your Studio" }).click();
  await expect(setup.getByRole("listitem")).toHaveCount(5);
  await expect(setup.getByRole("link", { name: "Upload Your Logo" })).toHaveAttribute("href", "/settings/branding");
  // The test studio has several people in it, so that step is already ticked off.
  await expect(setup.getByRole("listitem").filter({ hasText: "Add Your Team" })).toContainText("Done");
});
