import { PackageCheck } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { LineDatesForm } from "@/components/deliveries/delivery-forms";
import { ReceiveLine, RemoveReceiptButton } from "@/components/deliveries/receiving-forms";
import { arrivalText, LineState } from "@/components/deliveries/receiving-parts";
import { SectionHeader } from "@/components/shell/page-header";
import { secondAction, textAction } from "@/components/projects/workspace/ui";
import { EmptyState, Panel, Pill, stackBody, stackCaption, stackCell, stackHead, stackRow, stackTable } from "@/components/ui/panel";
import { can } from "@/lib/auth/permissions";
import { destinationLabel, destinations, windowText, type Destination } from "@/lib/deliveries/calendar";
import { calendarData, etaHistory, listClaims, projectBalance, rollUpByOrder, rollUpLines, upcomingSiteDeliveries, type ReceivingLine } from "@/lib/deliveries/queries";
import { claimHolds, claimStatusLabel, conditionLabel, deliveryOnHold, finalInvoicePrompt, rollUpText } from "@/lib/deliveries/receiving";
import { formatDate, formatTimestamp } from "@/lib/format";
import { formatMoney } from "@/lib/pricing/money";
import { loadProject } from "@/lib/projects/load";
import { projectPrefix } from "@/lib/storage";
import { cn } from "@/lib/utils";
import { todayInBrisbane } from "@/lib/xero/drafts";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Deliveries" };

const banner = "rise mb-4 max-w-3xl rounded-xl border-l-4 bg-card px-4 py-3 text-sm shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]";

export default async function ReceivingPage({ params, searchParams }: PageProps<"/projects/[projectId]/receiving">) {
  const [{ ctx, project }, search] = await Promise.all([loadProject(params), searchParams]);
  const today = todayInBrisbane();
  const base = `/projects/${project.id}`;
  const [data, claimRows, balance] = await Promise.all([calendarData(ctx.studio.id, today, project.id), listClaims(ctx.studio.id, project.id), projectBalance(ctx.studio.id, project.id)]);
  const showCosts = can({ platformRole: ctx.user.platformRole, role: ctx.role }, "projects.view_costs");
  const history = await etaHistory(ctx.studio.id, data.lines.map((l) => l.lineId));

  // The whole project, or just the rooms chosen. The final invoice prompt follows the same choice.
  const rooms = [...new Set(data.lines.map((l) => l.roomName))].sort((a, b) => a.localeCompare(b));
  const asked = (Array.isArray(search.room) ? search.room : typeof search.room === "string" ? [search.room] : []).filter((r) => rooms.includes(r));
  const lines = asked.length ? data.lines.filter((l) => asked.includes(l.roomName)) : data.lines;
  const roll = rollUpLines(lines);
  const byOrder = rollUpByOrder(lines);
  const orders = [...new Set(lines.map((l) => l.requestId))].map((id) => ({ id, lines: lines.filter((l) => l.requestId === id) }));
  const openClaims = claimRows.filter((c) => claimHolds(c.claim.status));
  const upcoming = upcomingSiteDeliveries(data.entries, data.lines, today);
  const uploadPrefix = projectPrefix(ctx.studio.id, project.id);
  const scope = asked.length ? (asked.length === 1 ? asked[0] : `${asked.length} rooms`) : "this project";

  return (
    <>
      <SectionHeader title="Deliveries" intro="Tick goods off as they arrive. Anything damaged or wrong opens a claim with the supplier." route="/projects/[projectId]/receiving">
        <Link href={`${base}/calendar`} className={secondAction}>
          Open the Calendar
        </Link>
      </SectionHeader>

      {data.lines.length === 0 ? (
        <EmptyState icon={PackageCheck} title="Nothing Is on Order Yet" action={showCosts ? <Link href={`${base}/orders`} className="inline-flex h-11 items-center rounded-md bg-foreground px-4 text-sm font-medium text-background pointer-fine:h-9">Open Orders</Link> : undefined}>
          Once a purchase order has been sent to a supplier, its items appear here to be received.
        </EmptyState>
      ) : (
        <>
          {finalInvoicePrompt(roll, balance.hasFinalInvoice) ? (
            <p role="status" className={`${banner} border-[var(--success)]`}>
              <span className="font-semibold">Everything for {scope} has been received.</span> It is time to raise the final balance invoice, which is due before delivery and installation.{" "}
              {showCosts ? (
                <Link href={`${base}/money`} className="underline underline-offset-4">
                  Raise the Final Invoice
                </Link>
              ) : (
                "Ask someone who looks after invoices to raise it."
              )}
            </p>
          ) : null}
          {deliveryOnHold(balance.owingCents, upcoming.length) ? (
            <p role="status" className={`${banner} border-destructive`}>
              <span className="font-semibold">
                {upcoming.length === 1 ? "A delivery or install is booked" : `${upcoming.length} deliveries or installs are booked`} and the client still owes {formatMoney(balance.owingCents)}.
              </span>{" "}
              The agreement asks for the final balance before delivery and installation.
            </p>
          ) : null}

          <div className="rise mb-4 flex flex-wrap items-center justify-between gap-x-8 gap-y-3">
            <p className="flex flex-wrap items-baseline gap-x-3">
              <span className="text-base font-semibold tabular-nums">{rollUpText(roll)}</span>
              <span className="text-sm text-muted-foreground">
                {[asked.length ? `Showing ${scope}` : null, roll.held ? (roll.held === 1 ? "1 held by a claim" : `${roll.held} held by claims`) : null, lines.some((l) => l.late) ? `${lines.filter((l) => l.late).length} running late` : null].filter(Boolean).join(". ") || "Across every purchase order on this project"}
              </span>
            </p>
            {rooms.length > 1 ? (
              <form method="get" action={`${base}/receiving`} aria-label="Choose rooms" className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
                {rooms.map((room) => (
                  <label key={room} className="flex min-h-11 items-center gap-2 pointer-fine:min-h-0">
                    <input type="checkbox" name="room" value={room} defaultChecked={asked.includes(room)} className="size-4 accent-[var(--foreground)]" />
                    {room}
                  </label>
                ))}
                <button type="submit" className={secondAction}>
                  Show These Rooms
                </button>
                {asked.length ? (
                  <Link href={`${base}/receiving`} className="underline underline-offset-4">
                    Show Every Room
                  </Link>
                ) : null}
              </form>
            ) : null}
          </div>

          {claimRows.length ? (
            <Panel className="mb-4" title="Claims" description={openClaims.length ? "Open claims hold their item as not delivered until a replacement arrives or the supplier credits it." : "Every claim on this project is finished."} flush>
              <table aria-label="Claims" className={stackTable}>
                <thead className={stackHead}>
                  <tr>
                    <th scope="col">Claim</th>
                    <th scope="col">Supplier</th>
                    <th scope="col" className="text-right!">Quantity</th>
                    <th scope="col">Opened</th>
                    <th scope="col">Status</th>
                  </tr>
                </thead>
                <tbody className={stackBody}>
                  {claimRows.map(({ claim, productName, supplierName }) => (
                    <tr key={claim.id} className={cn(stackRow, "max-sm:grid-cols-2")}>
                      <td className={cn(stackCell, "max-sm:col-span-2")}>
                        <Link href={`${base}/receiving/claims/${claim.id}`} className="inline-flex min-h-11 items-center font-medium underline-offset-4 hover:underline pointer-fine:min-h-0">
                          {conditionLabel(claim.kind)}: {productName}
                        </Link>
                      </td>
                      <td data-label="Supplier" className={cn(stackCaption, "text-muted-foreground")}>
                        {supplierName}
                      </td>
                      <td data-label="Quantity" className={cn(stackCaption, "sm:text-right")}>
                        {claim.quantity}
                      </td>
                      <td data-label="Opened" className={cn(stackCaption, "whitespace-nowrap text-muted-foreground")}>
                        {formatTimestamp(claim.createdAt)}
                      </td>
                      <td data-label="Status" className={stackCaption}>
                        <Pill tone={claimHolds(claim.status) ? "warn" : "neutral"}>{claimStatusLabel(claim.status)}</Pill>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Panel>
          ) : null}

          <div className="grid gap-4" data-guide="receiving.list">
            {orders.map((order) => {
              const first = order.lines[0];
              return (
                <section key={order.id} aria-label={`Order ${first.poNumber ?? ""} from ${first.supplierName}`}>
                  <Panel
                    as="div"
                    flush
                    title={
                      <>
                        Order {first.poNumber ?? ""}, {first.supplierName}
                      </>
                    }
                    description={rollUpText(byOrder.get(order.id)!)}
                    action={
                      showCosts ? (
                        <Link href={`${base}/orders/${order.id}`} className={cn(textAction, "inline-flex min-h-11 items-center pointer-fine:min-h-0")}>
                          Open the Order
                        </Link>
                      ) : undefined
                    }
                  >
                    <ul className="divide-y divide-border/70">
                      {order.lines.map((line) => (
                        <ReceivingRow key={line.lineId} line={line} today={today} projectId={project.id} uploadPrefix={uploadPrefix} otherLines={data.lines.filter((l) => l.requestId === line.requestId).length - 1} history={history.filter((h) => h.lineId === line.lineId)} base={base} />
                      ))}
                    </ul>
                  </Panel>
                </section>
              );
            })}
          </div>
        </>
      )}
    </>
  );
}

type History = Awaited<ReturnType<typeof etaHistory>>;

function ReceivingRow({ line, today, projectId, uploadPrefix, otherLines, history, base }: { line: ReceivingLine; today: string; projectId: string; uploadPrefix: string; otherLines: number; history: History; base: string }) {
  const destination = (destinations as readonly string[]).includes(line.destination) ? (line.destination as Destination) : "site";
  const openClaim = line.claims.find((c) => claimHolds(c.status));
  return (
    <li className="grid gap-2.5 px-5 py-3.5 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-1">
        <div className="min-w-0">
          <p className="font-medium">{line.productName}</p>
          <p className="text-[13px] text-muted-foreground">
            {line.itemName} for {line.roomName}, quantity {line.quantity}
            {line.sku ? `, code ${line.sku}` : ""}
          </p>
          <p className="text-[13px] text-muted-foreground">
            {arrivalText(line)}
            {line.bookedDate ? `, ${windowText(line.bookedFrom, line.bookedTo).toLowerCase()}` : ""}. Going to {destinationLabel(line.destination)}
            {line.destinationAddress ? `, ${line.destinationAddress}` : ""}.
          </p>
        </div>
        <LineState line={line} today={today} />
      </div>

      {openClaim ? (
        <p className="text-sm">
          Held by a claim.{" "}
          <Link href={`${base}/receiving/claims/${openClaim.id}`} className="inline-flex min-h-11 items-center font-medium underline underline-offset-4 pointer-fine:min-h-0">
            Open the Claim
          </Link>
        </p>
      ) : null}

      {line.progress.state === "credited" ? null : (
        <ReceiveLine key={`${line.lineId}-${line.progress.outstandingQty}-${line.receipts.length}`} projectId={projectId} lineId={line.lineId} uploadPrefix={uploadPrefix} label={line.productName} outstanding={line.progress.outstandingQty} defaultLocation={destination} today={today} />
      )}

      {line.receipts.length ? (
        <ul aria-label={`Received so far for ${line.productName}`} className="grid gap-1.5 text-[13px]">
          {line.receipts.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg bg-background/60 px-3 py-1.5 ring-1 ring-foreground/[0.06]">
              <span className="min-w-0 flex-1">
                <span className="font-medium">
                  {r.quantity} received {formatDate(r.receivedOn)}
                </span>
                <span className="text-muted-foreground">
                  , at the {destinationLabel(r.location).toLowerCase()}
                  {r.receivedByName ? `, by ${r.receivedByName}` : ""}
                  {r.condition === "good" ? "" : `, ${conditionLabel(r.condition).toLowerCase()}`}
                  {r.notes ? `. ${r.notes}` : ""}
                </span>
              </span>
              {r.photoIds.length ? (
                <span className="flex flex-wrap gap-1.5">
                  {r.photoIds.map((id, i) => (
                    <a key={id} href={`/api/receiving/photos/${id}`} target="_blank" rel="noreferrer" className="block size-11 overflow-hidden rounded-lg ring-1 ring-foreground/10">
                      {/* eslint-disable-next-line @next/next/no-img-element -- served privately to the studio that owns it */}
                      <img src={`/api/receiving/photos/${id}`} alt={`Photo ${i + 1} of ${line.productName} as received`} loading="lazy" className="size-full object-cover" />
                    </a>
                  ))}
                </span>
              ) : null}
              {r.condition === "good" ? <RemoveReceiptButton receiptId={r.id} label={`${r.quantity} received ${formatDate(r.receivedOn)}`} /> : null}
            </li>
          ))}
        </ul>
      ) : null}

      <details className="group">
        <summary className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-[13px] text-muted-foreground marker:content-none hover:text-foreground pointer-fine:min-h-0 pointer-fine:py-0!">
          <span className="underline decoration-foreground/25 underline-offset-4">Delivery Dates for {line.productName}</span>
          <span className="group-open:hidden">Change</span>
          <span className="hidden group-open:inline">Close</span>
        </summary>
        <div className="mt-2 rounded-xl bg-background/60 p-4 ring-1 ring-foreground/[0.07]">
          <LineDatesForm
            key={`${line.lineId}-${line.expectedDeliveryDate}-${line.bookedDate}-${line.expectedShipDate}-${line.destination}`}
            lineId={line.lineId}
            label={line.productName}
            otherLines={otherLines}
            initial={{ expectedShipDate: line.expectedShipDate ?? "", expectedDeliveryDate: line.expectedDeliveryDate ?? "", etaReason: "", destination, destinationAddress: line.destinationAddress ?? "", bookedDate: line.bookedDate ?? "", bookedFrom: line.bookedFrom ?? "", bookedTo: line.bookedTo ?? "" }}
          />
          {history.length ? (
            <div className="mt-3">
              <h4 className="font-sans text-[13px] font-semibold">Expected Delivery Date History</h4>
              <ol className="mt-1 grid gap-1 text-[13px] text-muted-foreground">
                {history.map((h) => (
                  <li key={h.id}>
                    {formatTimestamp(h.changedAt)}: {h.previousDate ? `moved from ${formatDate(h.previousDate)} to ` : "set to "}
                    {h.newDate ? formatDate(h.newDate) : "no date"}
                    {h.changedByName ? ` by ${h.changedByName}` : ""}
                    {h.reason ? `. ${h.reason}` : ""}
                  </li>
                ))}
              </ol>
            </div>
          ) : null}
        </div>
      </details>
    </li>
  );
}
