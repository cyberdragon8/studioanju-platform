import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { OrderPanels } from "@/components/deliveries/order-panels";
import { LineStatusSelect, RequestActions, RequestEmailForm } from "@/components/orders/order-forms";
import { ReplyDate } from "@/components/orders/reply-date";
import { SectionHeader } from "@/components/shell/page-header";
import { Panel, PanelList, PanelRow } from "@/components/ui/panel";
import { formatTimestamp } from "@/lib/format";
import { lineStatusLabels, orderTotal, requestStatusLabels, type LineStatus } from "@/lib/orders/compose";
import { loadProjectForOrders } from "@/lib/orders/load";
import { getRequest } from "@/lib/orders/queries";
import { deliveryUpdateFrom } from "@/lib/planning/rules";
import { expectedDates } from "@/lib/planning/server";
import { formatMoney } from "@/lib/pricing/money";
import { brisbaneDate } from "@/lib/weekly/week";
import { POA_LABEL } from "@/lib/pricing/poa";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Supplier Request" };

const stamp = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Australia/Brisbane" });

export default async function RequestPage({ params }: { params: Promise<{ projectId: string; requestId: string }> }) {
  const { ctx, project } = await loadProjectForOrders(params);
  const { requestId } = await params;
  const found = z.uuid().safeParse(requestId).success ? await getRequest(ctx.studio.id, requestId) : null;
  if (!found || found.request.projectId !== project.id) notFound();
  const { request, supplier, lines, messages } = found;
  const isOrder = request.kind === "order";
  const draft = request.status === "draft";
  // A reply on an order that still has goods to come can set their expected delivery.
  const toCome = lines.filter((l) => l.status === "ordered" || l.status === "backordered");
  const canDate = isOrder && !draft && request.status !== "closed" && toCome.length > 0;
  // Only the newest reply asks, and only while its date is not already the one on the order.
  const dates = canDate ? await expectedDates(ctx.studio.id, toCome.map((l) => l.id)) : new Map<string, string>();
  const latestReply = [...messages].reverse().find((m) => m.direction === "in")?.id ?? null;
  const statuses: LineStatus[] = isOrder ? ["ordered", "backordered", "unavailable", "delivered"] : ["requested", "available", "backordered", "unavailable"];

  return (
    <>
      <SectionHeader back={{ href: `/projects/${project.id}/orders`, label: "Back to Orders" }} title={isOrder ? `Order ${request.poNumber ?? ""}` : "Stock Check"} intro={`${supplier.name}. ${requestStatusLabels[request.status]}${request.sentAt ? `, ${formatTimestamp(request.sentAt)}` : ""}.`} route="/projects/[projectId]/orders/[requestId]">
        {isOrder ? (
          <a href={`/api/orders/${request.id}/pdf`} className="inline-flex h-9 items-center rounded-md bg-foreground px-4 font-medium text-background transition-opacity hover:opacity-90 pointer-coarse:h-11">
            Download Purchase Order
          </a>
        ) : null}
      </SectionHeader>

      {draft ? (
        <>
          <p className="rise mb-4 rounded-xl border-l-4 border-brand bg-card px-4 py-3 text-sm shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
            <span className="font-semibold">Nothing has been sent yet.</span> Read the email, change anything you like, then send it. {isOrder ? "Sending places the order with the supplier." : ""}
          </p>
          <Panel as="div" className="rise">
            <RequestEmailForm requestId={request.id} projectId={project.id} isOrder={isOrder} initial={{ toEmail: request.toEmail ?? "", subject: request.subject, body: request.body }} />
          </Panel>
        </>
      ) : null}

      <Panel className={draft ? "mt-4" : "rise"} title="Items" flush>
        <PanelList>
          {lines.map((line) => (
            <PanelRow key={line.id} className="grid justify-stretch gap-x-6 gap-y-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:items-center">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
                <p className="min-w-0">
                  <span className="font-medium">{line.productName}</span>
                  <span className="block text-[13px] text-muted-foreground">
                    {line.itemName} for {line.roomName}
                    {line.sku ? `, code ${line.sku}` : ""}
                  </span>
                </p>
                <p className="whitespace-nowrap tabular-nums">
                  {line.quantity} × {line.unitCostCents == null ? POA_LABEL : formatMoney(line.unitCostCents)}
                </p>
              </div>
              {draft ? null : request.status === "closed" ? (
                <p className="text-sm">
                  <span className="font-semibold">{lineStatusLabels[line.status]}</span>
                  {line.note ? `. ${line.note}` : ""}
                </p>
              ) : (
                <LineStatusSelect key={`${line.id}-${line.status}-${line.note ?? ""}`} requestId={request.id} lineId={line.id} label={line.productName} status={line.status} note={line.note ?? ""} statuses={statuses} />
              )}
            </PanelRow>
          ))}
        </PanelList>
        <p className="rounded-b-xl border-t border-border/70 bg-background/40 px-5 py-3 text-sm text-muted-foreground">
          About {formatMoney(orderTotal(lines))} at trade, including GST. {isOrder ? "" : "The stock check email does not show your prices."}
        </p>
      </Panel>

      {isOrder && !draft ? (
        <p className="mt-3 text-sm text-muted-foreground">
          Tick items off as they arrive, set delivery dates and raise claims on the{" "}
          <Link href={`/projects/${project.id}/receiving`} className="text-foreground underline underline-offset-4">
            Deliveries page
          </Link>
          .
        </p>
      ) : null}

      <OrderPanels studioId={ctx.studio.id} request={request} lines={lines} supplierId={supplier.id} />

      {draft ? null : (
        <>
          <Panel className="mt-4" title="Messages">
            <ol aria-label="Messages with the supplier" className="grid max-w-3xl gap-3">
              {messages.map((m) => (
                <li key={m.id} className={`rounded-lg border-l-4 px-4 py-3 ${m.direction === "in" ? "border-brand bg-brand/[0.04]" : "border-foreground/15 bg-background/60"}`}>
                  <p className="text-[13px]">
                    <span className="font-semibold">{m.direction === "in" ? `From ${m.fromAddress}` : `You, to ${m.toAddress}`}</span>
                    <span className="text-muted-foreground">, {stamp.format(m.createdAt)}</span>
                  </p>
                  <p className="text-[13px] text-muted-foreground">{m.subject}</p>
                  <p className="mt-1 whitespace-pre-line">{m.bodyText}</p>
                  {canDate && m.direction === "in" ? <ReplyForDate requestId={request.id} message={m} ask={m.id === latestReply} current={toCome.map((l) => dates.get(l.id) ?? null)} /> : null}
                </li>
              ))}
            </ol>
          </Panel>
          <Panel className="mt-4">
            <RequestActions requestId={request.id} projectId={project.id} closed={request.status === "closed"} canOrder={!isOrder && request.status !== "closed" && lines.some((l) => l.status === "available")} />
          </Panel>
        </>
      )}
    </>
  );
}

// Reads a new date or lead time from the supplier's reply, the same way the mail suggestions do.
function ReplyForDate({ requestId, message, ask, current }: { requestId: string; message: { id: string; bodyText: string; createdAt: Date }; ask: boolean; current: (string | null)[] }) {
  const update = deliveryUpdateFrom(message.bodyText, brisbaneDate(message.createdAt));
  const applied = update ? current.every((d) => d === update.date) : false;
  return <ReplyDate requestId={requestId} messageId={message.id} suggested={update?.date ?? null} words={update?.words ?? null} backorder={update?.backorder ?? false} ask={ask && !applied} />;
}
