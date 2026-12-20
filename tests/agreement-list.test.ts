import { describe, expect, it } from "vitest";
import type { RequestFacts } from "@/lib/leads/pipeline";
import { agreementListRows, hasOpenAgreement } from "@/lib/proposals/agreement-list";

const day = 24 * 60 * 60 * 1000;
const now = new Date("2026-12-20T00:00:00Z");
const agreement = (id: string, version: number, status = "draft", more: { signedAt?: Date | null; fee?: number } = {}) => ({
  id,
  type: "full_interior_design" as const,
  version,
  status,
  signedAt: more.signedAt ?? null,
  content: { fee: { exGstCents: more.fee ?? 0 } },
});
const request = (over: Partial<RequestFacts> = {}): RequestFacts => ({
  status: "sent",
  sentAt: new Date(now.getTime() - 3 * day),
  expiresAt: new Date(now.getTime() + 10 * day),
  respondedAt: null,
  firstViewedAt: null,
  lastViewedAt: null,
  ...over,
});

describe("project agreement list", () => {
  it("lists newest version first, each opening its agreement", () => {
    const rows = agreementListRows([agreement("a1", 1, "signed"), agreement("a2", 2)], new Map(), now);
    expect(rows.map((r) => r.id)).toEqual(["a2", "a1"]);
    expect(rows[0]).toMatchObject({ title: "Full Interior Design, Version 2", href: "/proposals/a2", state: "draft", label: "Draft", sentAt: null, signedAt: null });
  });

  it("shows when it was sent and signed", () => {
    const signedOn = new Date(now.getTime() - day);
    const sent = request({ status: "signed", respondedAt: signedOn });
    const [row] = agreementListRows([agreement("a1", 1, "sent", { fee: 1_200_000 })], new Map([["a1", sent]]), now);
    expect(row).toMatchObject({ state: "signed", label: "Signed", tone: "good", sentAt: sent.sentAt, signedAt: signedOn, feeExGstCents: 1_200_000 });
  });

  it("prefers the agreement's own signed date, such as one signed on paper", () => {
    const onPaper = new Date("2026-12-01T00:00:00Z");
    const [row] = agreementListRows([agreement("a1", 1, "signed", { signedAt: onPaper })], new Map(), now);
    expect(row).toMatchObject({ state: "signed", sentAt: null, signedAt: onPaper });
  });

  it("marks a sent agreement as viewed or expired", () => {
    const viewed = agreementListRows([agreement("a1", 1, "sent")], new Map([["a1", request({ firstViewedAt: now })]]), now)[0];
    expect(viewed.state).toBe("viewed");
    const expired = agreementListRows([agreement("a1", 1, "sent")], new Map([["a1", request({ expiresAt: new Date(now.getTime() - day) })]]), now)[0];
    expect(expired.state).toBe("expired");
  });

  it("only offers a new agreement when none is still open", () => {
    expect(hasOpenAgreement(agreementListRows([agreement("a1", 1)], new Map(), now))).toBe(true);
    expect(hasOpenAgreement(agreementListRows([agreement("a1", 1, "signed")], new Map(), now))).toBe(false);
    expect(hasOpenAgreement(agreementListRows([agreement("a1", 1, "declined")], new Map(), now))).toBe(false);
    expect(hasOpenAgreement([])).toBe(false);
  });
});
