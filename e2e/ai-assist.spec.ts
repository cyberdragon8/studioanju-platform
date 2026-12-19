import { expect, test, type Page } from "@playwright/test";
import { openProjectMore, people, projectTab, settled, signIn } from "./fixtures";

// Runs with AI_MOCK=1. Meeting drafts are built from the typed notes themselves (lines starting with Decision,
// Task, Scope or a room's name are read as that), weekly summaries use the standard wording, and swap reasons
// are written from product attributes. No microphone is used: meetings here are typed.

const shown = { visible: true } as const;
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" }).filter(shown);
const text = (page: Page, value: string | RegExp) => page.getByText(value).filter(shown);
const form = (page: Page, name: string) => page.getByRole("form", { name }).filter(shown);
const figure = (page: Page, label: string) => page.locator("dl > div", { hasText: label }).locator("dd").filter(shown).first();

async function createProject(page: Page, name: string, budget?: string) {
  await page.goto("/projects/new?start=scratch");
  const create = page.locator("form", { has: page.getByRole("button", { name: "Create Project" }) }).filter(shown);
  await create.getByLabel("Project Name").fill(name);
  if (budget) await create.getByLabel("Client Budget (AUD)").fill(budget);
  await create.getByRole("button", { name: "Create Project" }).click();
  await page.waitForURL(/\/projects\/[0-9a-f-]{36}$/);
  return page.url();
}

async function addRoom(page: Page, name: string) {
  await projectTab(page, "Rooms").click();
  await page.waitForURL(/\/rooms$/);
  await button(page, "Add a Room").click();
  await form(page, "Add room").getByLabel("Room Name").fill(name);
  await form(page, "Add room").getByRole("button", { name: "Add Room" }).click();
  await expect(button(page, `Edit ${name}`)).toBeVisible();
}

const notes = ["We walked through the house.", "Decision: Keep the timber dining table", "Task: Order fabric samples", "Living Room: Add built in shelving beside the fireplace", "Scope: Paint the hallway", "Should the hallway runner stay?"].join("\n");

test("meeting notes: type notes, accept a brief change and a task, then summarise the week", async ({ page }) => {
  test.setTimeout(300_000);
  await signIn(page, people.pm.email);
  const projectUrl = await createProject(page, "Assist Meeting Check");
  await addRoom(page, "Living Room");

  // Meeting Notes is under More. Recording shows the consent reminder before anything is recorded.
  await openProjectMore(page, "Meeting Notes");
  await page.waitForURL(/\/meetings$/);
  await expect(text(page, "No meetings yet")).toBeVisible();
  await expect(text(page, "Tell everyone they are being recorded")).toBeVisible();
  await expect(button(page, "Start Recording")).toBeVisible();
  await expect(text(page, "Not Recording")).toBeVisible();

  // Typed notes need some notes.
  await button(page, /^Type or Paste Notes/).click();
  await page.getByLabel("Meeting Title", { exact: true }).filter(shown).fill("Kitchen Walk Through");
  await button(page, "Summarise Notes").click();
  await expect(text(page, "Type or paste the notes from the meeting first")).toBeVisible();
  await page.getByLabel("Meeting Notes", { exact: true }).filter(shown).fill(notes);
  await button(page, "Summarise Notes").click();
  await page.waitForURL(/\/meetings\/[0-9a-f-]{36}$/);
  const meetingUrl = page.url();

  // The page refreshes itself while the notes are read, then shows the draft. Nothing has changed on the project yet.
  await expect(button(page, "Accept Change").first()).toBeVisible({ timeout: 60_000 });
  await expect(text(page, /Nothing below changes the project until you accept it\. 3 items are waiting for you\./)).toBeVisible();
  await expect(page.getByLabel("Summary", { exact: true }).filter(shown)).toHaveValue("Talked through the project with the client. We walked through the house.");
  await expect(page.getByRole("list", { name: "Decisions made" }).filter(shown)).toContainText("Keep the timber dining table");
  await expect(page.getByRole("list", { name: "Questions to follow up" }).filter(shown)).toContainText("Should the hallway runner stay?");

  // A change for one room, shown before and after, accepted on its own.
  const roomChange = page.getByRole("group", { name: "Change to Living Room Notes" }).filter(shown);
  await expect(roomChange).toContainText("Before");
  await expect(roomChange).toContainText("Nothing written yet");
  await expect(roomChange).toContainText("After");
  await expect(roomChange.getByLabel("Words to Add")).toHaveValue("Add built in shelving beside the fireplace");
  await roomChange.getByLabel("Words to Add").fill("Add built in shelving beside the fireplace, in oak");
  await roomChange.getByRole("button", { name: "Accept Change" }).click();
  await expect(text(page, "Living Room Notes updated")).toBeVisible();
  await expect(roomChange).toContainText("Accepted");
  await expect(roomChange.getByRole("button", { name: "Accept Change" })).toHaveCount(0);

  // The scope change is rejected and does nothing.
  const scopeChange = page.getByRole("group", { name: "Change to Scope of Work" }).filter(shown);
  await scopeChange.getByRole("button", { name: "Reject Change" }).click();
  await expect(scopeChange).toContainText("Rejected");

  // The task is edited, then added to the project.
  const task = page.getByRole("group", { name: "Task: Order fabric samples" }).filter(shown);
  await expect(task.getByLabel("Owner")).toHaveValue(people.pm.name);
  await task.getByLabel("Task").fill("");
  await task.getByRole("button", { name: "Add to Tasks" }).click();
  await expect(text(page, "Say what needs doing")).toBeVisible();
  await task.getByLabel("Task").fill("Order fabric samples");
  await task.getByLabel("Owner").fill("Client");
  await task.getByRole("button", { name: "Add to Tasks" }).click();
  await expect(text(page, "Task added to the project")).toBeVisible();
  await expect(text(page, "You have dealt with every item.")).toBeVisible();

  // Typed notes have no recording or transcript to delete.
  await expect(text(page, "This meeting was written up from typed notes.")).toBeVisible();
  await expect(button(page, "Delete Audio")).toHaveCount(0);

  // The accepted task is on the Tasks tab. The rejected scope change left the scope alone.
  await projectTab(page, "Tasks").click();
  await page.waitForURL(/\/tasks$/);
  await settled(page);
  // A task from a meeting has no phase until someone gives it one.
  const loose = page.getByRole("region", { name: "No Phase", exact: true }).filter(shown);
  await expect(loose).toContainText("Order fabric samples");
  await expect(loose).toContainText("From a Meeting");
  // The owner was written as text, so it shows as itself rather than as a team member.
  await expect(page.getByLabel("Assignee for Order fabric samples").filter(shown)).toHaveValue("other");
  await expect(page.getByLabel("Assignee for Order fabric samples").filter(shown)).toContainText("Client");
  const quick = form(page, "Add a task to Brief");
  await quick.getByRole("button", { name: "Add Task" }).click();
  await expect(quick.getByText("Say what needs doing")).toBeVisible();
  await quick.getByLabel("Add a task to Brief").fill("Book the painter");
  await quick.getByRole("button", { name: "Add Task" }).click();
  await expect(page.getByRole("region", { name: "Brief", exact: true }).filter(shown)).toContainText("Book the painter");
  await page.getByLabel("Status for Order fabric samples").filter(shown).selectOption({ label: "Done" });
  await settled(page);
  await button(page, "By Status").click();
  await expect(page.getByRole("region", { name: "Done", exact: true }).filter(shown)).toContainText("Order fabric samples");

  // The brief change is in the project's activity, and the open task is on the Overview.
  await projectTab(page, "Activity").click();
  await page.waitForURL(/\/activity$/);
  await expect(text(page, /updated the notes for the Living Room from a meeting/)).toBeVisible();
  await expect(text(page, /added a task from a meeting: Order fabric samples/)).toBeVisible();
  await page.goto(projectUrl);
  await expect(text(page, "Paint the hallway")).toHaveCount(0);
  await expect(page.getByRole("list", { name: "Open tasks" }).filter(shown)).toContainText("Book the painter");

  // Weekly summary: nothing yet, then written on demand from this week's records.
  const weekly = page.locator("#weekly-summary").filter(shown);
  await expect(weekly).toContainText("No summary yet");
  await weekly.getByRole("button", { name: "Summarise This Week" }).click();
  await expect(text(page, "This week is summarised")).toBeVisible({ timeout: 30_000 });
  await expect(weekly).toContainText("Assist Meeting Check kept moving this week");
  await expect(weekly).toContainText("1 meeting was recorded");
  await expect(weekly).toContainText("1 task was finished");
  await expect(weekly).toContainText("Nothing is stuck.");
  const chase = weekly.getByRole("list", { name: "Chase next" });
  await expect(chase.getByRole("listitem")).toHaveCount(3);
  await expect(chase).toContainText("Work through the 1 open task");
  await expect(chase.getByRole("link", { name: "Open Tasks" })).toHaveAttribute("href", /\/tasks$/);
  // Asking again replaces this week's summary rather than adding another.
  await weekly.getByRole("button", { name: "Summarise This Week" }).click();
  await expect(weekly.getByRole("button", { name: "Summarise This Week" })).toBeEnabled({ timeout: 30_000 });
  await expect(weekly.getByText(/Earlier Weeks/)).toHaveCount(0);

  // Deleting the meeting leaves the accepted task and room notes on the project.
  await page.goto(meetingUrl);
  await button(page, "Delete Meeting").click();
  await button(page, "Delete the Meeting").click();
  await page.waitForURL(/\/meetings$/);
  await expect(text(page, "No meetings yet")).toBeVisible();
  await page.goto(`${projectUrl}/tasks`);
  await settled(page);
  await button(page, "By Status").click();
  await expect(page.getByRole("region", { name: "Done", exact: true }).filter(shown)).toContainText("Order fabric samples");
});

test("weekly summary email can be turned off and on under Notifications", async ({ page }) => {
  await signIn(page, people.pmDesigner.email);
  await page.getByRole("navigation", { name: "Main" }).filter(shown).getByRole("link", { name: "Notifications" }).click();
  await page.waitForURL(/\/settings\/notifications$/);
  await expect(text(page, /the active projects you created/)).toBeVisible();
  const toggle = page.getByRole("switch", { name: "Email me the weekly project summary" }).filter(shown);
  // On unless someone turned it off. A run that stopped part way can leave it off.
  await expect(toggle).toBeVisible();
  if ((await toggle.getAttribute("aria-checked")) === "false") {
    await toggle.click();
    await expect(text(page, "Weekly summary email turned on")).toBeVisible();
    await page.reload();
  }
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await toggle.click();
  await expect(text(page, "Weekly summary email turned off")).toBeVisible();
  await page.reload();
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await toggle.click();
  await expect(text(page, "Weekly summary email turned on")).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-checked", "true");
});

const priceList = `name,sku,category,retail_price
Rebalance Armchair Deluxe,RA1,Armchairs,3000
Rebalance Armchair Classic,RA2,Armchairs,2000
Rebalance Armchair Budget,RA3,Armchairs,1200
`;

test("budget rebalancer: over budget, see a swap side by side, show another, accept and apply", async ({ page }) => {
  test.setTimeout(300_000);
  await signIn(page, people.sel.email);

  await page.goto("/suppliers/new");
  await form(page, "Supplier details").getByLabel("Supplier Name").fill("Rebalance Supplier");
  await form(page, "Supplier details").getByLabel("Trade Discount Off Retail (%)").fill("40");
  await button(page, "Add Supplier").click();
  await page.waitForURL(/\/suppliers\/[0-9a-f-]{36}$/);
  const supplierId = page.url().split("/").pop()!;
  await page.goto(`/catalogue/import?supplier=${supplierId}`);
  await page.getByLabel("Price List File").filter(shown).setInputFiles({ name: "prices.csv", mimeType: "text/csv", buffer: Buffer.from(priceList) });
  await button(page, "Check This File").click();
  await button(page, "Import 3 Products").click();
  await page.waitForURL(/\/catalogue\?supplier=/);

  // A $2,500 budget and one item whose selected product costs $3,000.
  await createProject(page, "Rebalance Check", "2500");
  await addRoom(page, "Living Room");
  await projectTab(page, "Selections").click();
  await page.waitForURL(/\/schedule$/);
  // Nothing is selected yet, so there is nothing to rebalance.
  await expect(button(page, "Rebalance the Budget")).toHaveCount(0);
  await button(page, "Add an item to Living Room").click();
  await form(page, "Add item").getByLabel("What Is Needed").fill("Rebalance Armchair");
  await form(page, "Add item").getByRole("button", { name: "Add Item" }).click();
  await button(page, "Find products for Rebalance Armchair").click();
  const options = page.getByRole("list", { name: "Options for Rebalance Armchair" }).filter(shown);
  await expect(options.getByRole("listitem")).toHaveCount(3, { timeout: 30_000 });
  await options.getByRole("button", { name: "Select Rebalance Armchair Deluxe" }).click();
  await expect(figure(page, "Over Budget By")).toHaveText("$500");
  // The options are in a drawer over the schedule. Close it to use the page underneath.
  await page.keyboard.press("Escape");
  await expect(options).toHaveCount(0);

  // The rebalancer starts at the amount over budget.
  const panel = page.locator("#rebalance").filter(shown);
  await expect(panel).toContainText("Selections are $500 over the project budget.");
  const target = panel.getByLabel("Target Saving (AUD)");
  await expect(target).toHaveValue("500");
  await target.fill("");
  await panel.getByRole("button", { name: "Rebalance the Budget" }).click();
  await expect(panel.getByText("Enter how much to save, like 1500")).toBeVisible();
  await target.fill("500");
  await panel.getByRole("button", { name: "Rebalance the Budget" }).click();

  // One swap, shown side by side, with the saving and the look match. Nothing has changed yet.
  const swaps = panel.getByRole("region", { name: "Proposed swaps" });
  const swap = swaps.getByRole("listitem", { name: "Rebalance Armchair, Living Room" });
  await expect(swap).toBeVisible({ timeout: 30_000 });
  await expect(swaps.getByRole("list", { name: "Swaps" }).getByRole("listitem")).toHaveCount(1);
  await expect(swap).toContainText("Current");
  await expect(swap).toContainText("Rebalance Armchair Deluxe");
  await expect(swap).toContainText("$3,000 each");
  await expect(swap).toContainText("Proposed");
  await expect(swap).toContainText(/Rebalance Armchair (Classic|Budget)/);
  await expect(swap).toContainText(/Saves \$(1,000|1,800), look match \d+%/);
  // People who see costs also see what the swap does to margin.
  await expect(swap).toContainText(/Margin \$[\d,.]+ becomes \$[\d,.]+ before GST/);
  await expect(swaps).toContainText("Accepted $0 of the $500 target");
  await expect(panel.getByRole("button", { name: "Apply Accepted" })).toBeDisabled();
  await expect(figure(page, "Over Budget By")).toHaveText("$500");

  // Show Another moves to the next product for the same item, and back round again.
  await expect(swap).toContainText("Option 1 of 2");
  const first = (await swap.textContent())!.includes("Rebalance Armchair Classic") ? "Classic" : "Budget";
  await swap.getByRole("button", { name: "Show another product for Rebalance Armchair" }).click();
  await expect(swap).toContainText("Option 2 of 2");
  await expect(swap).toContainText(first === "Classic" ? "Rebalance Armchair Budget" : "Rebalance Armchair Classic");
  await swap.getByRole("button", { name: "Show another product for Rebalance Armchair" }).click();
  await expect(swap).toContainText("Option 1 of 2");

  // Skip, undo, then accept. The running saving follows.
  await swap.getByRole("button", { name: "Skip the swap for Rebalance Armchair" }).click();
  await expect(swap).toContainText("Skipped");
  await swap.getByRole("button", { name: "Undo Skip" }).click();
  await swap.getByRole("button", { name: "Accept the swap for Rebalance Armchair" }).click();
  await expect(swap).toContainText("Accepted");
  await expect(swaps).toContainText(first === "Classic" ? "Accepted $1,000 of the $500 target" : "Accepted $1,800 of the $500 target");

  await panel.getByRole("button", { name: "Apply Accepted" }).click();
  await expect(text(page, "1 swap applied")).toBeVisible();
  await expect(figure(page, "Selected So Far")).toHaveText(first === "Classic" ? "$2,000" : "$1,200");
  await expect(figure(page, "Budget Left")).toHaveText(first === "Classic" ? "$500" : "$1,300");
  await button(page, "3 Options").click();
  await expect(options).toContainText("Rebalance Armchair Deluxe");

  // A locked choice is never offered for a swap.
  await options.getByRole("button", { name: "Select Rebalance Armchair Deluxe" }).click();
  await expect(figure(page, "Over Budget By")).toHaveText("$500");
  await options.getByRole("button", { name: "Lock This Choice" }).click();
  await expect(options).toContainText("Selected and Locked");
  await page.keyboard.press("Escape");
  await expect(options).toHaveCount(0);
  await panel.getByLabel("Target Saving (AUD)").fill("500");
  await panel.getByRole("button", { name: "Rebalance the Budget" }).click();
  await expect(panel.getByText(/No cheaper product that keeps the look was found with these settings/)).toBeVisible({ timeout: 30_000 });
});

// Notifications is open to clients: it is where they choose which optional emails they get.
test("clients cannot open meeting notes or tasks", async ({ page }) => {
  await signIn(page, people.client.email);
  for (const path of ["/projects/00000000-0000-4000-8000-000000000000/meetings", "/projects/00000000-0000-4000-8000-000000000000/tasks"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/dashboard$/);
  }
  const audio = await page.request.get("/api/meetings/audio/00000000-0000-4000-8000-000000000000");
  expect(audio.status()).toBe(404);
});
