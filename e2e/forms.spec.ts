import { expect, test, type Page } from "@playwright/test";
import { people, settled, signIn } from "./fixtures";

// Every form checks what is typed as each field is left and again on submit, with the message beside the field.
// These cover the shared email and Australian phone checks on a few representative forms. Phone numbers are from
// the ranges kept for fiction: 0491 570 xxx mobiles and 5550 xxxx landlines.

const shown = { visible: true } as const;
const form = (page: Page, name: string) => page.getByRole("form", { name }).filter(shown);
const text = (page: Page, value: string | RegExp) => page.getByText(value).filter(shown);
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" }).filter(shown);
const run = Date.now().toString(36);

const emailMessage = "Enter an email address like name@example.com";
const phoneMessage = "Enter an Australian phone number with its area code";

test("forms: the sign in email is checked on leaving the field", async ({ page }) => {
  await page.goto("/sign-in");
  const email = page.getByLabel("Email Address").filter(shown);
  await expect(email).toHaveAttribute("type", "email");
  await expect(email).toHaveAttribute("autocomplete", "email");
  await email.fill("name@example");
  await email.blur();
  await expect(text(page, emailMessage)).toBeVisible();
  await expect(email).toHaveAttribute("aria-invalid", "true");
  const described = await email.getAttribute("aria-describedby");
  await expect(page.locator(`[id="${described}"]`)).toHaveText(emailMessage);
  await email.fill("name@example.com");
  await email.blur();
  await expect(text(page, emailMessage)).toHaveCount(0);
});

test("forms: a client's email and phone are checked, tidied and shown the usual way", async ({ page }) => {
  await signIn(page, people.pm.email);
  await page.goto("/clients/new");
  await settled(page);
  const name = `Forms Check ${run}`;
  const email = page.getByLabel("Email Address").filter(shown);
  const phone = page.getByLabel("Phone", { exact: true }).filter(shown);
  await expect(phone).toHaveAttribute("type", "tel");
  await expect(phone).toHaveAttribute("inputmode", "tel");

  // Each field says what is wrong as soon as it is left, without pressing the button.
  await email.fill("forms.check@");
  await email.blur();
  await expect(text(page, emailMessage)).toBeVisible();
  await phone.fill("+1 415 555 0100");
  await phone.blur();
  await expect(text(page, phoneMessage)).toBeVisible();
  await expect(phone).toHaveAttribute("aria-invalid", "true");
  // A local number without its area code is not enough.
  await phone.fill("5550 1234");
  await phone.blur();
  await expect(text(page, phoneMessage)).toBeVisible();

  // Submitting with mistakes saves nothing and puts the cursor in the first field that is wrong.
  await button(page, "Add Client").click();
  await expect(text(page, "Enter the client's name")).toBeVisible();
  await expect(page.getByLabel("Client Name").filter(shown)).toBeFocused();
  await expect(page).toHaveURL(/\/clients\/new$/);

  // A mobile typed without spaces is tidied when the field is left.
  await page.getByLabel("Client Name").filter(shown).fill(name);
  await email.fill(`Forms.Check.${run}@Example.com`);
  await phone.fill("0491570156");
  await phone.blur();
  await expect(phone).toHaveValue("0491 570 156");
  await expect(text(page, phoneMessage)).toHaveCount(0);
  await button(page, "Add Client").click();
  await page.waitForURL(/\/clients$/);

  // The list shows the number the way people read it and the email in lower case.
  const row = page.getByRole("link", { name: new RegExp(name) }).filter(shown);
  await expect(row).toContainText("0491 570 156");
  await expect(row).toContainText(`forms.check.${run}@example.com`);

  // A landline with its area code is fine for a client, in any usual layout.
  await row.click();
  await page.getByLabel("Phone", { exact: true }).filter(shown).fill("(07) 5550 1234");
  await button(page, "Save Client").click();
  await page.waitForURL(/\/clients$/);
  await expect(page.getByRole("link", { name: new RegExp(name) }).filter(shown)).toContainText("07 5550 1234");
});

test("forms: a trade contact's email and phone are checked beside each field", async ({ page }) => {
  await signIn(page, people.pm.email);
  await page.goto("/inbox/email/contacts");
  await settled(page);
  const add = form(page, "Add a trade contact");
  const name = `Forms Trade ${run}`;
  await add.getByLabel("Name", { exact: true }).fill(name);
  await add.getByLabel("Trade").selectOption("Builder");
  await add.getByLabel("Email").fill("trade at example.com");
  await add.getByLabel("Phone").fill("12345");
  await add.getByRole("button", { name: "Add Contact" }).click();
  await expect(text(page, emailMessage)).toBeVisible();
  await expect(text(page, phoneMessage)).toBeVisible();
  await expect(add.getByLabel("Email")).toBeFocused();
  await expect(add.getByLabel("Email")).toHaveAttribute("aria-invalid", "true");

  await add.getByLabel("Email").fill(`forms.trade.${run}@e2e-trade.studioanju.test`);
  await add.getByLabel("Phone").fill("+61 491 570 157");
  await add.getByRole("button", { name: "Add Contact" }).click();
  await expect(text(page, "Contact added")).toBeVisible();
  const contact = page.getByRole("list", { name: "Trade contacts" }).filter(shown).getByRole("listitem").filter({ hasText: name });
  await expect(contact).toContainText("0491 570 157");
});

test("forms: a new email names the address that is wrong", async ({ page }) => {
  await signIn(page, people.pm.email);
  await page.goto("/inbox/email");
  await settled(page);
  await page.getByRole("link", { name: "New Email" }).filter(shown).click();
  const compose = form(page, "New email");
  const to = compose.getByLabel("To", { exact: true });

  // Nothing is sent while a field is wrong, and each field says why.
  await compose.getByRole("button", { name: "Send", exact: true }).click();
  await expect(text(page, "Add at least one address")).toBeVisible();
  await expect(text(page, "Enter a subject")).toBeVisible();
  await expect(text(page, "Write the message")).toBeVisible();
  await expect(to).toBeFocused();

  await to.fill("first@example.com, second@example, third@example.com");
  await compose.getByLabel("Subject").click();
  await expect(text(page, "second@example is not an email address like name@example.com")).toBeVisible();
  await expect(to).toHaveAttribute("aria-invalid", "true");

  await compose.getByRole("button", { name: "Add Cc or Bcc" }).click();
  await compose.getByLabel("Cc", { exact: true }).fill("Not An Address");
  await compose.getByLabel("Subject").click();
  await expect(text(page, "Not An Address is not an email address like name@example.com")).toBeVisible();

  // Fixing the address clears its message straight away.
  await to.fill("first@example.com, second@example.com");
  await expect(text(page, /second@example is not an email address/)).toHaveCount(0);
  await compose.getByLabel("Cc", { exact: true }).fill("");
  await expect(text(page, /Not An Address is not an email address/)).toHaveCount(0);
});

test("forms: the project form has one action bar, list rows and keyboard saving", async ({ page }) => {
  await signIn(page, people.pm.email);
  await page.goto("/projects/new?start=scratch");
  await settled(page);
  const name = `Forms Layout ${run}`;
  const create = page.locator("form", { has: button(page, "Create Project") });
  await expect(create.getByRole("button", { name: "Cancel" })).toBeVisible();
  await expect(text(page, "Unsaved Changes")).toHaveCount(0);

  await create.getByLabel("Project Name").fill(name);
  await expect(text(page, "Unsaved Changes")).toBeVisible();
  await create.getByLabel("Client Budget (AUD)").fill("110000");
  // The summary beside the form follows what is typed. It shows on wide screens only.
  if ((page.viewportSize()?.width ?? 0) >= 1280) await expect(page.getByRole("complementary", { name: "At a Glance" }).filter(shown)).toContainText("$100,000");

  // Scope is a list of rows. Enter adds the next row.
  const scope = create.getByRole("group", { name: "Scope of Work" });
  await scope.getByRole("button", { name: "Add Item" }).click();
  await scope.getByLabel("Scope of Work, scope item 1").fill("Living room furniture");
  await scope.getByLabel("Scope of Work, scope item 1").press("Enter");
  await scope.getByLabel("Scope of Work, scope item 2").fill("Dining room lighting");
  await scope.getByRole("button", { name: "Move scope item 2 up" }).click();
  await expect(scope.getByLabel("Scope of Work, scope item 1")).toHaveValue("Dining room lighting");
  await scope.getByRole("button", { name: "Remove scope item 2" }).click();
  await expect(scope.getByLabel("Scope of Work, scope item 2")).toHaveCount(0);

  // Ctrl or Cmd with S saves from anywhere in the form.
  await create.getByLabel("Project Name").press("ControlOrMeta+s");
  await page.waitForURL(/\/projects\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { level: 1 }).filter(shown)).toHaveText(name);
});
