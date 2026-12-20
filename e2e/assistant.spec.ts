import { expect, test } from "@playwright/test";
import { people, signIn } from "./fixtures";

// Runs with AI_MOCK=1: retrieval reads only the help registry and every answer is the same canned text, linking to
// the Search help article, so the source card and follow ups are always the same.

const shown = { visible: true } as const;
const question = { id: "q1", role: "user", parts: [{ type: "text", text: "Which projects are in the Design stage?" }] };

test("assistant: one box finds records and answers questions with sources", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, people.admin.email);
  await expect(page.getByRole("heading", { level: 1 }).filter(shown)).toBeVisible();

  // Cmd K or Ctrl K opens the panel, with a greeting, example questions and the box focused.
  const panel = page.getByRole("dialog", { name: "Assistant" });
  await expect(async () => {
    await page.keyboard.press("ControlOrMeta+k");
    await expect(panel).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 15_000 });
  const box = panel.getByRole("combobox");
  await expect(box).toBeFocused();
  await expect(panel.getByRole("heading", { level: 2 })).toContainText("Edie");
  await expect(panel.getByRole("option")).not.toHaveCount(0);
  await expect(panel).toContainText("AI can make mistakes");

  // Typing shows instant results. The last row always asks the assistant.
  await box.fill("search and quick");
  const article = panel.getByRole("option", { name: /^Search and Quick Actions/ });
  await expect(article).toBeVisible();
  const askRow = panel.getByRole("option", { name: "Ask the Assistant: search and quick" });
  await expect(askRow).toBeVisible();
  await expect(askRow).toHaveAttribute("aria-selected", "false");
  // Arrows move to the article, and Enter opens it.
  for (let i = 0; i < 8 && (await article.getAttribute("aria-selected")) !== "true"; i++) await box.press("ArrowDown");
  await expect(article).toHaveAttribute("aria-selected", "true");
  await box.press("Enter");
  await page.waitForURL("**/help/search");
  await expect(panel).toBeHidden();

  // A question selects the ask row, and Enter streams an answer into the same panel.
  await expect(async () => {
    await page.keyboard.press("ControlOrMeta+k");
    await expect(panel).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 15_000 });
  await panel.getByRole("combobox").fill("Which projects are in the Design stage?");
  const ask = panel.getByRole("option", { name: "Ask the Assistant: Which projects are in the Design stage?" });
  await expect(ask).toHaveAttribute("aria-selected", "true");
  await panel.getByRole("combobox").press("Enter");

  const log = panel.getByRole("log", { name: "Assistant conversation" });
  await expect(log).toContainText("Which projects are in the Design stage?");
  await expect(log).toContainText("This is a sample answer, because AI is switched off here.");
  await expect(log.locator("strong", { hasText: "Which projects are in the Design stage?" })).toBeVisible();
  await expect(log).not.toContainText("**");
  // The record the answer used shows as a source card, with its kind for screen readers.
  const sources = log.getByRole("list", { name: "Sources" });
  await expect(sources.getByRole("link", { name: "Help: Search and Quick Actions" })).toBeVisible();
  await expect(log.getByRole("list", { name: "Follow up questions" }).getByRole("button")).toHaveCount(3);
  await expect(log.getByRole("button", { name: "Copy Answer" })).toBeVisible();

  // A follow up carries on the same conversation.
  const followUp = panel.getByRole("textbox", { name: "Ask a follow up question" });
  await followUp.fill("How do I add a supplier?");
  await followUp.press("Enter");
  await expect(log.locator("strong", { hasText: "How do I add a supplier?" })).toBeVisible();
  await expect(log).toContainText("Which projects are in the Design stage?");

  // New Chat starts again, back at the empty panel.
  await panel.getByRole("button", { name: "New Chat" }).click();
  await expect(log).toBeHidden();
  await expect(panel.getByRole("combobox")).toBeVisible();
  await expect(panel.getByRole("heading", { level: 2 })).toBeVisible();

  // A source card closes the panel and opens the record.
  await panel.getByRole("combobox").fill("What is waiting on the client?");
  await panel.getByRole("combobox").press("Enter");
  await panel.getByRole("list", { name: "Sources" }).getByRole("link").first().click();
  await page.waitForURL("**/help/search");
  await expect(panel).toBeHidden();
});

test("assistant: clients are refused and signed out people must sign in", async ({ page, request }) => {
  // The request fixture carries no session.
  const signedOut = await request.post("/api/ask", { data: { messages: [question] } });
  expect(signedOut.status()).toBe(401);

  await signIn(page, people.client.email);
  const refused = await page.request.post("/api/ask", { data: { messages: [question], pathname: "/portal" } });
  expect(refused.status()).toBe(403);
  expect(await refused.text()).not.toContain("sample answer");
  await page.keyboard.press("ControlOrMeta+k");
  await expect(page.getByRole("dialog", { name: "Assistant" })).toHaveCount(0);
});
