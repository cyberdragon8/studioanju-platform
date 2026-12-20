import { ageDocuments, summarisePeriod, type FinanceDoc, type MoneyMovement, type PeriodSummary } from "./figures";
import type { DateRange } from "./periods";

// The studio's money figures for a period, worked out one way only. Finance owns them; the dashboard's Money tab and
// the Studio Performance report read the same data (loadStudioFinance) through this, so the numbers always match.

export type StudioFinanceData = { invoices: FinanceDoc[]; bills: FinanceDoc[]; movements: MoneyMovement[] };

export type StudioFigures = PeriodSummary & {
  /** Owed by clients on invoices already past their due date, as of today. */
  overdueCents: number;
  /** How many client invoices are past their due date, as of today. */
  overdueInvoices: number;
};

export function studioFigures(data: StudioFinanceData, range: DateRange, today: string, gstRegistered: boolean): StudioFigures {
  const summary = summarisePeriod({ invoices: data.invoices, bills: data.bills, movements: data.movements, range, gstRegistered });
  const ageing = ageDocuments(data.invoices, today);
  const late = ageing.buckets.slice(1);
  return {
    ...summary,
    overdueCents: late.reduce((sum, b) => sum + b.totalCents, 0),
    overdueInvoices: late.reduce((n, b) => n + b.docs.length, 0),
  };
}
