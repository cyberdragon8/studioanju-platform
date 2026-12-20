import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ageDocuments, summarisePeriod, type FinanceDoc, type MoneyMovement } from "@/lib/finance/figures";
import { studioFigures } from "@/lib/finance/studio-figures";

const doc = (id: string, issueDate: string, dueDate: string, totalCents: number, amountPaidCents = 0, status = "authorised"): FinanceDoc => ({ id, projectId: "p1", status, issueDate, dueDate, totalCents, amountPaidCents });

const data = {
  invoices: [doc("i1", "2026-12-02", "2026-12-09", 1_100_000, 500_000), doc("i2", "2026-12-15", "2027-01-05", 550_000), doc("i3", "2026-11-10", "2026-11-24", 220_000), doc("i4", "2026-12-18", "2026-12-25", 990_000, 0, "draft")],
  bills: [doc("b1", "2026-12-05", "2026-12-19", 660_000, 660_000), doc("b2", "2026-11-20", "2026-12-04", 110_000)],
  movements: [
    { id: "m1", direction: "in", date: "2026-12-10", amountCents: 500_000, method: "Xero", documentId: "i1", projectId: "p1" },
    { id: "m2", direction: "out", date: "2026-12-12", amountCents: 660_000, method: "Bank", documentId: "b1", projectId: "p1" },
  ] satisfies MoneyMovement[],
};
const december = { from: "2026-12-01", to: "2026-12-31" };
const today = "2026-12-20";

describe("studio figures parity", () => {
  it("gives the same period figures Finance has always shown", () => {
    const figures = studioFigures(data, december, today, true);
    const summary = summarisePeriod({ ...data, range: december, gstRegistered: true });
    expect(figures).toMatchObject(summary);
    expect(figures.revenue.exGst).toBe(1_500_000);
    expect(figures.costOfSales.exGst).toBe(600_000);
    expect(figures.grossProfitCents).toBe(900_000);
    expect(figures.marginBps).toBe(6000);
    expect(figures.cashReceivedCents).toBe(500_000);
  });

  it("counts what is owed and overdue the same way as the ageing on Finance", () => {
    const figures = studioFigures(data, december, today, true);
    const ageing = ageDocuments(data.invoices, today);
    expect(figures.owedToYouCents).toBe(ageing.totalCents);
    expect(figures.overdueCents).toBe(ageing.totalCents - ageing.buckets[0].totalCents);
    expect(figures.overdueCents).toBe(600_000 + 220_000);
    expect(figures.overdueInvoices).toBe(2);
  });

  it("is the one way Finance, the dashboard and Studio Performance work out studio money", () => {
    for (const path of ["app/(app)/finance/page.tsx", "lib/dashboard/insights.ts", "lib/reports/performance.ts"]) {
      const source = readFileSync(path, "utf8");
      expect(source, path).toContain("studioFigures(");
      expect(source, path).not.toContain("summarisePeriod(");
    }
  });
});
