import { beforeEach, describe, expect, it, vi } from "vitest";
import { FOOTER_SLOT, SENDER_SLOT } from "@/lib/email/footer";
import { assetOrigin } from "@/lib/email/layout";
import { buildInvitePreview, inviteFromLine } from "@/lib/portal/invite-preview";
import { canGiveProjectAccess, canManageClientLogins, portalStatus, signInMethod, statusLine } from "@/lib/portal/status";

const mocks = vi.hoisted(() => ({
  ctx: null as null | { user: { id: string; name: string; email: string; platformRole: string | null }; studio: { id: string; name: string; slug: string }; role: "studio_admin" | "designer" | "client" },
  client: null as null | { userId: string; name: string; email: string },
  endAllSessions: vi.fn(async () => 2),
  removeAllPasskeys: vi.fn(async () => 1),
  removeStudioAccess: vi.fn(async () => [{ id: "p1", name: "Hartley Residence" }]),
  findStudioClient: vi.fn(),
  audit: vi.fn(async () => undefined),
  sendEmail: vi.fn(async () => ({ ok: true, logId: "l1", id: "m1" })),
  invitePreviewFor: vi.fn(async () => ({ from: "f", subject: "s", html: "<p>h</p>", text: "t" })),
  project: [{ id: "8a0f3c4e-2b1d-4c5e-9f6a-7b8c9d0e1f2a", name: "Hartley Residence" }] as { id: string; name: string }[],
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/session", () => ({ getContext: async () => mocks.ctx }));
vi.mock("@/lib/db/audit", () => ({ audit: mocks.audit }));
vi.mock("@/lib/email", () => ({ sendEmail: mocks.sendEmail }));
vi.mock("@/lib/presentations/notify", () => ({ appOrigin: async () => "https://app.example.com" }));
vi.mock("@/lib/portal/access", () => ({ emailPortalWelcome: vi.fn(async () => true), invitePreviewFor: mocks.invitePreviewFor }));
vi.mock("@/lib/portal/logins", () => ({
  findStudioClient: mocks.findStudioClient,
  endAllSessions: mocks.endAllSessions,
  removeAllPasskeys: mocks.removeAllPasskeys,
  removeStudioAccess: mocks.removeStudioAccess,
  projectAccessFor: vi.fn(async () => null),
}));
vi.mock("@/lib/db", () => ({
  db: { select: () => ({ from: () => ({ where: () => ({ limit: async () => mocks.project }) }) }) },
}));

const now = new Date("2026-12-20T10:00:00Z");
const daysAgo = (n: number) => new Date(now.getTime() - n * 24 * 60 * 60 * 1000);
const studio = { id: "studio-1", name: "Harbour Interiors", slug: "harbour" };
const as = (role: "studio_admin" | "designer" | "client") => ({ user: { id: "u-me", name: "Anju Patel", email: "anju@harbour.example", platformRole: null }, studio, role });

describe("portalStatus", () => {
  it("says Invited, not signed in yet, when they have never signed in", () => {
    const s = portalStatus({ lastSignIn: null, lastSeen: null }, now);
    expect(s.kind).toBe("invited");
    expect(statusLine(s)).toBe("Invited, not signed in yet");
  });

  it("says Active with when and the device they last signed in on", () => {
    const s = portalStatus({ lastSignIn: { at: daysAgo(3), os: "iOS", deviceType: "phone" }, lastSeen: daysAgo(1) }, now);
    expect(s.kind).toBe("active");
    expect(statusLine(s)).toBe("Active, last signed in 3 days ago on iPhone");
  });

  it("leaves the device out when it is not known", () => {
    expect(statusLine(portalStatus({ lastSignIn: { at: daysAgo(2), os: null, deviceType: "desktop" } }, now))).toBe("Active, last signed in 2 days ago");
  });

  it("falls back to when they were last seen when no sign in was recorded", () => {
    expect(statusLine(portalStatus({ lastSignIn: null, lastSeen: daysAgo(5) }, now))).toBe("Active, last seen 5 days ago");
  });

  it("says Removed when their access was taken away, whatever else is known", () => {
    const s = portalStatus({ removed: true, lastSignIn: { at: daysAgo(1), os: "macOS", deviceType: "desktop" } }, now);
    expect(s).toEqual({ kind: "removed", label: "Removed", detail: null });
    expect(statusLine(s)).toBe("Removed");
  });
});

describe("signInMethod", () => {
  it("is Email Code with no passkey, and names passkeys when they have some", () => {
    expect(signInMethod(0)).toEqual({ kind: "email_code", label: "Email Code" });
    expect(signInMethod(1)).toEqual({ kind: "passkey", label: "Passkey Added" });
    expect(signInMethod(3).label).toBe("3 Passkeys Added");
  });
});

describe("who may manage client sign ins", () => {
  it("lets only studio admins sign clients out, remove passkeys or remove all access", () => {
    expect(canManageClientLogins({ role: "studio_admin" })).toBe(true);
    expect(canManageClientLogins({ role: "designer" })).toBe(false);
    expect(canManageClientLogins({ role: "client" })).toBe(false);
    expect(canManageClientLogins(null)).toBe(false);
    expect(canManageClientLogins({ platformRole: "super_admin" })).toBe(true);
  });

  it("lets admins and designers give project access, never clients", () => {
    expect(canGiveProjectAccess({ role: "studio_admin" })).toBe(true);
    expect(canGiveProjectAccess({ role: "designer" })).toBe(true);
    expect(canGiveProjectAccess({ role: "client" })).toBe(false);
  });
});

describe("buildInvitePreview", () => {
  const base = { studioName: "Harbour Interiors", projectNames: ["Hartley Residence"], origin: "https://app.example.com/", identity: { name: "Harbour Interiors Pty Ltd", abn: "12345678901", email: "hello@harbour.example" }, platformFrom: "Studio Anju <no-reply@studioanju.com.au>" };

  it("greets the typed name and names the studio and the project", () => {
    const p = buildInvitePreview({ ...base, name: "  Rowan Hartley " });
    expect(p.subject).toBe("Your Client Portal Is Ready: Harbour Interiors");
    expect(p.text).toContain("Hi Rowan,");
    expect(p.html).toContain("Hi Rowan,");
    expect(p.html).toContain("Hartley Residence");
    expect(p.text).toContain("https://app.example.com/sign-in");
  });

  it("finishes the message with the studio's footer and name, as sendEmail would", () => {
    const p = buildInvitePreview({ ...base, name: "Rowan" });
    expect(p.html).not.toContain(FOOTER_SLOT);
    expect(p.html).not.toContain(SENDER_SLOT);
    expect(p.html).toContain("Harbour Interiors Pty Ltd");
    expect(p.text).toContain("Sent by Harbour Interiors Pty Ltd, ABN 12 345 678 901");
    expect(p.text).toContain("You are receiving this because Harbour Interiors gave you access to your client portal.");
    expect(p.from).toBe("Harbour Interiors <no-reply@studioanju.com.au>");
  });

  it("greets them as there when no name is typed yet", () => {
    expect(buildInvitePreview({ ...base, name: "" }).text).toContain("Hi there,");
  });

  it("escapes a typed name so it cannot change the message", () => {
    const p = buildInvitePreview({ ...base, name: "<img src=x onerror=alert(1)>" });
    expect(p.html).not.toContain("<img src=x");
    expect(p.html).toContain("&lt;img");
  });

  it("points pictures at this app only when asked", () => {
    expect(buildInvitePreview({ ...base, name: "Rowan" }).html).toContain(`${assetOrigin}/brand/`);
    const local = buildInvitePreview({ ...base, name: "Rowan", localAssets: true }).html;
    expect(local).not.toContain(`${assetOrigin}/brand/`);
    expect(local).toContain('src="/brand/');
  });

  it("never mentions how the platform works behind the scenes", () => {
    const p = buildInvitePreview({ ...base, name: "Rowan" });
    expect(`${p.subject} ${p.text}`).not.toMatch(/\bAI\b|artificial intelligence|[\u2013\u2014]/);
  });

  it("builds the from line from the platform address and the studio's name", () => {
    expect(inviteFromLine('Harbour "Best" <Interiors>', "no-reply@studioanju.com.au")).toBe("Harbour Best Interiors <no-reply@studioanju.com.au>");
    expect(inviteFromLine("", "Studio Anju <no-reply@studioanju.com.au>")).toBe("Studio Anju <no-reply@studioanju.com.au>");
  });
});

describe("client sign in actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.findStudioClient.mockImplementation(async () => mocks.client);
    mocks.client = { userId: "u-client", name: "Rowan Hartley", email: "rowan@example.com" };
  });

  it("refuse anyone who is not a studio admin, before touching anything", async () => {
    const { signOutClientEverywhere, removeClientPasskeys, removeAllClientAccess } = await import("@/app/(app)/settings/team/client-actions");
    for (const role of ["designer", "client"] as const) {
      mocks.ctx = as(role);
      for (const action of [signOutClientEverywhere, removeClientPasskeys, removeAllClientAccess]) {
        const result = await action("u-client");
        expect(result.ok).toBe(false);
      }
    }
    mocks.ctx = null;
    expect((await signOutClientEverywhere("u-client")).ok).toBe(false);
    expect(mocks.findStudioClient).not.toHaveBeenCalled();
    expect(mocks.endAllSessions).not.toHaveBeenCalled();
    expect(mocks.removeAllPasskeys).not.toHaveBeenCalled();
    expect(mocks.removeStudioAccess).not.toHaveBeenCalled();
    expect(mocks.audit).not.toHaveBeenCalled();
  });

  it("refuse a person who is not a client of the admin's own studio", async () => {
    const { signOutClientEverywhere } = await import("@/app/(app)/settings/team/client-actions");
    mocks.ctx = as("studio_admin");
    mocks.client = null;
    const result = await signOutClientEverywhere("u-designer");
    expect(result.ok).toBe(false);
    expect(mocks.findStudioClient).toHaveBeenCalledWith("studio-1", "u-designer");
    expect(mocks.endAllSessions).not.toHaveBeenCalled();
  });

  it("sign a client out everywhere and record it", async () => {
    const { signOutClientEverywhere } = await import("@/app/(app)/settings/team/client-actions");
    mocks.ctx = as("studio_admin");
    expect(await signOutClientEverywhere("u-client")).toEqual({ ok: true, count: 2 });
    expect(mocks.endAllSessions).toHaveBeenCalledWith("u-client");
    expect(mocks.audit).toHaveBeenCalledWith(expect.objectContaining({ studioId: "studio-1", userId: "u-me", action: "security.sessions_revoked", targetId: "u-client" }));
  });

  it("remove every passkey and record it", async () => {
    const { removeClientPasskeys } = await import("@/app/(app)/settings/team/client-actions");
    mocks.ctx = as("studio_admin");
    expect(await removeClientPasskeys("u-client")).toEqual({ ok: true, count: 1 });
    expect(mocks.audit).toHaveBeenCalledWith(expect.objectContaining({ action: "security.passkeys_removed", targetId: "u-client" }));
  });

  it("remove all access, sign them out and record each project", async () => {
    const { removeAllClientAccess } = await import("@/app/(app)/settings/team/client-actions");
    mocks.ctx = as("studio_admin");
    expect(await removeAllClientAccess("u-client")).toEqual({ ok: true, projects: 1 });
    expect(mocks.removeStudioAccess).toHaveBeenCalledWith("studio-1", "u-client");
    expect(mocks.endAllSessions).toHaveBeenCalledWith("u-client");
    const actions = mocks.audit.mock.calls.map((c) => (c as unknown as [{ action: string }])[0].action);
    expect(actions).toEqual(["team.client_access_removed", "project.client_removed"]);
  });
});

describe("portal email actions", () => {
  beforeEach(() => vi.clearAllMocks());
  const projectId = "8a0f3c4e-2b1d-4c5e-9f6a-7b8c9d0e1f2a";

  it("refuse clients, and never preview or send for them", async () => {
    const { previewPortalInvite, sendPortalInviteTest } = await import("@/app/(app)/projects/[projectId]/portal/actions");
    mocks.ctx = as("client");
    expect((await previewPortalInvite(projectId, "Rowan")).ok).toBe(false);
    expect((await sendPortalInviteTest(projectId, "Rowan")).ok).toBe(false);
    expect(mocks.invitePreviewFor).not.toHaveBeenCalled();
    expect(mocks.sendEmail).not.toHaveBeenCalled();
  });

  it("preview for a designer with the typed name, tidied", async () => {
    const { previewPortalInvite } = await import("@/app/(app)/projects/[projectId]/portal/actions");
    mocks.ctx = as("designer");
    expect((await previewPortalInvite(projectId, "  Rowan   Hartley ")).ok).toBe(true);
    expect(mocks.invitePreviewFor).toHaveBeenCalledWith(studio, ["Hartley Residence"], "Rowan Hartley");
  });

  it("send the test to the person signed in, never anyone else", async () => {
    const { sendPortalInviteTest } = await import("@/app/(app)/projects/[projectId]/portal/actions");
    mocks.ctx = as("studio_admin");
    expect(await sendPortalInviteTest(projectId, "Rowan")).toEqual({ ok: true, to: "anju@harbour.example" });
    expect(mocks.sendEmail).toHaveBeenCalledTimes(1);
    const sent = (mocks.sendEmail.mock.calls[0] as unknown as [{ to: string; kind: string; text: string }])[0];
    expect(sent.to).toBe("anju@harbour.example");
    expect(sent.kind).toBe("portal_invite");
    expect(sent.text).toContain("Hi Rowan,");
    expect(mocks.audit).toHaveBeenCalledWith(expect.objectContaining({ action: "portal.invite_test_sent", targetId: projectId }));
  });

  it("refuse a project outside the studio", async () => {
    const { sendPortalInviteTest } = await import("@/app/(app)/projects/[projectId]/portal/actions");
    mocks.ctx = as("studio_admin");
    mocks.project = [];
    expect((await sendPortalInviteTest(projectId, "Rowan")).ok).toBe(false);
    expect((await sendPortalInviteTest("not-a-uuid", "Rowan")).ok).toBe(false);
    expect(mocks.sendEmail).not.toHaveBeenCalled();
    mocks.project = [{ id: projectId, name: "Hartley Residence" }];
  });
});
