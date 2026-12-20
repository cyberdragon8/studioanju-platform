import { ArrowRight } from "lucide-react";
import { and, desc, eq } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { smallAction } from "@/components/projects/workspace/ui";
import { BillRow, InvoiceRow, NewBill, NewInvoice, PayBills, RefreshMoney } from "@/components/accounting/money-forms";
import { loadReminderRows, ReminderRows } from "@/components/finance/reminders-panel";
import { HelpTip } from "@/components/help-tip";
import { SectionHeader } from "@/components/shell/page-header";
import { FigureGrid, FigureTile, figures } from "@/components/finance/ui";
import { Panel, Pill } from "@/components/ui/panel";
import { formatMarginBps, outstanding, projectPnl, shareOf } from "@/lib/finance/figures";
import { daysBetween } from "@/lib/finance/periods";
import { getFinanceSettings } from "@/lib/finance/queries";
import { percentText } from "@/lib/finance/settings";
import { summariseBudget } from "@/lib/pricing/budget";
import { cn } from "@/lib/utils";
import { can } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { cardPayments, invoices } from "@/lib/db/schema";
import { formatDate, formatTimestamp } from "@/lib/format";
import { cardPaymentLabel, xeroRecordLabel } from "@/lib/payments/amounts";
import { cardPaymentsEnabled } from "@/lib/payments/stripe";
import { loadProjectForOrders } from "@/lib/orders/load";
import { formatMoney } from "@/lib/pricing/money";
import { getConnection } from "@/lib/xero/client";
import { addDays, todayInBrisbane } from "@/lib/xero/drafts";
import { reconcile, statusLabels } from "@/lib/xero/payloads";
import { invoiceableItems, ordersAwaitingBill, projectMoney } from "@/lib/xero/queries";
import { invoicePoaProblem } from "@/lib/pricing/poa";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Invoices and Bills" };

const kindLabels: Record<string, string> = { deposit: "Deposit", progress: "Progress Payment", final: "Final Invoice", time: "Extra Design Hours", variation: "Variation" };

export default async function MoneyPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { ctx, project } = await loadProjectForOrders(params);
  const [money, schedule, awaiting, connection, cards, finance, reminders] = await Promise.all([
    projectMoney(ctx.studio.id, project.id),
    invoiceableItems(ctx.studio.id, project.id),
    ordersAwaitingBill(ctx.studio.id, project.id),
    getConnection(ctx.studio.id),
    // Card payments clients have made or started on this project's invoices.
    db
      .select({ payment: cardPayments, title: invoices.title, number: invoices.xeroNumber })
      .from(cardPayments)
      .innerJoin(invoices, eq(cardPayments.invoiceId, invoices.id))
      .where(and(eq(cardPayments.studioId, ctx.studio.id), eq(invoices.projectId, project.id)))
      .orderBy(desc(cardPayments.createdAt))
      .limit(50),
    getFinanceSettings(ctx.studio.id),
    // Payment reminders for this project's invoices. A problem reading them never stops the page.
    loadReminderRows(ctx.studio.id, project.id).catch(() => null),
  ]);
  const admin = can({ platformRole: ctx.user.platformRole, role: ctx.role }, "studio.manage_accounting");
  const ready = connection?.status === "connected" && Boolean(connection.salesAccountCode && connection.salesTaxType && connection.purchasesAccountCode && connection.purchasesTaxType);
  // Extra design hours and other amounts that are not selected items are sold on top of the selections, so what
  // has been invoiced for them is added to the plan. That keeps Still to Invoice about the selections alone.
  const offScheduleCents = money.invoices.filter((i) => i.status !== "draft" && i.status !== "voided").reduce((sum, i) => sum + i.lines.filter((l) => l.offSchedule).reduce((n, l) => n + l.quantity * l.unitCents, 0), 0);
  const totals = reconcile({ invoices: money.invoices, bills: money.bills, plannedSellCents: schedule.sellCents + offScheduleCents, plannedCostCents: schedule.costCents });
  const today = todayInBrisbane();
  const approved = money.bills.filter((b) => b.status === "approved");

  // The project's profit and loss to date, before GST, against what its selections planned.
  const budget = summariseBudget({ budgetCents: project.budgetCents, gstInclusive: project.gstInclusive, targetMarginBps: project.targetMarginBps, roomBudgets: [] });
  const pnl = projectPnl({
    plan: { budgetExGstCents: budget.hasBudget ? budget.exGst : null, plannedSellCents: schedule.sellCents, plannedSellExGstCents: schedule.sellExGstCents, plannedMarginExGstCents: schedule.marginExGstCents, targetMarginBps: project.targetMarginBps },
    invoices: money.invoices,
    bills: money.bills,
    gstRegistered: finance.gstRegistered,
  });
  // Received is measured against the budget including GST, or the planned sell when there is no budget.
  const target = budget.hasBudget ? budget.incGst : schedule.sellCents;
  const targetLabel = budget.hasBudget ? "budget" : "planned sell";
  const scheduleRows = money.invoices
    .filter((i) => i.status !== "voided")
    .sort((a, b) => a.issueDate.localeCompare(b.issueDate) || a.createdAt.getTime() - b.createdAt.getTime())
    .map((i) => {
      const owing = outstanding(i);
      const overdue = i.status !== "draft" && owing > 0 && daysBetween(i.dueDate, today) > 0;
      const state: { label: string; tone: "neutral" | "good" | "warn" | "brand" } =
        i.status === "draft" ? { label: "Draft", tone: "neutral" } : i.status === "paid" || owing === 0 ? { label: "Paid", tone: "good" } : overdue ? { label: "Overdue", tone: "warn" } : i.status === "part_paid" ? { label: "Part Paid", tone: "brand" } : { label: "Awaiting Payment", tone: "brand" };
      return { id: i.id, name: `${kindLabels[i.kind] ?? i.kind}${i.xeroNumber ? ` ${i.xeroNumber}` : ""}`, due: i.dueDate, total: i.totalCents, owing, state };
    });
  const pnlFigures: { label: string; value: string; sub?: string; tone?: "warn" | "good"; tip?: "margin.invoiced" }[] = [
    { label: "Budget", value: budget.hasBudget ? formatMoney(budget.incGst) : "Not Set", sub: budget.hasBudget ? `${formatMoney(budget.exGst)} before GST` : "Set on Edit Details" },
    { label: "Planned Sell", value: formatMoney(schedule.sellCents), sub: `${formatMoney(schedule.sellExGstCents)} before GST` },
    { label: "Invoiced", value: formatMoney(pnl.invoiced.incGst), sub: `${formatMoney(pnl.invoiced.exGst)} before GST` },
    { label: "Received", value: formatMoney(pnl.receivedCents), sub: pnl.owingCents ? `${formatMoney(pnl.owingCents)} still owing` : "Nothing owing" },
    { label: "Supplier Bills", value: formatMoney(pnl.billed.incGst), sub: `${formatMoney(pnl.billed.exGst)} before GST` },
    { label: "Paid to Suppliers", value: formatMoney(pnl.paidCents), sub: pnl.owedToSuppliersCents ? `${formatMoney(pnl.owedToSuppliersCents)} still to pay` : "Nothing to pay" },
    { label: "Gross Profit", value: formatMoney(pnl.grossProfitCents), sub: `Planned ${formatMoney(pnl.plannedMarginExGstCents)}, before GST`, tone: pnl.grossProfitCents < 0 ? "warn" : undefined },
    { label: "Invoiced Margin %", value: formatMarginBps(pnl.marginBps), sub: `Selected ${formatMarginBps(pnl.plannedMarginBps)}, target ${formatMarginBps(project.targetMarginBps)}`, tone: pnl.belowTarget ? "warn" : undefined, tip: "margin.invoiced" },
    { label: "GST Collected", value: formatMoney(pnl.invoiced.gst), sub: finance.gstRegistered ? "On client invoices" : "Not registered for GST" },
    { label: "GST Paid", value: formatMoney(pnl.billed.gst), sub: finance.gstRegistered ? "On supplier bills" : "Not registered for GST" },
  ];

  const moneyFigures: { label: string; value: number; tip?: "margin.selected" | "margin.invoiced" }[] = [
    { label: "Invoiced to Client", value: totals.invoicedCents },
    { label: "Received From Client", value: totals.receivedCents },
    { label: "Still to Invoice", value: totals.stillToInvoiceCents },
    { label: "Billed by Suppliers", value: totals.billedCents },
    { label: "Paid to Suppliers", value: totals.paidCents },
    { label: "Owed to Suppliers", value: totals.owedToSuppliersCents },
    { label: "Selected Margin", value: totals.plannedMarginCents, tip: "margin.selected" },
    { label: "Invoiced Margin", value: totals.actualMarginCents, tip: "margin.invoiced" },
  ];

  return (
    <>
      <SectionHeader title="Invoices and Bills" intro="Invoice the client, record supplier bills, and see what has been paid. Everything is sent to Xero, and payments recorded there show here." route="/projects/[projectId]/money">
        {ready ? <RefreshMoney projectId={project.id} /> : null}
      </SectionHeader>

      {ready ? null : (
        <p role="status" className="mb-10 max-w-3xl rounded-2xl border-l-4 border-destructive bg-card px-6 py-5 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
          {connection?.status === "needs_reconnect" ? "Xero needs to be connected again before anything can be sent." : connection ? "Xero is connected, but the accounts and tax rates have not been chosen yet." : "Xero is not connected yet. You can prepare invoices and bills here, and send them once it is."}{" "}
          {admin ? (
            <Link href="/settings/accounting" className="underline underline-offset-4">
              Open Accounting Settings
            </Link>
          ) : (
            "Ask a studio admin to set this up in Accounting settings."
          )}
        </p>
      )}

      <div className="rise mb-10 grid items-start gap-6 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <section className="min-w-0" aria-label="Project profit and loss">
          <Panel
            as="div"
            title="Project P&L"
            description="This project's profit to date: invoices to the client less supplier bills, before GST."
            action={pnl.belowTarget ? <Pill tone="warn">Below {formatMarginBps(project.targetMarginBps)} Target</Pill> : <Link href="/finance" className={smallAction}><ArrowRight aria-hidden />All Projects in Finance</Link>}
            flush
          >
            <dl className="grid grid-cols-2 gap-px bg-border/70 sm:grid-cols-5">
              {pnlFigures.map((f) => (
                <FigureTile key={f.label} compact label={f.label} value={f.value} sub={f.sub} tone={f.tone} help={f.tip ? <HelpTip tip={f.tip} /> : null} />
              ))}
            </dl>
            <div className="border-t border-border/70 px-6 py-5 sm:px-8">
              {target > 0 ? (
                <>
                  <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-4 text-sm">
                    <span className="font-medium">Received Against the {budget.hasBudget ? "Budget" : "Planned Sell"}</span>
                    <span className={cn("text-muted-foreground", figures)}>
                      {formatMoney(pnl.receivedCents)} of {formatMoney(target)}, {shareOf(pnl.receivedCents, target)}%
                    </span>
                  </div>
                  <div
                    role="progressbar"
                    aria-label={`Received against the ${targetLabel}`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={shareOf(pnl.receivedCents, target)}
                    aria-valuetext={`${formatMoney(pnl.receivedCents)} received of ${formatMoney(target)}, with ${formatMoney(pnl.invoiced.incGst)} invoiced`}
                    className="relative h-3 overflow-hidden rounded-full bg-muted"
                  >
                    <div className="absolute inset-y-0 left-0 rounded-full bg-sage/30" style={{ width: `${shareOf(pnl.invoiced.incGst, target)}%` }} />
                    <div className="absolute inset-y-0 left-0 rounded-full bg-sage" style={{ width: `${shareOf(pnl.receivedCents, target)}%` }} />
                  </div>
                  <p className="mt-2 text-xs text-muted-foreground">The solid part is received. The lighter part is invoiced and still owing. Both include GST.</p>
                </>
              ) : (
                <p className="text-sm text-muted-foreground">Set a budget on Edit Details, or select products, to track what has been received against it.</p>
              )}
            </div>
          </Panel>
        </section>

        <section className="min-w-0" aria-label="Payment schedule">
          <Panel as="div" title="Payment Schedule" description="Deposit, progress and final invoices in order." flush>
            {scheduleRows.length ? (
              <ol className="divide-y divide-border/70">
                {scheduleRows.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 px-6 py-3.5 sm:px-8">
                    <span className="min-w-0">
                      <span className="block font-medium">{r.name}</span>
                      <span className={cn("block text-sm text-muted-foreground", figures)}>
                        Due {formatDate(r.due)}
                        {r.owing > 0 && r.owing < r.total ? `, ${formatMoney(r.owing)} owing` : ""}
                      </span>
                    </span>
                    <span className="flex items-center gap-2">
                      {r.state.label === "Overdue" ? <Pill tone="warn">Overdue</Pill> : <span className="text-sm text-muted-foreground">{r.state.label}</span>}
                      <span className={cn("min-w-[5.5rem] text-right font-medium", figures)}>{formatMoney(r.total)}</span>
                    </span>
                  </li>
                ))}
                {totals.stillToInvoiceCents > 0 ? (
                  <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 bg-background/40 px-6 py-3.5 sm:px-8">
                    <span className="font-medium">Left to Invoice</span>
                    <span className="flex items-center gap-2">
                      <span className="text-sm text-muted-foreground">Not Yet Invoiced</span>
                      <span className={cn("min-w-[5.5rem] text-right font-medium", figures)}>{formatMoney(totals.stillToInvoiceCents)}</span>
                    </span>
                  </li>
                ) : null}
              </ol>
            ) : (
              <p className="px-6 py-6 text-muted-foreground sm:px-8">Nothing invoiced so far. A deposit of {percentText(finance.depositPercentBps)}% is suggested below.</p>
            )}
          </Panel>
        </section>
      </div>

      <section className="rise" aria-label="Money summary">
        <FigureGrid className="lg:grid-cols-4">
          {moneyFigures.map((f) => (
            <FigureTile key={f.label} label={f.label} value={formatMoney(f.value)} tone={f.value < 0 ? "warn" : undefined} help={f.tip ? <HelpTip tip={f.tip} /> : null} />
          ))}
        </FigureGrid>
        <p className="mt-3 text-sm text-muted-foreground">All amounts include GST. Drafts and voided documents are not counted.</p>
      </section>

      <section className="rise mt-14" aria-label="Client invoices" data-guide="money.invoices">
        <Panel as="div" title="Client Invoices" flush>
          {money.invoices.length ? (
            <ul className="divide-y divide-border/70">
              {money.invoices.map((invoice) => (
                <InvoiceRow
                  key={invoice.id}
                  projectId={project.id}
                  canSend={ready}
                  invoice={{
                    id: invoice.id,
                    heading: `${kindLabels[invoice.kind] ?? invoice.kind}${invoice.xeroNumber ? ` ${invoice.xeroNumber}` : ""}`,
                    status: invoice.status,
                    statusLabel: invoice.status === "in_xero" ? (invoice.xeroStatus === "DRAFT" ? "Draft in Xero" : "Awaiting Payment") : (statusLabels[invoice.status] ?? invoice.status),
                    total: formatMoney(invoice.totalCents),
                    paid: invoice.amountPaidCents > 0 ? formatMoney(invoice.amountPaidCents) : null,
                    due: formatDate(invoice.dueDate),
                    onlineUrl: invoice.onlineUrl,
                    problem: invoice.syncError,
                    lines: invoice.lines.map((l) => ({ id: l.id, description: l.description, quantity: l.quantity, amount: formatMoney(l.quantity * l.unitCents) })),
                    payments: invoice.payments.map((p) => ({ id: p.id, text: `${formatMoney(p.amountCents)} on ${formatDate(p.paidOn)}` })),
                  }}
                />
              ))}
            </ul>
          ) : (
            <p className="px-6 py-6 text-muted-foreground sm:px-8">No invoices yet.</p>
          )}
          <div data-guide="money.new" className="rounded-b-2xl border-t border-border/70 bg-background/40 px-6 py-7 sm:px-8">
            <h3 className="mb-1 text-2xl">New Invoice</h3>
            <p className="mb-5 max-w-2xl text-sm text-muted-foreground">
              Worked out from the products selected on this project at the client&apos;s prices, {formatMoney(schedule.sellCents)} in total. It is saved as a draft for you to check before it goes to Xero.
            </p>
            {invoicePoaProblem(schedule.unpriced) ? (
              <p role="status" className="mb-5 max-w-2xl text-sm font-medium text-destructive">
                {invoicePoaProblem(schedule.unpriced)}{" "}
                <Link href={`/projects/${project.id}/schedule`} className="underline underline-offset-4">
                  Open Selections
                </Link>
              </p>
            ) : null}
            <p className="mb-5 max-w-2xl text-sm text-muted-foreground">
              Extra design hours are invoiced from{" "}
              <Link href={`/projects/${project.id}/time`} className="underline underline-offset-4">
                Time
              </Link>
              , and changes the client approved from{" "}
              <Link href={`/projects/${project.id}/variations`} className="underline underline-offset-4">
                Variations
              </Link>
              .
            </p>
            <NewInvoice projectId={project.id} defaultDue={addDays(today, finance.paymentTermsDays)} defaultPercent={percentText(finance.depositPercentBps)} />
          </div>
        </Panel>
      </section>

      {reminders?.rows.length ? (
        <section className="rise mt-6 scroll-mt-[calc(var(--tabs-top,0px)+var(--tabs-h,0px)+1rem)]" aria-label="Reminders" id="reminders">
          <Panel
            as="div"
            title="Reminders"
            description={reminders.settings.enabled ? "Payment reminders for this project's invoices: what goes next, and what has gone. Send, pause or change them on Finance, Reminders." : "Payment reminders are switched off, so nothing is sent for you. Send one by hand on Finance, Reminders."}
            action={
              <Link href="/finance/reminders" className="underline underline-offset-4">
                Manage in Finance
              </Link>
            }
            flush
          >
            {/* Read only: Finance, Reminders is the one place reminders are sent, paused and set up. */}
            <ReminderRows rows={reminders.rows} enabled={reminders.settings.enabled} today={reminders.today} showProject={false} canManage={false} />
          </Panel>
        </section>
      ) : null}

      {cards.length || cardPaymentsEnabled() ? (
        <section className="rise mt-6" aria-label="Card payments">
          <Panel as="div" title="Card Payments" description="Payments clients made by card from their portal. Each one is marked paid here and recorded in Xero against the invoice." flush>
            {cards.length ? (
              <ul className="divide-y divide-border/70">
                {cards.map(({ payment, title, number }) => {
                  const state = cardPaymentLabel(payment);
                  const xeroState = xeroRecordLabel(payment);
                  return (
                    <li key={payment.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-6 py-4 sm:px-8">
                      <span className="min-w-0">
                        <span className="font-medium">
                          {title}
                          {number ? `, ${number}` : ""}
                        </span>
                        <span className="mt-1 block text-sm text-muted-foreground">
                          {payment.paidAt ? `Paid ${formatTimestamp(payment.paidAt)}` : `Started ${formatTimestamp(payment.createdAt)}`}
                          {payment.feeCents != null ? `, provider fee ${formatMoney(payment.feeCents)}` : ""}
                        </span>
                        {payment.status === "paid" && payment.xeroStatus !== "recorded" && payment.xeroError ? <span className="mt-1 block text-sm font-medium text-destructive">{payment.xeroError}</span> : null}
                      </span>
                      <span className="flex flex-wrap items-center gap-2">
                        <span className={cn("mr-2 text-lg font-semibold", figures)}>{formatMoney(payment.amountCents)}</span>
                        <Pill tone={state.tone}>{state.label}</Pill>
                        {xeroState ? <Pill tone={xeroState.tone}>{xeroState.label}</Pill> : null}
                      </span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="px-6 py-6 text-muted-foreground sm:px-8">No card payments yet. Clients see Pay by Card on approved invoices in their portal.</p>
            )}
          </Panel>
        </section>
      ) : null}

      <section className="rise mt-6" aria-label="Supplier bills">
        <Panel as="div" title="Supplier Bills" flush>
          {money.bills.length ? (
            <ul className="divide-y divide-border/70">
              {money.bills.map((bill) => (
                <BillRow
                  key={bill.id}
                  projectId={project.id}
                  canSend={ready}
                  canApprove={admin}
                  bill={{
                    id: bill.id,
                    heading: `${bill.supplierName}, ${bill.supplierReference}`,
                    order: bill.poNumber,
                    status: bill.status,
                    statusLabel: bill.status === "in_xero" ? "Awaiting Approval" : (statusLabels[bill.status] ?? bill.status),
                    total: formatMoney(bill.totalCents),
                    paid: bill.amountPaidCents > 0 ? formatMoney(bill.amountPaidCents) : null,
                    due: formatDate(bill.dueDate),
                    problem: bill.syncError,
                    lines: bill.lines.map((l) => ({ id: l.id, description: l.description, quantity: l.quantity, amount: formatMoney(l.quantity * l.unitCents) })),
                    payments: bill.payments.map((p) => ({ id: p.id, text: `${formatMoney(p.amountCents)} on ${formatDate(p.paidOn)}` })),
                  }}
                />
              ))}
            </ul>
          ) : (
            <p className="px-6 py-6 text-muted-foreground sm:px-8">No bills yet.</p>
          )}

          {admin && approved.length ? (
            <div className="border-t border-border/70 px-6 py-7 sm:px-8">
              <h3 className="mb-1 flex items-center gap-2 text-2xl">
                Pay Approved Bills <HelpTip tip="money.batch" />
              </h3>
              <p className="mb-5 max-w-2xl text-sm text-muted-foreground">Adds the bills you tick to one batch payment in Xero. Xero marks them as paid and gives you the file to load into your bank. No money moves until you do that.</p>
              <PayBills projectId={project.id} bankChosen={Boolean(connection?.bankAccountId)} bills={approved.map((b) => ({ id: b.id, label: `${b.supplierName}, ${b.supplierReference}`, amount: formatMoney(b.totalCents - b.amountPaidCents) }))} />
            </div>
          ) : null}

          <div className="rounded-b-2xl border-t border-border/70 bg-background/40 px-6 py-7 sm:px-8">
            <h3 className="mb-1 text-2xl">Record a Supplier Bill</h3>
            {awaiting.length ? (
              <>
                <p className="mb-5 max-w-2xl text-sm text-muted-foreground">When a supplier invoices you for a purchase order, record it here. The lines come from the order, and any difference from the supplier&apos;s total, such as freight, is added as its own line.</p>
                <NewBill projectId={project.id} today={today} defaultDue={addDays(today, 30)} orders={awaiting.map((o) => ({ value: o.id, label: `${o.poNumber ?? "Order"}, ${o.supplierName}` }))} />
              </>
            ) : (
              <p className="max-w-2xl text-sm text-muted-foreground">
                No sent purchase order is waiting for a bill. Bills are recorded against purchase orders, which are sent from{" "}
                <Link href={`/projects/${project.id}/orders`} className="underline underline-offset-4">
                  Ordering
                </Link>
                .
              </p>
            )}
          </div>
        </Panel>
      </section>
    </>
  );
}
