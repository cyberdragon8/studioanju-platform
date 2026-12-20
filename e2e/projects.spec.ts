import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { currentProjectPage, otherStudioProjectName, people, projectTab, signIn } from "./fixtures";

const state = () => JSON.parse(readFileSync("/tmp/studioanju-e2e-state.json", "utf8")) as { otherProjectId: string; otherClientId: string };
const errors = (page: Page) => page.locator("p[role=alert]:visible");
const figure = (page: Page, label: string) => page.locator("dl > div", { hasText: label }).locator("dd").filter({ visible: true });

const briefText = `Hi team, we would love your help refreshing our family home in Hawthorne. We want a warm, relaxed coastal feel in the living room, dining room and main bedroom. Our budget is $88,000 including GST and we need it finished before the end of March.`;

async function createProject(page: Page, name: string, budget = "110000") {
  await page.goto("/projects/new?start=scratch");
  const form = page.locator("form", { has: page.getByRole("button", { name: "Create Project" }).filter({ visible: true }) });
  await form.getByLabel("Project Name").filter({ visible: true }).fill(name);
  await form.getByLabel("Client Budget (AUD)").filter({ visible: true }).fill(budget);
  await form.getByRole("button", { name: "Create Project" }).filter({ visible: true }).click();
  await page.waitForURL(/\/projects\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { level: 1 }).filter({ visible: true })).toHaveText(name);
}

test.describe("projects", () => {
  test.beforeEach(async ({ page }) => {
    await signIn(page, people.pm.email);
  });

  test("project form validates, then budget, GST and margin add up", async ({ page }) => {
    await page.goto("/projects/new?start=scratch");
    const form = page.locator("form", { has: page.getByRole("button", { name: "Create Project" }).filter({ visible: true }) });
    await form.getByRole("button", { name: "Create Project" }).filter({ visible: true }).click();
    await expect(errors(page)).toHaveText(["Enter a project name"]);

    await form.getByLabel("Project Name").filter({ visible: true }).fill("Paddington Terrace");
    await form.getByLabel("Client Budget (AUD)").filter({ visible: true }).fill("lots");
    await form.getByLabel("Start Date").filter({ visible: true }).fill("2027-03-01");
    await form.getByLabel("Target Completion Date").filter({ visible: true }).fill("2027-02-01");
    await form.getByLabel("Target Studio Margin (%)").filter({ visible: true }).fill("140");
    await form.getByRole("button", { name: "Create Project" }).filter({ visible: true }).click();
    await expect(page.getByText("Enter an amount like 45000 or 45,000.50").filter({ visible: true })).toBeVisible();
    await expect(page.getByText("The target date cannot be before the start date").filter({ visible: true })).toBeVisible();
    await expect(page.getByText("Enter a percentage between 0 and 90").filter({ visible: true })).toBeVisible();
    await expect(page).toHaveURL(/\/projects\/new\?start=scratch$/);

    await form.getByLabel("Client Budget (AUD)").filter({ visible: true }).fill("110,000");
    await form.getByLabel("Target Completion Date").filter({ visible: true }).fill("2027-05-28");
    await form.getByLabel("Target Studio Margin (%)").filter({ visible: true }).fill("25");
    await form.getByLabel("Client", { exact: true }).filter({ visible: true }).selectOption("new");
    await form.getByLabel("New Client Name").filter({ visible: true }).fill("Morgan Lee");
    await form.getByRole("button", { name: "Create Project" }).filter({ visible: true }).click();
    await page.waitForURL(/\/projects\/[0-9a-f-]{36}$/);

    await expect(page.getByRole("heading", { level: 1 }).filter({ visible: true })).toHaveText("Paddington Terrace");
    await expect(page.getByText("Morgan Lee").filter({ visible: true })).toBeVisible();
    // The overview has the key numbers and the dates; the full budget breakdown is on the Budget page.
    await expect(page.getByRole("list", { name: "Key facts" }).filter({ visible: true })).toContainText("$110,000");
    await expect(page.getByText("1 Mar 2027 to 28 May 2027").filter({ visible: true })).toBeVisible();
    await projectTab(page, "Budget").click();
    await page.waitForURL(/\/budget$/);
    await expect(figure(page, "Client Budget Including GST")).toHaveText("$110,000");
    await expect(figure(page, "Before GST")).toHaveText("$100,000");
    await expect(figure(page, "Target Margin (25%)")).toHaveText("$25,000");
    await expect(figure(page, "Most to Spend With Suppliers")).toHaveText("$75,000");
  });

  test("rooms can be added, edited and removed, and over allocation is flagged", async ({ page }) => {
    await createProject(page, "Room Budget Check");
    // Rooms have their own tab, with the room budgets against the project budget.
    await projectTab(page, "Rooms").click();
    await page.waitForURL(/\/rooms$/);
    await expect(page.getByRole("heading", { level: 1 }).filter({ visible: true })).toHaveText("Rooms");

    await page.getByRole("button", { name: "Add a Room" }).filter({ visible: true }).click();
    const add = page.getByRole("form", { name: "Add room" }).filter({ visible: true });
    await add.getByRole("button", { name: "Add Room" }).filter({ visible: true }).click();
    await expect(errors(page)).toHaveText(["Enter a room name, like Living Room"]);
    await add.getByLabel("Room Name").filter({ visible: true }).fill("Living Room");
    await add.getByLabel("Length (m)").filter({ visible: true }).fill("450");
    await add.getByLabel("Width (m)").filter({ visible: true }).fill("4.5");
    await add.getByLabel("Width (m)").filter({ visible: true }).blur();
    await expect(page.getByText("Enter metres between 0.1 and 100").filter({ visible: true })).toBeVisible();
    await add.getByLabel("Length (m)").filter({ visible: true }).fill("6.2");
    await add.getByLabel("Room Budget (AUD)").filter({ visible: true }).fill("60000");
    await add.getByRole("button", { name: "Add Room" }).filter({ visible: true }).click();
    await expect(page.getByText("6.2 m long").filter({ visible: true })).toBeVisible();
    await expect(figure(page, "Allocated to Rooms")).toHaveText("$60,000");
    await expect(figure(page, "Left to Allocate")).toHaveText("$50,000");

    await page.getByRole("button", { name: "Add a Room" }).filter({ visible: true }).click();
    await page.getByRole("form", { name: "Add room" }).filter({ visible: true }).getByLabel("Room Name").filter({ visible: true }).fill("Kitchen");
    await page.getByRole("form", { name: "Add room" }).filter({ visible: true }).getByLabel("Room Budget (AUD)").filter({ visible: true }).fill("70000");
    await page.getByRole("form", { name: "Add room" }).filter({ visible: true }).getByRole("button", { name: "Add Room" }).filter({ visible: true }).click();
    await expect(figure(page, "Over Allocated By")).toHaveText("$20,000");
    await expect(page.getByText("Room budgets add up to more than the project budget").filter({ visible: true })).toBeVisible();

    await page.getByRole("button", { name: "Edit Kitchen" }).filter({ visible: true }).click();
    const edit = page.getByRole("form", { name: "Edit room" }).filter({ visible: true });
    await edit.getByLabel("Room Budget (AUD)").filter({ visible: true }).fill("40000");
    await edit.getByRole("button", { name: "Save Room" }).filter({ visible: true }).click();
    await expect(figure(page, "Left to Allocate")).toHaveText("$10,000");

    await page.getByRole("button", { name: "Remove Living Room" }).filter({ visible: true }).click();
    await page.getByRole("button", { name: "Confirm Remove" }).filter({ visible: true }).click();
    await expect(page.getByText("6.2 m long").filter({ visible: true })).toHaveCount(0);
    await expect(figure(page, "Allocated to Rooms")).toHaveText("$40,000");
  });

  test("stage changes are saved", async ({ page }) => {
    await createProject(page, "Stage Check");
    // The stage bar shows the six steps, and each step is also how the stage is changed.
    const bar = page.locator("[data-guide='project.stage-bar']").filter({ visible: true });
    await expect(bar.locator("[aria-current=step]")).toContainText("Brief");
    await bar.getByRole("button", { name: /^Design/ }).click();
    await expect(page.getByText("Move the Project to Design?").filter({ visible: true })).toBeVisible();
    await page.getByRole("button", { name: "Move to Design" }).filter({ visible: true }).click();
    await expect(page.getByText("Moved to Design").filter({ visible: true })).toBeVisible();
    await page.reload();
    await expect(bar.locator("[aria-current=step]")).toContainText("Design");
    // Installation is never picked by hand: it explains itself and offers Deliveries.
    await bar.getByRole("button", { name: /^Installation/ }).click();
    await expect(page.getByText("Installation Starts by Itself").filter({ visible: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Open Deliveries" }).filter({ visible: true })).toBeVisible();
    await page.keyboard.press("Escape");
    // Settings shows the same six steps.
    await projectTab(page, "Settings").click();
    await page.waitForURL(/\/settings$/);
    await expect(page.locator("[data-guide='project.stage-settings'] [aria-current=step]").filter({ visible: true })).toContainText("Design");
    await page.goto("/projects");
    await expect(page.getByRole("link", { name: /Stage Check/ }).filter({ visible: true })).toContainText("Design");
  });

  test("the next step, room budget bars and activity follow the project", async ({ page }) => {
    await createProject(page, "Flow Check", "");
    const next = page.getByRole("region", { name: "Next step" }).filter({ visible: true });
    // A new project starts at Brief: the rooms and their sizes come first.
    await expect(next.getByRole("heading", { level: 2 })).toHaveText("Add the Rooms and Their Sizes");
    await expect(next.getByRole("link", { name: "Show Me How" })).toHaveAttribute("href", "/learn/project-setup");
    await next.getByRole("link", { name: "Add Rooms" }).click();
    await page.waitForURL(/\/rooms$/);
    await expect(currentProjectPage(page)).toContainText("Rooms");

    await page.getByRole("button", { name: "Add a Room" }).filter({ visible: true }).click();
    const add = page.getByRole("form", { name: "Add room" }).filter({ visible: true });
    await add.getByLabel("Room Name").filter({ visible: true }).fill("Living Room");
    await add.getByLabel("Length (m)").filter({ visible: true }).fill("5");
    await add.getByLabel("Width (m)").filter({ visible: true }).fill("4");
    await add.getByLabel("Room Budget (AUD)").filter({ visible: true }).fill("20000");
    await add.getByRole("button", { name: "Add Room" }).filter({ visible: true }).click();
    await expect(page.getByRole("button", { name: "Edit Living Room" }).filter({ visible: true })).toBeVisible();
    // The room's budget bar, with nothing selected yet, and its steps from inspiration to a render.
    await expect(page.getByText("$0 selected of $20,000").filter({ visible: true })).toBeVisible();
    await expect(page.getByRole("list", { name: "Room progress" }).filter({ visible: true }).getByRole("link", { name: /^Inspiration/ })).toHaveAttribute("href", /\/inspiration\?room=/);

    await projectTab(page, "Overview").click();
    await page.waitForURL(/\/projects\/[0-9a-f-]{36}$/);
    await expect(next.getByRole("heading", { level: 2 })).toHaveText("Add the Client Budget");
    await next.getByRole("link", { name: "Add the Budget" }).click();
    await page.waitForURL(/\/edit$/);
    await page.getByLabel("Client Budget (AUD)").filter({ visible: true }).fill("50000");
    await page.getByRole("button", { name: "Save Project" }).filter({ visible: true }).click();
    await page.waitForURL(/\/projects\/[0-9a-f-]{36}$/);
    await expect(next.getByRole("heading", { level: 2 })).toHaveText("Add Inspiration");
    await expect(next.getByRole("link", { name: "Add Inspiration" })).toHaveAttribute("href", /\/inspiration$/);

    // Activity, behind its button in the menu row: newest first, in plain words, grouped under today.
    await page.getByRole("button", { name: /^Activity/ }).filter({ visible: true }).click();
    const activity = page.getByRole("dialog", { name: "Activity" });
    await expect(activity.getByRole("region", { name: "Today" })).toBeVisible();
    await expect(activity.getByRole("listitem")).toHaveText([/Parker updated the project details/, /Parker added a room/, /Parker created the project/]);
    await expect(activity.getByRole("link", { name: "Show All" })).toBeVisible();
    await page.keyboard.press("Escape");

    await page.goto(`${page.url()}/activity`);
    await expect(page.getByRole("heading", { level: 1 }).filter({ visible: true })).toHaveText("Activity");
    await expect(page.getByText("Parker created the project").filter({ visible: true })).toBeVisible();
  });

  test("the New Project page is a step by step wizard that checks each step, with the full form a link away", async ({ page }) => {
    const shown = { visible: true } as const;
    const step = (name: string) => page.getByRole("heading", { level: 2, name: new RegExp(`^${name}`) }).filter(shown);
    const next = () => page.getByRole("button", { name: /^Continue/ }).filter(shown).click();
    const name = `Wizard Check ${Date.now().toString(36)}`;

    await page.goto("/projects/new");
    await expect(page.getByRole("heading", { level: 1 }).filter(shown)).toHaveText("New Project");
    await expect(step("Start From")).toBeVisible();
    await expect(page.getByRole("link", { name: "Use the full project form" }).filter(shown)).toHaveAttribute("href", "/projects/new?start=scratch");

    // Nothing moves on until each step has what it needs.
    await next();
    await expect(page.getByText("Choose how to start").filter(shown)).toBeVisible();
    await page.getByRole("button", { name: /^Fresh/ }).filter(shown).click();
    await next();
    await expect(step("Client")).toBeVisible();
    await next();
    await expect(page.getByText("Enter the client's name").filter(shown)).toBeVisible();
    await page.getByLabel("Client Name").filter(shown).fill("Wizard Client");
    await next();
    await expect(step("Project")).toBeVisible();
    await next();
    await expect(page.getByText("Enter a project name").filter(shown)).toBeVisible();
    await page.getByLabel("Project Name").filter(shown).fill(name);
    for (const s of ["Rooms", "Brief and Inspiration", "Team and Client", "Next Step", "Review"]) {
      await next();
      await expect(step(s)).toBeVisible();
    }
    await page.getByRole("button", { name: /^Create$/ }).filter(shown).click();
    await page.waitForURL(/\/projects\/[0-9a-f-]{36}$/);
    await expect(page.getByRole("heading", { level: 1 }).filter(shown)).toHaveText(name);
  });

  test("pasted document becomes a reviewed draft before anything is saved", async ({ page }) => {
    await page.goto("/projects/new?start=document");
    const panel = page.getByRole("form", { name: "Import a document" }).filter({ visible: true });
    await panel.getByRole("tab", { name: "Paste Text" }).filter({ visible: true }).click();
    await panel.getByLabel("Document Text").filter({ visible: true }).fill("Too short");
    await panel.getByRole("button", { name: "Read This Document" }).filter({ visible: true }).click();
    await expect(page.getByText("Paste at least a few sentences").filter({ visible: true })).toBeVisible();

    await panel.getByLabel("Document Text").filter({ visible: true }).fill(briefText);
    await panel.getByRole("button", { name: "Read This Document" }).filter({ visible: true }).click();
    await page.waitForURL(/\/documents\/[0-9a-f-]{36}$/);
    await expect(page.getByText("Check this draft before applying it.").filter({ visible: true })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText("Is the existing sofa staying?").filter({ visible: true })).toBeVisible();
    await expect(page.getByLabel("Project Name").filter({ visible: true })).toHaveValue("Hawthorne Family Home Refresh");
    await expect(page.getByLabel("Client Budget (AUD)").filter({ visible: true })).toHaveValue("88000");

    // Until the draft is applied the project is still untouched.
    const projectUrl = page.url().replace(/\/documents\/.*$/, "");
    const other = await page.context().newPage();
    await other.goto(projectUrl);
    await expect(other.getByRole("heading", { level: 1 }).filter({ visible: true })).toHaveText("Untitled Project");
    await expect(other.getByRole("region", { name: "Next step" }).filter({ visible: true }).getByRole("heading", { level: 2 })).toHaveText("Add the Rooms and Their Sizes");
    await other.close();

    await page.getByLabel("Client Budget (AUD)").filter({ visible: true }).fill("nope");
    await page.getByLabel("Client Budget (AUD)").filter({ visible: true }).blur();
    await expect(page.getByText("Enter an amount like 45000 or 45,000.50").filter({ visible: true })).toBeVisible();
    await page.getByRole("button", { name: "Apply to Project" }).filter({ visible: true }).click();
    await expect(page.getByText("Some details need fixing.").filter({ visible: true })).toBeVisible();
    await page.getByLabel("Client Budget (AUD)").filter({ visible: true }).fill("88000");
    await page.getByLabel("Add This Room").filter({ visible: true }).nth(1).uncheck();
    await page.getByRole("button", { name: "Apply to Project" }).filter({ visible: true }).click();

    await page.waitForURL(/\/projects\/[0-9a-f-]{36}$/);
    await expect(page.getByRole("heading", { level: 1 }).filter({ visible: true })).toHaveText("Hawthorne Family Home Refresh");
    await expect(page.getByText("Priya Raman, 12 Example Street, Hawthorne QLD 4171").filter({ visible: true })).toBeVisible();
    await projectTab(page, "Budget").click();
    await expect(figure(page, "Client Budget Including GST")).toHaveText("$88,000");
    await expect(figure(page, "Allocated to Rooms")).toHaveText("$62,000");
    await projectTab(page, "Rooms").click();
    await expect(page.getByRole("button", { name: "Edit Living Room" }).filter({ visible: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Edit Main Bedroom" }).filter({ visible: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Edit Dining Room" }).filter({ visible: true })).toHaveCount(0);

    await page.goto("/clients");
    await expect(page.getByRole("link", { name: /Priya Raman/ }).filter({ visible: true })).toContainText("priya@example.com");
  });

  test("uploaded file is checked, stored privately and read into a draft", async ({ page }) => {
    await createProject(page, "Upload Check", "50000");
    // Documents are imported on their own page, under Project.
    await projectTab(page, "Import").click();
    await page.waitForURL(/\/documents$/);
    const panel = page.getByRole("form", { name: "Import a document" }).filter({ visible: true });

    await panel.getByRole("button", { name: "Read This Document" }).filter({ visible: true }).click();
    await expect(page.getByText("Choose a file to upload").filter({ visible: true })).toBeVisible();
    await panel.getByLabel("File", { exact: true }).filter({ visible: true }).setInputFiles({ name: "photo.png", mimeType: "image/png", buffer: Buffer.from("not a document") });
    await expect(page.getByText("Upload a PDF, Word (.docx) or text file").filter({ visible: true })).toBeVisible();

    await panel.getByLabel("File", { exact: true }).filter({ visible: true }).setInputFiles({ name: "client brief.txt", mimeType: "text/plain", buffer: Buffer.from(briefText) });
    await panel.getByRole("button", { name: "Read This Document" }).filter({ visible: true }).click();
    await page.waitForURL(/\/documents\/[0-9a-f-]{36}$/, { timeout: 30_000 });
    await expect(page.getByText("Check this draft before applying it.").filter({ visible: true })).toBeVisible({ timeout: 30_000 });
    await page.getByRole("button", { name: "Apply to Project" }).filter({ visible: true }).click();
    await page.waitForURL(/\/projects\/[0-9a-f-]{36}$/);
    await projectTab(page, "Import").click();
    await expect(page.getByRole("link", { name: "client brief.txt" }).filter({ visible: true })).toBeVisible();
    await projectTab(page, "Rooms").click();
    await expect(page.getByRole("button", { name: "Edit Dining Room" }).filter({ visible: true })).toBeVisible();
  });

  test("proposal can be written, edited, saved and downloaded as a PDF", async ({ page }) => {
    await createProject(page, "Proposal Check");
    await projectTab(page, "Approvals").click();
    await page.getByRole("link", { name: "Open Proposal" }).filter({ visible: true }).click();
    await page.waitForURL(/\/proposal$/);
    const start = page.getByRole("form", { name: "Write a proposal" }).filter({ visible: true });
    await start.getByLabel("Design Fee Including GST (AUD)").filter({ visible: true }).fill("abc");
    await start.getByRole("button", { name: "Write Proposal" }).filter({ visible: true }).click();
    await expect(page.getByText("Enter an amount like 45000 or 45,000.50").filter({ visible: true })).toBeVisible();
    await start.getByLabel("Design Fee Including GST (AUD)").filter({ visible: true }).fill("8800");
    await start.getByRole("button", { name: "Write Proposal" }).filter({ visible: true }).click();

    const editor = page.getByRole("form", { name: "Edit proposal" }).filter({ visible: true });
    await expect(editor.getByLabel("Proposal Title").filter({ visible: true })).toHaveValue("Interior Design Proposal: Proposal Check");
    // Nothing to save yet: the bar says so in words, with no Save button.
    await expect(editor.getByRole("status").filter({ hasText: "No Changes" })).toBeVisible();
    await expect(editor.getByRole("button", { name: "Save Proposal" })).toHaveCount(0);

    await editor.getByLabel("Section Heading").filter({ visible: true }).first().fill("");
    await editor.getByLabel("Proposal Title").filter({ visible: true }).fill("Proposal for the Lee Residence");
    await editor.getByRole("button", { name: "Save Proposal" }).filter({ visible: true }).click();
    await expect(page.getByText("Enter a heading").filter({ visible: true })).toBeVisible();
    await editor.getByLabel("Section Heading").filter({ visible: true }).first().fill("Welcome");
    await editor.getByRole("button", { name: "Save Proposal" }).filter({ visible: true }).click();
    await expect(page.getByText("Proposal saved").filter({ visible: true })).toBeVisible();

    const href = await editor.getByRole("link", { name: "Download PDF" }).filter({ visible: true }).getAttribute("href");
    const response = await page.request.get(href!);
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toBe("application/pdf");
    expect(response.headers()["content-disposition"]).toContain("Proposal-Check-Proposal.pdf");
    expect((await response.body()).subarray(0, 5).toString()).toBe("%PDF-");

    await page.reload();
    await expect(page.getByLabel("Proposal Title").filter({ visible: true })).toHaveValue("Proposal for the Lee Residence");
  });

  test("clients can be added and edited with validation", async ({ page }) => {
    await page.goto("/clients/new");
    await page.getByRole("button", { name: "Add Client" }).filter({ visible: true }).click();
    await expect(errors(page)).toHaveText(["Enter the client's name"]);
    await page.getByLabel("Client Name").filter({ visible: true }).fill("Jordan Avery");
    await page.getByLabel("Email Address").filter({ visible: true }).fill("jordan@");
    await page.getByLabel("Phone").filter({ visible: true }).fill("abc");
    await page.getByRole("button", { name: "Add Client" }).filter({ visible: true }).click();
    await expect(page.getByText("Enter an email address like name@example.com").filter({ visible: true })).toBeVisible();
    await expect(page.getByText("Enter an Australian phone number with its area code").filter({ visible: true })).toBeVisible();
    await page.getByLabel("Email Address").filter({ visible: true }).fill("jordan@example.com");
    await page.getByLabel("Phone").filter({ visible: true }).fill("0400 000 000");
    await page.getByRole("button", { name: "Add Client" }).filter({ visible: true }).click();
    await page.waitForURL(/\/clients$/);
    await page.getByRole("link", { name: /Jordan Avery/ }).filter({ visible: true }).click();
    await page.getByLabel("Phone").filter({ visible: true }).fill("0411 222 333");
    await page.getByRole("button", { name: "Save Client" }).filter({ visible: true }).click();
    await page.waitForURL(/\/clients$/);
    await expect(page.getByRole("link", { name: /Jordan Avery/ }).filter({ visible: true })).toContainText("0411 222 333");
  });

  test("another studio's projects, clients and files cannot be reached", async ({ page }) => {
    const { otherProjectId, otherClientId } = state();
    await page.goto("/projects");
    await expect(page.getByText(otherStudioProjectName).filter({ visible: true })).toHaveCount(0);
    await page.goto("/clients");
    await expect(page.getByText("Other Studio Client").filter({ visible: true })).toHaveCount(0);

    for (const path of [`/projects/${otherProjectId}`, `/projects/${otherProjectId}/edit`, `/projects/${otherProjectId}/proposal`, `/clients/${otherClientId}`]) {
      await page.goto(path);
      await expect(page.getByText("That page is not here.").filter({ visible: true })).toBeVisible();
      await expect(page.getByText(otherStudioProjectName).filter({ visible: true })).toHaveCount(0);
    }
    const pdf = await page.request.get(`/api/projects/${otherProjectId}/proposals/${otherProjectId}/pdf`);
    expect(pdf.status()).toBe(404);

    const token = await page.request.post("/api/uploads", {
      data: { type: "blob.generate-client-token", payload: { pathname: `studios/x/projects/${otherProjectId}/a.txt`, clientPayload: otherProjectId, multipart: false, callbackUrl: "" } },
    });
    expect(token.status()).toBe(400);
  });
});

test("a designer can run projects but cannot change the margin", async ({ page }) => {
  await signIn(page, people.pmDesigner.email);
  await page.goto("/projects/new?start=scratch");
  const form = page.locator("form", { has: page.getByRole("button", { name: "Create Project" }).filter({ visible: true }) });
  await expect(form.getByLabel("Target Studio Margin (%)").filter({ visible: true })).toHaveAttribute("readonly", "");
  await form.getByLabel("Project Name").filter({ visible: true }).fill("Designer Project");
  await form.getByLabel("Client Budget (AUD)").filter({ visible: true }).fill("110000");
  // Even if the field is forced, the server keeps the studio margin.
  await form.getByLabel("Target Studio Margin (%)").filter({ visible: true }).evaluate((el: HTMLInputElement) => el.removeAttribute("readonly"));
  await form.getByLabel("Target Studio Margin (%)").filter({ visible: true }).fill("5");
  await form.getByRole("button", { name: "Create Project" }).filter({ visible: true }).click();
  await page.waitForURL(/\/projects\/[0-9a-f-]{36}$/);
  await projectTab(page, "Budget").click();
  await expect(figure(page, "Target Margin (25%)")).toHaveText("$25,000");
});

test("clients cannot open projects", async ({ page }) => {
  await signIn(page, people.client.email);
  await expect(page.getByRole("link", { name: "Projects", exact: true }).filter({ visible: true })).toHaveCount(0);
  for (const path of ["/projects", "/projects/new", "/clients"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/dashboard$/);
  }
});
