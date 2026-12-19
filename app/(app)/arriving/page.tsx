import { PackageCheck } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { arrivalText, LineState } from "@/components/deliveries/receiving-parts";
import { PageHeader } from "@/components/shell/page-header";
import { EmptyState, Panel, PanelList, PanelRow } from "@/components/ui/panel";
import { requirePermission } from "@/lib/auth/session";
import { destinationLabel } from "@/lib/deliveries/calendar";
import { loadReceiving, type ReceivingLine } from "@/lib/deliveries/queries";
import { formatDate } from "@/lib/format";
import { installDays } from "@/lib/planning/server";
import { accentText } from "@/lib/ui/accents";
import { cn } from "@/lib/utils";
import { addDays, todayInBrisbane } from "@/lib/xero/drafts";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Arriving" };

const when = (line: ReceivingLine) => line.bookedDate ?? line.expectedDeliveryDate;

// Everything on order across the studio that has not arrived yet, soonest first. Made for the warehouse on a phone.
export default async function ArrivingPage() {
  const ctx = await requirePermission("projects.manage");
  const today = todayInBrisbane();
  const weekEnd = addDays(today, 7);
  const waiting = (await loadReceiving(ctx.studio.id, today)).filter((l) => l.progress.outstandingQty > 0 || l.progress.held).sort((a, b) => (when(a) ?? "9999").localeCompare(when(b) ?? "9999") || a.projectName.localeCompare(b.projectName));
  // Each line is checked against its project's installation day. A problem reading it never stops the page.
  const install = await installDays(ctx.studio.id, [...new Set(waiting.map((l) => l.projectId))]).catch(() => new Map<string, { date: string }>());
  const installOf = (line: ReceivingLine) => install.get(line.projectId)?.date ?? null;
  const atRisk = (line: ReceivingLine) => Boolean(when(line) && installOf(line) && when(line)! > installOf(line)!);
  const usual = (l: ReceivingLine) => !l.late && !l.progress.held && !atRisk(l);

  const groups: { title: string; description: string; lines: ReceivingLine[] }[] = [
    { title: "Running Late", description: "The supplier's date has passed.", lines: waiting.filter((l) => l.late) },
    { title: "Arrives After Installation", description: "Expected after the project's installation day. At risk.", lines: waiting.filter((l) => !l.late && atRisk(l)) },
    { title: "Held by a Claim", description: "Damaged, wrong or missing parts. Waiting on the supplier.", lines: waiting.filter((l) => l.progress.held && !l.late && !atRisk(l)) },
    { title: "Next Seven Days", description: "Booked or expected this week.", lines: waiting.filter((l) => usual(l) && when(l) != null && when(l)! <= weekEnd) },
    { title: "Later", description: "Booked or expected after this week.", lines: waiting.filter((l) => usual(l) && when(l) != null && when(l)! > weekEnd) },
    { title: "No Date Yet", description: "On order, with no date from the supplier.", lines: waiting.filter((l) => usual(l) && when(l) == null) },
  ].filter((g) => g.lines.length);

  return (
    <>
      <PageHeader title="Arriving" intro="Everything on order that has not arrived yet, across every project. Open a project to tick goods off as they come in." route="/arriving">
        <Link href="/calendar" className="inline-flex h-11 items-center rounded-md bg-foreground px-5 font-medium text-background transition-opacity hover:opacity-90 pointer-fine:h-10">
          Open the Calendar
        </Link>
      </PageHeader>

      {groups.length === 0 ? (
        <EmptyState icon={PackageCheck} title="Nothing Is on Its Way">
          Items appear here once a purchase order has been sent, and leave when they are received.
        </EmptyState>
      ) : (
        <div className="grid gap-6">
          {groups.map((group, i) => (
            <Panel key={group.title} className="rise" title={group.title} description={`${group.description} ${group.lines.length === 1 ? "1 item." : `${group.lines.length} items.`}`} flush>
              <PanelList label={group.title}>
                {group.lines.map((line) => (
                  <PanelRow key={`${i}-${line.lineId}`} className="items-start">
                    <span className="min-w-0">
                      <span className="block font-medium">{line.productName}</span>
                      <span className="block text-sm text-muted-foreground">
                        {line.projectName}, {line.supplierName}
                        {line.poNumber ? `, order ${line.poNumber}` : ""}. {line.progress.outstandingQty} of {line.quantity} to come.
                      </span>
                      <span className="block text-sm text-muted-foreground">
                        {arrivalText(line)}. Going to {destinationLabel(line.destination)}.
                      </span>
                      {installOf(line) ? (
                        <span className={cn("block text-sm", atRisk(line) ? cn("font-medium", accentText.clay) : "text-muted-foreground")}>
                          {atRisk(line) ? "At Risk: arrives after installation" : "Needed for installation"} on {formatDate(installOf(line))}.
                        </span>
                      ) : null}
                    </span>
                    <span className="flex flex-wrap items-center gap-3">
                      <LineState line={line} today={today} />
                      <Link href={`/projects/${line.projectId}/receiving`} aria-label={`Receive ${line.productName} for ${line.projectName}`} className="inline-flex h-11 items-center rounded-md px-5 text-sm font-medium ring-1 ring-inset ring-foreground/15 transition-colors hover:ring-foreground/35 pointer-fine:h-10">
                        Receive
                      </Link>
                    </span>
                  </PanelRow>
                ))}
              </PanelList>
            </Panel>
          ))}
        </div>
      )}
    </>
  );
}
