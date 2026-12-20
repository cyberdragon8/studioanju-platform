import type { Metadata } from "next";
import Link from "next/link";
import { StartRequest } from "@/components/orders/order-forms";
import { OrderByPanel } from "@/components/planning/order-by-panel";
import { depositTone } from "@/components/deliveries/order-panels";
import { SectionHeader } from "@/components/shell/page-header";
import { secondAction } from "@/components/projects/workspace/ui";
import { Panel, Pill, stackBody, stackCaption, stackCell, stackHead, stackRow, stackTable } from "@/components/ui/panel";
import { loadReceiving, rollUpByOrder, rollUpLines } from "@/lib/deliveries/queries";
import { rollUpText } from "@/lib/deliveries/receiving";
import { depositPosition, depositStateLabels } from "@/lib/orders/deposits";
import { loadOrdersForPayments } from "@/lib/orders/supplier-payments";
import { todayInBrisbane } from "@/lib/xero/drafts";
import { formatTimestamp } from "@/lib/format";
import { lineStatusLabels, orderTotal, requestStatusLabels } from "@/lib/orders/compose";
import { loadProjectForOrders } from "@/lib/orders/load";
import { listRequestLines, listRequests, listSuppliersById, selectedBySupplier } from "@/lib/orders/queries";
import { formatMoney } from "@/lib/pricing/money";
import { cn } from "@/lib/utils";
import { poaNote, POA_LABEL } from "@/lib/pricing/poa";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Orders" };

export default async function OrdersPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { ctx, project } = await loadProjectForOrders(params);
  const [groups, requests] = await Promise.all([selectedBySupplier(ctx.studio.id, project.id), listRequests(ctx.studio.id, project.id)]);
  // What has arrived, and where each order stands with its supplier's deposit.
  const today = todayInBrisbane();
  const [receiving, payments] = await Promise.all([loadReceiving(ctx.studio.id, today, project.id), loadOrdersForPayments(ctx.studio.id, { projectId: project.id })]);
  const received = rollUpLines(receiving);
  const receivedByOrder = rollUpByOrder(receiving);
  const [linesByRequest, suppliers] = await Promise.all([
    listRequestLines(ctx.studio.id, requests.map((r) => r.request.id)),
    listSuppliersById(ctx.studio.id, groups.map((g) => g.supplierId)),
  ]);

  return (
    <>
      <SectionHeader title="Orders" intro="Check stock with each supplier, then send purchase orders and track them through to delivery." route="/projects/[projectId]/orders">
        {received.total ? (
          <Link href={`/projects/${project.id}/receiving`} className={secondAction}>
            Receive Goods
          </Link>
        ) : null}
      </SectionHeader>

      {requests.length ? (
        <Panel className="rise mb-6" data-guide="orders.list" title="Requests and Orders" description={received.total ? `${rollUpText(received)}.` : undefined} flush>
          <table className={stackTable}>
            <thead className={stackHead}>
              <tr>
                <th scope="col">Request</th>
                <th scope="col">Status</th>
                <th scope="col">Received</th>
                <th scope="col">Supplier Payment</th>
                <th scope="col" className="text-right!">Items and Total</th>
              </tr>
            </thead>
            <tbody className={stackBody}>
              {requests.map(({ request, supplierName }) => {
                const lines = linesByRequest.get(request.id) ?? [];
                const counts = new Map<string, number>();
                for (const l of lines) counts.set(l.status, (counts.get(l.status) ?? 0) + 1);
                const arrived = receivedByOrder.get(request.id);
                const paying = payments.find((p) => p.requestId === request.id);
                const position = paying ? depositPosition({ totalCents: paying.totalCents, terms: paying.terms, billPaidCents: paying.billPaidCents, balanceDue: paying.balanceDue, today }) : null;
                return (
                  <tr key={request.id} className={cn(stackRow, "max-sm:grid-cols-2")}>
                    <td className={cn(stackCell, "max-sm:col-span-2")}>
                      <Link href={`/projects/${project.id}/orders/${request.id}`} className="inline-flex min-h-11 items-center font-medium underline-offset-4 hover:underline pointer-fine:min-h-0">
                        {request.kind === "order" ? `Order ${request.poNumber ?? ""}` : "Stock Check"}, {supplierName}
                      </Link>
                    </td>
                    <td data-label="Status" className={cn(stackCaption, "text-muted-foreground")}>
                      {requestStatusLabels[request.status]}
                      {request.sentAt ? `, sent ${formatTimestamp(request.sentAt)}` : ""}
                    </td>
                    <td data-label="Received" className={cn(stackCaption, "text-muted-foreground")}>
                      {arrived?.total ? rollUpText(arrived) : ""}
                    </td>
                    <td data-label="Supplier Payment" className={stackCaption}>
                      {position ? <Pill tone={depositTone[position.state]}>{depositStateLabels[position.state]}</Pill> : null}
                    </td>
                    <td data-label="Items and Total" className={cn(stackCaption, "sm:text-right")}>
                      {[...counts.entries()].map(([status, n]) => `${n} ${lineStatusLabels[status as keyof typeof lineStatusLabels].toLowerCase()}`).join(", ")}
                      {request.kind === "order" ? `, ${formatMoney(orderTotal(lines))}` : ""}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Panel>
      ) : null}

      <section className="rise" data-guide="orders.new" style={{ animationDelay: "60ms" }}>
        <h2 className="mb-3 text-xl">Selected Items by Supplier</h2>
        {groups.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Nothing is selected yet.{" "}
            <Link href={`/projects/${project.id}/schedule`} className="text-foreground underline underline-offset-4">
              Choose products on the Selections page
            </Link>{" "}
            first.
          </p>
        ) : (
          <div className="grid gap-4">
            {groups.map((group) => (
              <section key={group.supplierId} id={`supplier-${group.supplierId}`} aria-label={group.supplierName} className="min-w-0 scroll-mt-24">
                <Panel as="div" flush bodyClassName="border-t-0">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 px-5 pb-3 pt-4">
                    <div className="min-w-0 max-w-2xl">
                      <h3 className="font-sans text-base font-semibold tracking-normal">{group.supplierName}</h3>
                      {suppliers.get(group.supplierId)?.orderEmail ? null : (
                        <p className="mt-0.5 text-[13px] text-muted-foreground">
                          No order email is saved for this supplier.{" "}
                          <Link href={`/suppliers/${group.supplierId}`} className="text-foreground underline underline-offset-4">
                            Add one
                          </Link>
                          , or enter it when you write the email.
                        </p>
                      )}
                    </div>
                    <p className="text-sm text-muted-foreground">
                      {group.lines.length === 1 ? "1 item" : `${group.lines.length} items`}, about {formatMoney(orderTotal(group.lines))} at trade
                      {group.lines.some((l) => l.unitCostCents == null) ? `. ${poaNote(group.lines.filter((l) => l.unitCostCents == null).length)}. Ask the supplier with a stock check below.` : ""}
                    </p>
                  </div>
                  <div className="overflow-x-auto border-t border-border/70 [&_th]:static!">
                    <table className="min-w-[36rem]">
                      <thead>
                        <tr>
                          <th scope="col">Product</th>
                          <th scope="col">For</th>
                          <th scope="col">Code</th>
                          <th scope="col" className="text-right!">Quantity</th>
                          <th scope="col" className="text-right!">Trade Each</th>
                          <th scope="col" className="text-right!">Total</th>
                        </tr>
                      </thead>
                      <tbody>
                        {group.lines.map((line) => (
                          <tr key={line.slotId}>
                            <td className="font-medium">{line.productName}</td>
                            <td className="text-muted-foreground">
                              {line.itemName} for {line.roomName}
                              {line.locked ? ", locked" : ""}
                            </td>
                            <td className="text-muted-foreground">{line.sku ?? ""}</td>
                            <td className="text-right">{line.quantity}</td>
                            <td className="text-right">{line.unitCostCents == null ? POA_LABEL : formatMoney(line.unitCostCents)}</td>
                            <td className="text-right">{line.unitCostCents == null ? "" : formatMoney(line.unitCostCents * line.quantity)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="rounded-b-xl border-t border-border/70 bg-background/40 px-5 py-4">
                    <StartRequest projectId={project.id} supplierId={group.supplierId} supplierName={group.supplierName} hasLocked={group.lines.some((l) => l.locked)} />
                  </div>
                </Panel>
              </section>
            ))}
          </div>
        )}
      </section>

      <OrderByPanel studioId={ctx.studio.id} projectId={project.id} today={today} className="rise mt-8" />
    </>
  );
}
