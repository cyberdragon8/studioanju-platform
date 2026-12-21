import { existsSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

// The footer's links, the trading name, every template classed in the kinds registry, and sendEmail holding back
// an optional email from someone who opted out while a service email still goes. Everyone here is made up.

const mocks = vi.hoisted(() => ({
  state: { choice: null as boolean | null, all: null as boolean | null },
  startLog: vi.fn(async () => "log-1"),
  finishLog: vi.fn(async () => {}),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/email/identity", () => ({
  identityFor: async () => ({ identity: { name: "Harbour Interiors Pty Ltd", abn: "12345678901", email: "hello@harbour.example" }, studioName: "Harbour Interiors" }),
  platformIdentity: () => ({ name: "Example Platform Pty Ltd" }),
}));
vi.mock("@/lib/email/log", () => ({ startLog: mocks.startLog, finishLog: mocks.finishLog }));
vi.mock("@/lib/email/preferences", async () => {
  const { decide, noState } = await import("@/lib/email/rules");
  return {
    canSend: vi.fn(),
    decideFor: async (_studioId: string | null, _channel: string, _address: string, kind: import("@/lib/email/kinds").MessageKind) => decide(kind, { ...noState, choice: mocks.state.choice, all: mocks.state.all }),
  };
});

import { applyFooter, footerFor, footerHtml, footerText, identityLines, standardLinks } from "@/lib/email/footer";
import { sendEmail } from "@/lib/email/index";
import { allKinds, requireKind } from "@/lib/email/kinds";
import { layout } from "@/lib/email/layout";
import { readUnsubscribeToken, unsubscribeToken } from "@/lib/email/unsubscribe-token";

const origin = "https://app.example.test";
const full = { name: "Harbour Interiors Pty Ltd", tradingName: "Coastline Rooms", abn: "12345678901", address: "Level 1, 10 Example Street, Brisbane QLD 4000", email: "hello@harbour.example", phone: "07 5550 0100" };
const bare = { name: "Harbour Interiors" };

describe("the footer's links", () => {
  it("shows every detail and link when they are set", () => {
    const footer = footerFor({ kind: requireKind("presentation_ready"), identity: full, studioName: "Harbour Interiors", origin: `${origin}/` });
    const html = footerHtml(footer);
    expect(identityLines(full)[0]).toBe("Harbour Interiors Pty Ltd trading as Coastline Rooms, ABN 12 345 678 901");
    expect(html).toContain("Level 1, 10 Example Street, Brisbane QLD 4000");
    expect(html).toContain("hello@harbour.example or 07 5550 0100");
    expect(html).toContain(`href="${origin}/privacy"`);
    expect(html).toContain(`href="${origin}/terms"`);
    expect(html).toContain('href="mailto:hello@harbour.example"');
    for (const label of ["Privacy Policy", "Terms of Use", "Contact Us"]) expect(html).toContain(label);
    expect(html.toLowerCase()).not.toContain("unsubscribe");
    expect(html).not.toContain("Manage Email Preferences");
  });

  it("leaves out what is missing without leaving gaps", () => {
    const footer = footerFor({ kind: requireKind("presentation_ready"), identity: bare, studioName: "Harbour Interiors", origin });
    expect(identityLines(bare)).toEqual(["Harbour Interiors"]);
    const html = footerHtml(footer);
    expect(html).not.toContain("Contact Us");
    expect(html).not.toContain("ABN");
    expect(html).toContain("Privacy Policy");
    // No links at all: no empty row.
    const plain = footerHtml({ identity: bare, reason: "Because." });
    expect(plain).not.toContain("Privacy Policy");
    expect(plain.match(/<p /g)).toHaveLength(2);
  });

  it("does not repeat a trading name that is already in the legal name", () => {
    expect(identityLines({ name: "Harbour Interiors Pty Ltd", tradingName: "Harbour Interiors" })[0]).toBe("Harbour Interiors Pty Ltd");
    expect(identityLines({ name: "", tradingName: "Harbour Interiors" })[0]).toBe("Harbour Interiors");
  });

  it("puts the same footer, links included, in the plain text version", () => {
    const footer = footerFor({ kind: requireKind("weekly_summary"), identity: full, studioName: "Harbour Interiors", origin, unsubscribeUrl: `${origin}/unsubscribe/abc` });
    const message = applyFooter({ html: layout("Hi", "<p>Hello</p>", { preheader: "Hello there" }), text: "Hello" }, footer);
    expect(message.text).toBe(`Hello\n\n${footerText(footer)}`);
    expect(message.text).toContain(`Unsubscribe from these emails: ${origin}/unsubscribe/abc`);
    expect(message.text).toContain(`Manage Email Preferences: ${origin}/settings/notifications`);
    expect(message.text).toContain(`Privacy Policy: ${origin}/privacy`);
    expect(message.text).toContain(`Terms of Use: ${origin}/terms`);
    expect(message.text).not.toContain("mailto:");
    expect(message.html).toContain("Manage Email Preferences");
  });

  it("gives a service email no unsubscribe or preferences link, even if one is passed", () => {
    const footer = footerFor({ kind: requireKind("sign_in_code"), identity: full, studioName: "Harbour Interiors", origin, unsubscribeUrl: `${origin}/unsubscribe/abc` });
    expect(footer.unsubscribeUrl).toBeNull();
    expect(footer.links?.preferences).toBeNull();
  });

  it("links to Notifications only for people who can sign in", () => {
    expect(standardLinks(requireKind("monthly_summary"), full, origin).preferences).toBe(`${origin}/settings/notifications`);
    expect(standardLinks(requireKind("payment_reminder"), full, origin).preferences).toBe(`${origin}/settings/notifications`);
    // An enquirer has no account, so the unsubscribe page is their way to choose.
    expect(standardLinks(requireKind("signing_reminder"), full, origin).preferences).toBeNull();
    expect(standardLinks(requireKind("marketing"), full, origin).preferences).toBeNull();
  });

  it("only makes a contact link from a real email address", () => {
    expect(standardLinks(requireKind("invoice"), { name: "X", email: "not an email" }, origin).contact).toBeNull();
  });

  it("keeps the footer wording free of dashes, emoji and AI", () => {
    for (const kind of allKinds) {
      const footer = footerFor({ kind, identity: full, studioName: "Harbour Interiors", origin, unsubscribeUrl: `${origin}/unsubscribe/abc` });
      const text = `${footerText(footer)}\n${footerHtml(footer)}`;
      expect(/[–—]/.test(text), kind.id).toBe(false);
      expect(/\p{Extended_Pictographic}/u.test(text), kind.id).toBe(false);
      expect(/(?<![\w-])AI(?![\w-])/.test(text.replace(/<[^>]+>/g, " ")), kind.id).toBe(false);
    }
  });
});

describe("every template is classed", () => {
  it("uses every email template in a sample, and every sample names a kind in the registry", () => {
    const templates = readFileSync("lib/email/templates.ts", "utf8");
    const samples = readFileSync("lib/email/samples.ts", "utf8");
    const builders = [...templates.matchAll(/^export function (\w+Email|paymentReminderHtml)\(/gm)].map((m) => m[1]);
    expect(builders.length).toBeGreaterThan(20);
    for (const name of builders) expect(samples.includes(`${name}(`), `${name} has no sample, so it has no kind`).toBe(true);
    for (const kind of allKinds) expect(["service", "optional"]).toContain(kind.class);
  });
});

describe("unsubscribe links", () => {
  it("signs one person's choice for one kind and reads it back", () => {
    const target = { studioId: "11111111-1111-4111-8111-111111111111", channel: "email" as const, address: "sam@client.example", kind: "weekly_summary" };
    const token = unsubscribeToken(target, { secret: "footer-test-secret" });
    expect(readUnsubscribeToken(token, { secret: "footer-test-secret" })).toMatchObject({ ok: true, target });
    expect(readUnsubscribeToken(token, { secret: "another" })).toEqual({ ok: false, reason: "invalid" });
  });
});

describe("sendEmail and opt outs", () => {
  const capture = join(tmpdir(), `email-footer-${process.pid}.jsonl`);
  const captured = () => (existsSync(capture) ? readFileSync(capture, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
  const studioId = "11111111-1111-4111-8111-111111111111";
  const base = { studioId, to: "sam@client.example", subject: "Hello There", html: layout("Hello", "<p>Hi</p>", { preheader: "Hello there" }), text: "Hi" };

  beforeEach(() => {
    rmSync(capture, { force: true });
    vi.stubEnv("EMAIL_CAPTURE_FILE", capture);
    vi.stubEnv("BETTER_AUTH_SECRET", "footer-test-secret");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", origin);
    mocks.state.choice = null;
    mocks.state.all = null;
  });
  afterAll(() => {
    rmSync(capture, { force: true });
    vi.unstubAllEnvs();
  });

  it("sends an optional email with the footer, the unsubscribe link and the one click headers", async () => {
    const result = await sendEmail({ ...base, kind: "presentation_reminder" });
    expect(result.ok).toBe(true);
    const [sent] = captured();
    expect(sent.headers["List-Unsubscribe"]).toMatch(new RegExp(`^<${origin}/api/unsubscribe\\?token=\\S+>$`));
    expect(sent.headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
    expect(sent.text).toContain(`Unsubscribe from these emails: ${origin}/unsubscribe/`);
    expect(sent.text).toContain(`Privacy Policy: ${origin}/privacy`);
  });

  it("holds back an optional email from someone who unsubscribed", async () => {
    mocks.state.choice = false;
    const result = await sendEmail({ ...base, kind: "presentation_reminder" });
    expect(result).toMatchObject({ ok: false, skipped: "unsubscribed" });
    expect(captured()).toHaveLength(0);
    mocks.state.choice = null;
    mocks.state.all = false;
    expect(await sendEmail({ ...base, kind: "payment_reminder" })).toMatchObject({ ok: false, skipped: "unsubscribed" });
    expect(captured()).toHaveLength(0);
  });

  it("still sends a service email to the same person, with no unsubscribe", async () => {
    mocks.state.choice = false;
    mocks.state.all = false;
    const result = await sendEmail({ ...base, kind: "presentation_ready" });
    expect(result.ok).toBe(true);
    const [sent] = captured();
    expect(sent.headers["List-Unsubscribe"]).toBeUndefined();
    expect(sent.text.toLowerCase()).not.toContain("unsubscribe");
    expect(sent.text).toContain("Sent by Harbour Interiors Pty Ltd, ABN 12 345 678 901");
    expect(sent.text).toContain(`Terms of Use: ${origin}/terms`);
  });
});
