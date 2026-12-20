import { expect, test, type Page } from "@playwright/test";
import { people, projectTab, settled, signIn } from "./fixtures";

const shown = { visible: true } as const;
const form = (page: Page, name: string) => page.getByRole("form", { name }).filter(shown);
const text = (page: Page, value: string | RegExp) => page.getByText(value).filter(shown);
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" }).filter(shown);
const region = (page: Page, name: string | RegExp) => page.getByRole("region", { name, exact: typeof name === "string" }).filter(shown);
const link = (page: Page, name: string | RegExp) => page.getByRole("link", { name, exact: typeof name === "string" }).filter(shown);

// The tests in this file run in order and share these names, so a later test can look for what an earlier one made.
const run = Date.now().toString(36);
const projectName = `Task Check ${run}`;
const chase = `Chase the sofa lead time ${run}`;
const mine = `Order the fabric samples ${run}`;
const templateName = `Saved Plan ${run}`;
// The project starts on a Monday well ahead, so every date the template works out is known and in the future.
const start = "2031-03-03";

async function newProjectFromTemplate(page: Page) {
  await page.goto("/projects/new?start=scratch");
  await settled(page);
  const create = page.locator("form", { has: page.getByRole("button", { name: "Create Project" }) }).filter(shown);
  await create.getByLabel("Project Name").fill(projectName);
  await create.getByLabel("Start Date").fill(start);
  await create.getByLabel("Project Template").selectOption({ label: "Standard Residential Project" });
  await create.getByRole("button", { name: "Create Project" }).click();
  await page.waitForURL(/\/projects\/[0-9a-f-]{36}$/);
  await expect(text(page, /Project created with \d+ tasks/)).toBeVisible();
  return page.url();
}

test("tasks: a template, the list, a task, the board by keyboard, the timeline, phases and the studio views", async ({ page }) => {
  test.setTimeout(300_000);
  await signIn(page, people.pm.email);
  const projectUrl = await newProjectFromTemplate(page);

  // The Tasks tab opens on the List, grouped by phase, with the template's tasks under each stage.
  await projectTab(page, "Tasks").click();
  await page.waitForURL(/\/tasks$/);
  await settled(page);
  await expect(page.getByRole("heading", { level: 1, name: "Tasks" }).filter(shown)).toBeVisible();
  const brief = region(page, "Brief");
  await expect(brief).toContainText("Hold the Briefing Meeting");
  await expect(brief).toContainText("Site Measure and Photos");
  // A new project is at the Brief stage, so that phase is the one marked.
  await expect(brief).toContainText("Current Stage");
  await expect(region(page, "Concept")).not.toContainText("Current Stage");
  // Three days into a phase that starts with the project: Thursday 6 March 2031.
  await expect(page.getByLabel("Due date for Hold the Briefing Meeting").filter(shown)).toHaveValue("2031-03-06");
  // The template gives its tasks to the project designer, who is whoever created the project.
  await expect(page.getByLabel("Assignee for Hold the Briefing Meeting").filter(shown).locator("option:checked")).toHaveText(people.pm.name);

  // The quick add line checks the title with the same words the server uses.
  const quick = form(page, "Add a task to Brief");
  await quick.getByRole("button", { name: "Add Task" }).click();
  await expect(quick.getByText("Say what needs doing")).toBeVisible();
  await quick.getByLabel("Add a task to Brief").fill(chase);
  await quick.getByRole("button", { name: "Add Task" }).click();
  await expect(text(page, "Task added")).toBeVisible();
  await expect(brief).toContainText(chase);

  // Editing in place: status, priority and assignee.
  await page.getByLabel(`Status for ${chase}`).filter(shown).selectOption({ label: "In Progress" });
  await expect(page.getByLabel(`Status for ${chase}`).filter(shown)).toHaveValue("in_progress");
  await page.getByLabel(`Priority for ${chase}`).filter(shown).selectOption({ label: "High" });
  await page.getByLabel(`Assignee for ${chase}`).filter(shown).selectOption({ label: people.pmDesigner.name });
  await settled(page);
  await page.reload();
  await settled(page);
  await expect(page.getByLabel(`Status for ${chase}`).filter(shown)).toHaveValue("in_progress");
  await expect(page.getByLabel(`Priority for ${chase}`).filter(shown)).toHaveValue("high");

  // Renaming in place refuses an empty title.
  await button(page, `Rename ${chase}`).click();
  const rename = form(page, `Rename ${chase}`);
  await rename.getByLabel("Task Title").fill("");
  await rename.getByRole("button", { name: "Save Title" }).click();
  await expect(rename.getByText("Say what needs doing")).toBeVisible();
  await rename.getByRole("button", { name: "Cancel" }).click();

  // One change for several ticked tasks.
  await page.getByLabel(`Select ${chase}`).filter(shown).check();
  await page.getByLabel("Select Site Measure and Photos").filter(shown).check();
  const bulk = form(page, "Change the selected tasks");
  await expect(bulk).toContainText("2 tasks selected");
  await bulk.getByLabel("Change").selectOption({ label: "Set Due Date" });
  await bulk.getByRole("button", { name: "Apply to Selected" }).click();
  await expect(text(page, "Choose the due date to set.")).toBeVisible();
  await bulk.getByLabel("New Due Date").fill("2031-03-12");
  await bulk.getByRole("button", { name: "Apply to Selected" }).click();
  await expect(text(page, "2 tasks updated")).toBeVisible();
  await expect(page.getByLabel(`Due date for ${chase}`).filter(shown)).toHaveValue("2031-03-12");
  await expect(page.getByLabel("Due date for Site Measure and Photos").filter(shown)).toHaveValue("2031-03-12");

  // The task's own page: details, checklist, a comment that mentions someone, and its history.
  await link(page, chase).click();
  await page.waitForURL(/\/tasks\/[0-9a-f-]{36}$/);
  await settled(page);
  const taskUrl = page.url();
  const details = form(page, "Task details");
  await details.getByLabel("Start Date").fill("2031-03-20");
  await details.getByRole("button", { name: "Save Task" }).click();
  await expect(details.getByText("The start date must be on or before the due date")).toBeVisible();
  await details.getByLabel("Start Date").fill("2031-03-10");
  await details.getByLabel("Notes").fill("The supplier promised an update this week.");
  await details.getByLabel("Tags").fill("suppliers, sofa");
  await details.getByRole("button", { name: "Save Task" }).click();
  await expect(text(page, "Task saved")).toBeVisible();

  const steps = form(page, "Add a checklist step");
  await steps.getByRole("button", { name: "Add Step" }).click();
  await expect(steps.getByText("Write the step")).toBeVisible();
  await steps.getByLabel("New Step").fill("Email the supplier");
  await steps.getByRole("button", { name: "Add Step" }).click();
  const checklist = page.getByRole("list", { name: "Checklist" }).filter(shown);
  await expect(checklist).toContainText("Email the supplier");
  // The tick is saved on the server first, so this is a click rather than a check.
  await checklist.getByLabel("Email the supplier").click();
  await expect(text(page, "1 of 1 done")).toBeVisible();

  const comment = form(page, "Add a comment");
  await comment.getByRole("button", { name: "Add Comment" }).click();
  await expect(comment.getByText("Write a comment")).toBeVisible();
  await comment.getByLabel("Mention Someone").selectOption({ label: people.pmDesigner.name });
  await expect(comment.getByLabel("New Comment")).toHaveValue(`@${people.pmDesigner.name} `);
  await comment.getByLabel("New Comment").pressSequentially("can you ring them on Monday?");
  await comment.getByRole("button", { name: "Add Comment" }).click();
  await expect(text(page, /Comment added\. 1 person was told/)).toBeVisible();
  await expect(page.getByRole("list", { name: "Comments" }).filter(shown)).toContainText("can you ring them on Monday?");
  const activity = page.getByRole("list", { name: "Task activity" }).filter(shown);
  await expect(activity).toContainText("Added a comment");
  await expect(activity).toContainText("Moved the task from To Do to In Progress");
  await expect(activity).toContainText(`Assigned the task to ${people.pmDesigner.name}`);

  // Start Timer starts the project timer with the task as its note. The Time tab shows it running.
  await button(page, "Start Timer").click();
  await expect(text(page, "Timer started")).toBeVisible();
  await page.goto(`${projectUrl}/time`);
  await settled(page);
  await expect(text(page, chase).first()).toBeVisible();
  await button(page, "Stop Timer").click();

  // The Board, moved from the keyboard: Space picks the card up, Right Arrow moves it on a column, Space drops it.
  await page.goto(`${projectUrl}/tasks?view=board`);
  await settled(page);
  await expect(region(page, /^In Progress, 1 task$/)).toContainText(chase);
  await expect(region(page, /^In Progress, 1 task$/)).toContainText("Due 12 Mar");
  await expect(region(page, /^In Progress, 1 task$/)).toContainText("1 of 1");
  const handle = button(page, `Move ${chase}`);
  await handle.focus();
  await page.keyboard.press("Space");
  await expect(handle).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("ArrowRight");
  await expect(region(page, /^Waiting/)).toContainText(chase);
  await page.keyboard.press("Space");
  await settled(page);
  await page.reload();
  await settled(page);
  await expect(region(page, /^Waiting, 1 task$/)).toContainText(chase);
  await expect(region(page, /^In Progress, 0 tasks$/)).toBeVisible();
  // Escape puts a picked up card back.
  await button(page, `Move ${chase}`).focus();
  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Escape");
  await expect(region(page, /^Waiting, 1 task$/)).toContainText(chase);

  // The Timeline is its own page, and old links to the Timeline view land on it. A bar for the phase and each dated task.
  await page.goto(`${projectUrl}/tasks?view=timeline`);
  await page.waitForURL(/\/timeline$/);
  await settled(page);
  await expect(page.getByRole("button", { name: /^Brief phase, 3 Mar 2031 to 17 Mar 2031, the current stage/ }).filter(shown)).toBeVisible();
  await expect(page.getByRole("button", { name: new RegExp(`^${chase}, Waiting, 10 Mar 2031 to 12 Mar 2031`) }).filter(shown)).toBeVisible();
  await expect(button(page, "Table")).toHaveCount(0);

  // A task set to come after another moves when that one moves. Comes After is set on the task itself.
  await link(page, chase).first().click();
  await settled(page);
  const chaseForm = form(page, "Task details");
  await chaseForm.getByLabel("Comes After").selectOption({ label: "Hold the Briefing Meeting" });
  await chaseForm.getByRole("button", { name: "Save Task" }).click();
  await expect(text(page, "Task saved")).toBeVisible();
  await page.goto(`${projectUrl}/tasks`);
  await settled(page);
  await page.getByLabel("Due date for Hold the Briefing Meeting").filter(shown).fill("2031-03-08");
  await settled(page);
  await page.reload();
  await settled(page);
  await expect(page.getByLabel(`Due date for ${chase}`).filter(shown)).toHaveValue("2031-03-14");
  // Two tasks cannot wait on each other.
  await link(page, "Hold the Briefing Meeting").first().click();
  await settled(page);
  await form(page, "Task details").getByLabel("Comes After").selectOption({ label: chase });
  await form(page, "Task details").getByRole("button", { name: "Save Task" }).click();
  await expect(text(page, "These tasks would be waiting on each other. Choose a different task to follow.")).toBeVisible();

  // Moving a phase, under Phases on the Timeline, offers to move the tasks inside it.
  await page.goto(`${projectUrl}/timeline`);
  await settled(page);
  const briefPhase = form(page, "Brief phase");
  await briefPhase.getByLabel(/^Planned Start/).fill("2031-03-10");
  await briefPhase.getByRole("button", { name: /^Save Dates/ }).click();
  const offer = page.getByRole("group", { name: "Move the tasks in this phase" }).filter(shown);
  await expect(offer).toContainText("The Brief phase now starts 7 days later.");
  await offer.getByRole("button", { name: "Move the Tasks" }).click();
  await expect(text(page, /\d+ tasks moved/)).toBeVisible();

  // Phases: a phase of the studio's own.
  const addPhase = form(page, "Add a phase");
  await addPhase.getByRole("button", { name: "Add Phase" }).click();
  await expect(addPhase.getByText("Give the phase a name")).toBeVisible();
  await addPhase.getByLabel("New Phase Name").fill("Styling Day");
  await addPhase.getByRole("button", { name: "Add Phase" }).click();
  await expect(text(page, "Phase added")).toBeVisible();
  await expect(form(page, "Styling Day phase")).toBeVisible();

  await page.goto(`${projectUrl}/tasks`);
  await settled(page);
  await expect(page.getByLabel("Due date for Hold the Briefing Meeting").filter(shown)).toHaveValue("2031-03-15");

  // Saving the plan as a template puts it in the studio's Project Templates.
  const save = form(page, "Save as a template");
  await save.getByRole("button", { name: "Save as a Template" }).click();
  await expect(save.getByText("Give the template a name")).toBeVisible();
  await save.getByLabel(/^Save This Project.s Tasks as a Template$/).fill(templateName);
  await save.getByRole("button", { name: "Save as a Template" }).click();
  await expect(text(page, "Template saved")).toBeVisible();
  await page.goto("/settings/project-templates");
  await settled(page);
  const templates = page.getByRole("list", { name: "Project templates" }).filter(shown);
  await expect(templates).toContainText(templateName);
  await expect(templates).toContainText("Standard Residential Project");
  await expect(templates).toContainText("Included With Studio Anju");
  // The saved template opens in the editor with its phases, and a nameless template is refused.
  await link(page, templateName).click();
  await page.waitForURL(/\/settings\/project-templates\/[0-9a-f-]{36}$/);
  await settled(page);
  const editor = form(page, "Project template");
  await expect(editor.getByRole("heading", { level: 1 })).toHaveText(templateName);
  await expect(editor.getByRole("status")).toHaveText("No Changes");
  // The tabs have their own addresses, and Settings holds the name.
  await editor.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(page).toHaveURL(/\?tab=settings$/);
  await editor.getByLabel("Name", { exact: true }).fill("");
  await expect(editor.getByRole("status")).toHaveText("Unsaved Changes");
  await editor.getByRole("button", { name: "Save Template" }).click();
  await expect(editor.getByText("Give the template a name").first()).toBeVisible();
  await editor.getByRole("button", { name: "Undo Changes" }).click();
  await expect(editor.getByRole("status")).toHaveText("No Changes");
  // Timeline: the phases down the side, and a phase's tasks beside them, added with Enter.
  await editor.getByRole("button", { name: "Timeline", exact: true }).click();
  await expect(editor.getByRole("region", { name: "Template timeline" })).toBeVisible();
  await editor.getByLabel(/^New task for /).first().fill("Confirm the access route");
  await editor.getByLabel(/^New task for /).first().press("Enter");
  await editor.getByRole("button", { name: "Save Template" }).click();
  await expect(editor.getByRole("status")).toHaveText("Saved");

  // The calendar shows the task on the day it is due, as a link to the task.
  await page.goto(`${projectUrl}/calendar?month=2031-03&view=agenda`);
  await settled(page);
  const agenda = page.getByRole("list", { name: "Agenda" }).filter(shown);
  await expect(agenda).toContainText(chase);
  await expect(agenda).toContainText("Task");
  await agenda.getByRole("link", { name: chase }).click();
  await expect(page).toHaveURL(taskUrl);

  // My Tasks: a task for yourself on a chosen project, grouped by when it is due.
  await page.goto("/tasks");
  await settled(page);
  await expect(page.getByRole("heading", { level: 1, name: "Tasks" }).filter(shown)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Needs Attention" }).filter(shown)).toBeVisible();
  const own = form(page, "Add a task for yourself");
  await own.getByRole("button", { name: "Add Task" }).click();
  await expect(own.getByText("Say what needs doing")).toBeVisible();
  await expect(own.getByText("Choose a project")).toBeVisible();
  await own.getByLabel("Add a task for yourself").fill(mine);
  await own.getByLabel("Project").selectOption({ label: projectName });
  await own.getByRole("button", { name: "Add Task" }).click();
  await expect(text(page, "Task added")).toBeVisible();
  await expect(region(page, "No Date")).toContainText(mine);

  // Studio Tasks, for a studio admin: the workload strip and the filters.
  await link(page, "Studio Tasks").click();
  await page.waitForURL(/view=studio/);
  await settled(page);
  await expect(region(page, "Workload")).toContainText(people.pmDesigner.name);
  const filters = page.getByRole("search", { name: "Filter studio tasks" }).filter(shown);
  await filters.getByLabel("Person").selectOption({ label: people.pmDesigner.name });
  await filters.getByLabel("Status").selectOption({ label: "Waiting" });
  await filters.getByRole("button", { name: "Apply Filters" }).click();
  await page.waitForURL(/person=/);
  const studioList = page.getByRole("list", { name: "Studio tasks" }).filter(shown);
  await expect(studioList).toContainText(chase);
  await expect(studioList).not.toContainText(mine);
});

test("tasks: a designer gets the assignment and the mention in their inbox, and has no studio view", async ({ page }) => {
  await signIn(page, people.pmDesigner.email);

  await page.goto("/inbox?type=task");
  await settled(page);
  await expect(text(page, `Task Assigned to You: ${chase}`).first()).toBeVisible();
  await expect(text(page, `${people.pm.name} Mentioned You`).first()).toBeVisible();

  // My Tasks lists the task given to them. Studio Tasks and the template settings are for studio admins.
  await page.goto("/tasks");
  await settled(page);
  await expect(page.getByRole("region", { name: "My tasks" }).filter(shown)).toContainText(chase);
  await expect(link(page, "Studio Tasks")).toHaveCount(0);
  await page.goto("/tasks?view=studio");
  await settled(page);
  await expect(region(page, "Workload")).toHaveCount(0);
  await page.goto("/settings/project-templates");
  await expect(page).toHaveURL(/\/dashboard$/);

  // A designer can still tick their task off.
  await page.goto("/tasks");
  await settled(page);
  await page.getByLabel(`Mark done: ${chase}`).filter(shown).click();
  await settled(page);
  await page.reload();
  await settled(page);
  await expect(text(page, chase)).toHaveCount(0);
});

test("tasks: clients cannot open tasks, templates or task files", async ({ page }) => {
  await signIn(page, people.client.email);
  for (const path of ["/tasks", "/tasks?view=studio", "/settings/project-templates", "/settings/project-templates/new", "/projects/00000000-0000-4000-8000-000000000000/tasks/00000000-0000-4000-8000-000000000000"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/dashboard$/);
  }
  await expect(page.getByRole("navigation", { name: "Main" }).filter(shown).getByRole("link", { name: "Tasks", exact: true })).toHaveCount(0);
  const file = await page.request.get("/api/tasks/attachments/00000000-0000-4000-8000-000000000000");
  expect(file.status()).toBe(404);
});
