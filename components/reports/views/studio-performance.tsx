import Link from "next/link";
import { TrendChart } from "@/components/finance/trend-chart";
import { FigureGrid, FigureTile } from "@/components/reports/figure-tile";
import { ReportTableBlock, withoutComparison } from "@/components/reports/report-tables";
import { Panel } from "@/components/ui/panel";
import type { ReportViewProps } from "./types";
import { studioPerformance } from "@/lib/reports/performance";
import { periodQuery } from "@/lib/reports/periods";
import { wholeMoney } from "@/lib/reports/table";

export async function StudioPerformanceView({ params, input, compare }: ReportViewProps) {
  const report = await studioPerformance(input);
  const figures = compare ? report.figures : withoutComparison(report.figures);
  const links = { slug: "studio-performance", input, compare, sort: params.sort, dir: params.dir };
  const { invoiced, received } = report.collection;
  const share = invoiced > 0 ? Math.min(100, Math.round((received * 100) / invoiced)) : 0;

  return (
    <>
      <section aria-label="Headline figures">
        <FigureGrid className="lg:grid-cols-3">
          {figures.slice(0, 6).map((f) => (
            <FigureTile key={f.label} figure={f} />
          ))}
        </FigureGrid>
        <p className="mt-3 text-sm text-muted-foreground print:hidden">
          Revenue, profit and margin are worked out the same way as on{" "}
          <Link href={`/finance?${periodQuery(input.period)}`} className="font-medium text-foreground underline underline-offset-4">
            Finance
          </Link>
          , so the figures always match.
        </p>
      </section>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <section aria-label="Revenue and profit by month" className="rise min-w-0 break-inside-avoid-page">
          <Panel as="div" title={report.chart.whole ? "Revenue and Profit by Month" : "The Last Six Months"} description={report.gst ? "Revenue, cost of sales and gross profit each month, before GST, by invoice and bill date." : "Revenue, cost of sales and gross profit each month, by invoice and bill date."}>
            <TrendChart months={report.chart.months} />
          </Panel>
        </section>
        <section aria-label="Invoiced against received" className="rise min-w-0 break-inside-avoid-page">
          <Panel as="div" title="Invoiced Against Received" description="What was invoiced in the period, including GST, and the client payments that came in. Payments can be for earlier invoices.">
            <div role="img" aria-label={invoiced > 0 ? `Received is ${Math.round((received * 100) / invoiced)}% of invoiced` : "Nothing invoiced in this period"}>
              <div className="h-2 overflow-hidden rounded-full bg-slate/15">
                <div className="h-full rounded-full bg-slate" style={{ width: `${share}%` }} />
              </div>
              <p className="mt-2 text-sm text-muted-foreground">{invoiced > 0 ? `${wholeMoney(received)} received against ${wholeMoney(invoiced)} invoiced.` : "Nothing was invoiced in this period."}</p>
            </div>
            <FigureGrid className="mt-5 shadow-none sm:grid-cols-3 xl:grid-cols-1">
              {figures.slice(6).map((f) => (
                <FigureTile key={f.label} figure={f} />
              ))}
            </FigureGrid>
            <p className="mt-5 text-sm text-muted-foreground print:hidden">
              Who owes what, GST and payments are on the{" "}
              <Link href={`/finance?${periodQuery(input.period)}`} className="underline underline-offset-4 hover:text-foreground">
                Finance page
              </Link>
              .
            </p>
          </Panel>
        </section>
      </div>

      {report.tables.map((table) => (
        <ReportTableBlock key={table.key} table={table} links={links} />
      ))}
    </>
  );
}
