import { describe, expect, it, vi } from "vitest";

// The summary when a supplier update round finishes: when a round counts as finished, who gets it, that it goes
// once, and what the email says. Everyone and every supplier here is made up.

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/email", async () => {
  const layout = await vi.importActual<typeof import("@/lib/email/layout")>("@/lib/email/layout");
  return { ...layout, appBaseUrl: () => "https://app.example.com", sendEmail: vi.fn() };
});
vi.mock("@/lib/suppliers/logo", () => ({ loadSupplierLogos: vi.fn() }));
vi.mock("workflow/api", () => ({ start: vi.fn() }));

import { getKind } from "@/lib/email/kinds";
import { sampleById } from "@/lib/email/samples";
import { supplierUpdateFinishedEmail } from "@/lib/email/templates";
import { announceFinishedRound, type AnnounceDeps } from "@/lib/scraping/round-notice-server";
import { buildNoticeSummary, changeText, isRoundFinished, noticeDetail, roundTitle, slotStillToCome, summaryRecipients, type NoticeSummary } from "@/lib/scraping/round-notice";
import { drawerRows, durationText, summariseRound, type RoundRun } from "@/lib/scraping/rounds";

const t = (iso: string) => new Date(iso);
const run = (over: Partial<RoundRun>): RoundRun => ({
  id: over.supplierId ?? "r",
  supplierId: "s1",
  supplierName: "Harbour Furniture",
  trigger: "schedule",
  status: "succeeded",
  startedAt: t("2026-12-20T12:15:00Z"),
  finishedAt: t("2026-12-20T12:40:00Z"),
  productsNew: 0,
  productsChanged: 0,
  productsUnchanged: 0,
  pricesChanged: 0,
  discontinued: 0,
  pagesFetched: 0,
  fullRefresh: false,
  error: null,
  ...over,
});

const night = "night:2026-12-20";

describe("when a round has finished", () => {
  it("waits while any supplier is running or waiting", () => {
    const going = summariseRound(night, [run({ supplierId: "s1" }), run({ supplierId: "s2", status: "running", finishedAt: null })]);
    expect(isRoundFinished(going)).toBe(false);
    const queued = summariseRound(night, [run({ supplierId: "s1" }), run({ supplierId: "s2", status: "waiting", finishedAt: null })]);
    expect(isRoundFinished(queued)).toBe(false);
  });

  it("counts done and failed suppliers alike as finished", () => {
    const round = summariseRound(night, [run({ supplierId: "s1" }), run({ supplierId: "s2", status: "failed", error: "ETIMEDOUT" })]);
    expect(isRoundFinished(round)).toBe(true);
    expect(isRoundFinished(null)).toBe(false);
  });

  it("holds a scheduled night open while a supplier's time that night is still to come", () => {
    const round = summariseRound(night, [run({ supplierId: "s1" })]);
    expect(isRoundFinished(round, 1)).toBe(false);
    expect(isRoundFinished(round, 0)).toBe(true);
    // Update All has no later times.
    expect(isRoundFinished(summariseRound("all:abc", [run({ trigger: "update_all:abc" })]), 3)).toBe(true);
  });

  it("knows which scheduled times still belong to the night", () => {
    // 2:15 am Monday Brisbane is still Sunday night. Next Sunday is not.
    expect(slotStillToCome(night, t("2026-12-20T16:15:00Z"))).toBe(true);
    expect(slotStillToCome(night, t("2026-12-27T12:00:00Z"))).toBe(false);
    expect(slotStillToCome(night, null)).toBe(false);
    expect(slotStillToCome("all:abc", t("2026-12-20T16:15:00Z"))).toBe(false);
  });

  it("names the round", () => {
    expect(roundTitle(night)).toBe("Sunday Night Update");
    expect(roundTitle("all:abc")).toBe("Update All Suppliers");
  });
});

describe("who gets the summary", () => {
  const members = [
    { userId: "admin-1", role: "studio_admin" as const },
    { userId: "admin-2", role: "studio_admin" as const },
    { userId: "designer", role: "designer" as const },
    { userId: "client", role: "client" as const },
  ];

  it("is every studio admin when nobody has chosen", () => {
    expect(summaryRecipients({ members, chosen: null, kind: "night" })).toEqual(["admin-1", "admin-2"]);
  });

  it("is the people ticked, never a client or someone who has left", () => {
    expect(summaryRecipients({ members, chosen: ["designer", "client", "gone"], kind: "night" })).toEqual(["designer"]);
  });

  it("falls back to the admins when everyone ticked has left", () => {
    expect(summaryRecipients({ members, chosen: ["gone"], kind: "night" })).toEqual(["admin-1", "admin-2"]);
  });

  it("adds whoever pressed Update All, once", () => {
    expect(summaryRecipients({ members, chosen: ["designer"], presserId: "admin-2", kind: "update_all" })).toEqual(["designer", "admin-2"]);
    expect(summaryRecipients({ members, chosen: null, presserId: "admin-1", kind: "update_all" })).toEqual(["admin-1", "admin-2"]);
    // A scheduled night has no presser.
    expect(summaryRecipients({ members, chosen: ["designer"], presserId: "admin-2", kind: "night" })).toEqual(["designer"]);
  });
});

const finishedRound = () => {
  const round = summariseRound(night, [
    run({ supplierId: "s1", supplierName: "Harbour Furniture", productsNew: 5, productsChanged: 2, pricesChanged: 1 }),
    run({ supplierId: "s2", supplierName: "Coastal Living Co", status: "failed", error: "ETIMEDOUT", finishedAt: t("2026-12-20T13:00:00Z") }),
  ]);
  if (!isRoundFinished(round)) throw new Error("expected a finished round");
  return round;
};

describe("the summary", () => {
  it("keeps the totals and puts failures first", () => {
    const s = buildNoticeSummary(finishedRound(), [{ productName: "Linen Sofa", supplierName: "Harbour Furniture", projectName: "Hartley Residence", oldCents: 100_00, newCents: 120_00 }]);
    expect(s).toMatchObject({ roundKey: night, title: "Sunday Night Update", suppliers: 2, failed: 1, priceAlertCount: 1, finishedAt: "2026-12-20T13:00:00.000Z" });
    expect(s.totals).toEqual({ productsNew: 5, productsChanged: 2, pricesChanged: 1, discontinued: 0 });
    expect(s.lines.map((l) => l.name)).toEqual(["Coastal Living Co", "Harbour Furniture"]);
    expect(s.lines[0].problem).toBe("The supplier's site took too long to answer.");
    expect(noticeDetail(s)).toBe("2 suppliers: 5 new, 2 changed, 1 price change. 1 price change on products in projects. 1 failed: Coastal Living Co.");
  });

  it("leaves out what is nothing", () => {
    expect(changeText({ productsNew: 0, productsChanged: 0, pricesChanged: 0, discontinued: 0 })).toBe("no changes");
    expect(changeText({ productsNew: 0, productsChanged: 3, pricesChanged: 0, discontinued: 2 })).toBe("3 changed, 2 possibly discontinued");
  });
});

describe("the email", () => {
  const summary: NoticeSummary = buildNoticeSummary(finishedRound(), [{ productName: "Linen Sofa", supplierName: "Harbour Furniture", projectName: "Hartley Residence", oldCents: 100_00, newCents: 120_00 }]);
  const email = supplierUpdateFinishedEmail({ name: "Dana Example", studioName: "Harbour Interiors", summary, links: { catalogue: "https://app.example.com/catalogue?updates=open", alerts: "https://app.example.com/catalogue/alerts", settings: "https://app.example.com/settings/suppliers" } });

  it("has the subject, the totals, each supplier, the price changes and the failure, each with its link", () => {
    expect(email.subject).toBe("Supplier Update Finished");
    expect(email.text).toContain("Hi Dana,");
    expect(email.text).toContain("The Sunday night update for Harbour Interiors finished on Sunday 20 December at 11:00 pm.");
    expect(email.text).toContain("New Products: 5");
    expect(email.text).toContain("Harbour Furniture: Done, 5 new, 2 changed, 1 price change");
    expect(email.text).toContain("Linen Sofa (Harbour Furniture), Hartley Residence: $100 to $120");
    expect(email.text).toContain("Review them: https://app.example.com/catalogue/alerts");
    expect(email.text).toContain("Coastal Living Co: The supplier's site took too long to answer.");
    expect(email.text).toContain("See details and retry: https://app.example.com/catalogue?updates=open");
    expect(email.html).toContain("Review Price Alerts");
    expect(email.html).toContain("Settings, Suppliers");
  });

  it("keeps the house style", () => {
    for (const body of [email.subject, email.text, email.html]) {
      expect(body).not.toMatch(/[\u2013\u2014]/);
      expect(body).not.toMatch(/\bAI\b|artificial intelligence/i);
    }
  });

  it("is a service message for the studio's team, in Preview Emails", () => {
    expect(getKind("supplier_update_summary")).toMatchObject({ class: "service", audience: ["studio_user"], sender: "platform" });
    expect(sampleById("supplier_update_summary")?.subject).toBe("Supplier Update Finished");
  });
});

describe("sending the summary once", () => {
  const fakeDeps = (over: Partial<AnnounceDeps> = {}) => {
    const notices = new Map<string, string>();
    const sent: { to: string; subject: string }[] = [];
    const deps: AnnounceDeps = {
      runs: async () => [run({ supplierId: "s1", productsNew: 2 })],
      slotsStillToCome: async () => 0,
      choice: async () => ({ chosen: null, available: true }),
      alreadySent: async (studioId, key) => notices.has(`${studioId}|${key}`),
      members: async () => [
        { userId: "admin-1", role: "studio_admin", name: "Dana Example", email: "dana@example.com" },
        { userId: "designer", role: "designer", name: "Sam Example", email: "sam@example.com" },
      ],
      presser: async () => null,
      priceAlerts: async () => [],
      studioName: async () => "Harbour Interiors",
      // Like the unique key on the round: only the first writer gets an id.
      claim: async (row) => {
        const key = `${row.studioId}|${row.roundKey}`;
        if (notices.has(key)) return null;
        notices.set(key, "notice-1");
        return "notice-1";
      },
      send: async ({ to, email }) => void sent.push({ to, subject: email.subject }),
      baseUrl: () => "https://app.example.com",
      ...over,
    };
    return { deps, sent, notices };
  };
  const now = t("2026-12-20T13:00:00Z");

  it("sends to each recipient once, however many times it is asked", async () => {
    const { deps, sent } = fakeDeps();
    expect(await announceFinishedRound("studio", now, deps)).toBe("sent");
    expect(await announceFinishedRound("studio", now, deps)).toBe("already_sent");
    expect(sent).toEqual([{ to: "dana@example.com", subject: "Supplier Update Finished" }]);
  });

  it("sends once when two callers arrive together", async () => {
    const { deps, sent } = fakeDeps({ alreadySent: async () => false });
    const results = await Promise.all([announceFinishedRound("studio", now, deps), announceFinishedRound("studio", now, deps)]);
    expect(results.sort()).toEqual(["already_sent", "sent"]);
    expect(sent).toHaveLength(1);
  });

  it("does nothing while the round is going, or long after it finished", async () => {
    const going = fakeDeps({ runs: async () => [run({ status: "running", finishedAt: null })] });
    expect(await announceFinishedRound("studio", now, going.deps)).toBe("not_finished");
    const later = fakeDeps({ slotsStillToCome: async () => 2 });
    expect(await announceFinishedRound("studio", now, later.deps)).toBe("not_finished");
    const old = fakeDeps();
    expect(await announceFinishedRound("studio", t("2026-12-22T13:00:00Z"), old.deps)).toBe("too_old");
    expect([...going.sent, ...later.sent, ...old.sent]).toEqual([]);
  });

  it("goes to the people chosen, plus whoever pressed Update All", async () => {
    const { deps, sent } = fakeDeps({ runs: async () => [run({ trigger: "update_all:abc" })], choice: async () => ({ chosen: ["designer"], available: true }), presser: async () => "admin-1" });
    expect(await announceFinishedRound("studio", now, deps)).toBe("sent");
    expect(sent.map((s) => s.to)).toEqual(["sam@example.com", "dana@example.com"]);
  });

  it("keeps the notice when an email fails, so it never sends twice", async () => {
    const { deps, notices } = fakeDeps({
      send: async () => {
        throw new Error("provider down");
      },
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await announceFinishedRound("studio", now, deps)).toBe("sent");
    expect(notices.size).toBe(1);
  });

  it("waits for the migration before sending anything", async () => {
    const { deps, sent } = fakeDeps({ choice: async () => ({ chosen: null, available: false }) });
    expect(await announceFinishedRound("studio", now, deps)).toBe("unavailable");
    expect(sent).toEqual([]);
  });
});

describe("See Details rows", () => {
  it("lists running, then failed, then waiting in queue order, then done", () => {
    const rows = summariseRound(night, [
      run({ id: "a", supplierId: "a", supplierName: "Alpha", status: "succeeded" }),
      run({ id: "b", supplierId: "b", supplierName: "Bravo", status: "waiting", finishedAt: null, startedAt: t("2026-12-20T12:20:00Z") }),
      run({ id: "c", supplierId: "c", supplierName: "Charlie", status: "waiting", finishedAt: null, startedAt: t("2026-12-20T12:10:00Z") }),
      run({ id: "d", supplierId: "d", supplierName: "Delta", status: "failed" }),
      run({ id: "e", supplierId: "e", supplierName: "Echo", status: "running", finishedAt: null }),
    ]).rows;
    const out = drawerRows(rows);
    expect(out.map((r) => r.supplierName)).toEqual(["Echo", "Delta", "Charlie", "Bravo", "Alpha"]);
    expect(out.map((r) => r.queuePosition)).toEqual([null, null, 1, 2, null]);
  });

  it("says how long a supplier took", () => {
    expect(durationText(20_000)).toBe("under a minute");
    expect(durationText(14 * 60_000)).toBe("14 min");
    expect(durationText(65 * 60_000)).toBe("1 hr 5 min");
    expect(durationText(120 * 60_000)).toBe("2 hr");
  });
});
