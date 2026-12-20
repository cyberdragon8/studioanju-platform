import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { SectionHeader } from "@/components/shell/page-header";
import { SignaturePanel } from "@/components/signatures/signature-panel";
import { secondAction } from "@/components/projects/workspace/ui";
import { Panel, Pill } from "@/components/ui/panel";
import { ApplyNow, EffectLines, VariationActions, VariationBilling, VariationForm } from "@/components/variations/variation-forms";
import { can } from "@/lib/auth/permissions";
import { formatTimestamp } from "@/lib/format";
import { formatMoney, moneyInputValue } from "@/lib/pricing/money";
import { loadProject } from "@/lib/projects/load";
import { hoursText } from "@/lib/time/burn";
import type { VariationInput } from "@/lib/validation/variations";
import { variationFormContext } from "@/lib/variations/form-context";
import { asLine, getVariation } from "@/lib/variations/queries";
import { asStatus, billingState, budgetEffect, lineDetail, lineKindLabel, marginEffect, signedMoney, statusLabels, statusTones, variationTotals } from "@/lib/variations/totals";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Variation" };

export default async function VariationPage({ params }: { params: Promise<{ projectId: string; variationId: string }> }) {
  const { ctx, project } = await loadProject(params);
  const { variationId } = await params;
  const found = z.uuid().safeParse(variationId).success ? await getVariation(ctx.studio.id, project.id, variationId) : null;
  if (!found) notFound();
  const { variation, lines } = found;
  const status = asStatus(variation.status);
  const canSeeCosts = can({ platformRole: ctx.user.platformRole, role: ctx.role }, "projects.view_costs");
  const context = await variationFormContext(ctx.studio.id, project, canSeeCosts);
  const base = `/projects/${project.id}/variations`;

  const saved = lines.map(asLine);
  // Trade cost stays on the server unless this person may see costs.
  const totals = variationTotals(saved, variation.gstRegistered);
  const effect = budgetEffect({ totals, ...context.budget });
  const margin = canSeeCosts ? marginEffect(saved, variation.gstRegistered) : undefined;
  const billing = billingState(variation);
  const initial: VariationInput = {
    title: variation.title,
    reason: variation.reason,
    lines: lines.map((l) => ({ kind: l.kind as VariationInput["lines"][number]["kind"], description: l.description, quantity: String(l.quantity), amount: l.kind === "design_hours" ? "" : l.kind === "other" && l.unitCents < 0 ? `-${moneyInputValue(-l.unitCents)}` : moneyInputValue(l.unitCents), hours: l.minutes ? hoursText(l.minutes) : "", slotId: l.slotId ?? "", roomId: l.roomId ?? "", variantId: l.variantId ?? "" })),
  };
  const when = status === "draft" ? `Raised ${formatTimestamp(variation.createdAt)}` : status === "sent" ? `Sent ${formatTimestamp(variation.sentAt ?? variation.updatedAt)}` : `${statusLabels[status]} ${formatTimestamp(variation.decidedAt ?? variation.updatedAt)}`;
  const blocked = status === "approved" ? "This variation is approved." : status === "declined" ? "The client declined this. Reopen it as a draft to change it and send it again." : status === "cancelled" ? "This variation was cancelled. Reopen it as a draft to send it." : null;

  return (
    <>
      <SectionHeader title={`Variation ${variation.number}: ${variation.title}`} intro={`${when}.${variation.decisionNote ? ` ${variation.decisionNote}` : ""}`} route="/projects/[projectId]/variations/[variationId]" back={{ href: base, label: "Variations" }}>
        <Pill tone={statusTones[status]}>{statusLabels[status]}</Pill>
        <a href={`/api/projects/${project.id}/variations/${variation.id}/pdf`} className={secondAction}>
          Download PDF
        </a>
      </SectionHeader>

      {status === "draft" ? (
        <Panel as="div" className="rise" title="Variation Details" description={`Still a draft, so it can be changed. Extra design hours are charged at ${formatMoney(context.hourlyRateCents)} an hour${context.gstRegistered ? " plus GST" : ""}.`}>
          <VariationForm projectId={project.id} variationId={variation.id} initial={initial} choices={context.choices} hourlyRateCents={context.hourlyRateCents} gstRegistered={variation.gstRegistered} budget={context.budget} costs={context.costs} />
        </Panel>
      ) : (
        <section className="rise" aria-label="Variation details">
          <Panel as="div" title="What Changes" description={variation.reason} flush>
            <ul aria-label="Variation lines" className="divide-y divide-border/70">
              {lines.map((line, i) => {
                const detail = lineDetail(saved[i], variation.gstRegistered);
                return (
                  <li key={line.id} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 px-5 py-3">
                    <span className="min-w-0">
                      <span className="block text-[13px] text-muted-foreground">{lineKindLabel(line.kind)}</span>
                      <span className="font-medium">{line.description}</span>
                      {detail ? <span className="block text-[13px] text-muted-foreground">{detail}</span> : null}
                    </span>
                    <span className="font-medium tabular-nums">{signedMoney(totals.lines[i].incGst)}</span>
                  </li>
                );
              })}
            </ul>
            <dl className="grid gap-px border-t border-border/70 bg-border/70 sm:grid-cols-3">
              {(variation.gstRegistered ? [["Before GST", variation.subtotalExGstCents], ["GST", variation.gstCents], ["Including GST", variation.totalCents]] : [["Total", variation.totalCents]]).map(([label, cents]) => (
                <div key={label} className="bg-card px-5 py-3">
                  <dt className="text-[13px] text-muted-foreground">{label}</dt>
                  <dd className="mt-0.5 font-heading text-[1.35rem] leading-none">{signedMoney(Number(cents))}</dd>
                </div>
              ))}
            </dl>
            <div className="rounded-b-xl border-t border-border/70 px-5 py-3 text-sm">
              {status === "approved" && variation.appliedAt ? (
                <p>
                  <span className="font-medium">Effect on the Budget:</span> The schedule was changed on {formatTimestamp(variation.appliedAt)}, so the project&apos;s Selected and Margin figures above already include this variation.
                  {margin != null && margin !== 0 ? ` Margin went ${margin > 0 ? "up" : "down"} by ${formatMoney(Math.abs(margin))} before GST.` : ""}
                </p>
              ) : (
                <EffectLines effect={effect} budget={context.budget} margin={margin} />
              )}
            </div>
          </Panel>
        </section>
      )}

      {status === "approved" ? (
        <>
          <section className="rise mt-4" aria-label="Schedule">
            <Panel as="div" title="Schedule" description="An approved variation changes the selections to match: a product put on becomes the selected choice, and an item taken off is left with nothing selected.">
              {variation.appliedAt ? (
                <p className="flex flex-wrap items-center gap-2">
                  <Pill tone="good">Schedule Updated</Pill>
                  <Link href={`/projects/${project.id}/schedule`} className="font-medium underline decoration-foreground/25 underline-offset-4 hover:decoration-foreground">
                    Open Selections
                  </Link>
                </p>
              ) : (
                <div className="grid gap-3">
                  <p className="flex flex-wrap items-center gap-2">
                    <Pill tone="warn">Schedule Not Updated</Pill>
                  </p>
                  <ApplyNow projectId={project.id} variationId={variation.id} />
                </div>
              )}
              {variation.applyNote ? <p className="mt-3 max-w-3xl text-sm font-medium text-destructive">{variation.applyNote}</p> : null}
            </Panel>
          </section>
          <section className="rise mt-4" aria-label="Billing">
            <Panel as="div" title="Billing" description="Charge or credit the difference this variation makes.">
              <VariationBilling projectId={project.id} variationId={variation.id} totalCents={variation.totalCents} state={billing} canInvoice={canSeeCosts} hasItems={totals.itemsCents !== 0} hasExtras={totals.offScheduleCents !== 0} />
            </Panel>
          </section>
        </>
      ) : null}

      <div className="mt-4">
        <SignaturePanel studioId={ctx.studio.id} projectId={project.id} kind="variation" targetId={variation.id} blocked={blocked ?? (lines.length ? null : "Add at least one line before sending this to the client.")} />
        {status === "draft" ? <p className="mt-3 text-sm text-muted-foreground">The client is sent the variation as it was last saved. Save any changes above before sending.</p> : null}
      </div>

      {status !== "approved" ? (
        <section className="rise mt-4" aria-label="Other actions">
          <Panel as="div" title="Other Actions" description={status === "draft" || status === "sent" ? "If the client approved another way, such as by phone, record it here and the schedule is changed straight away." : undefined}>
            <VariationActions projectId={project.id} variationId={variation.id} status={status} hasLines={lines.length > 0} />
          </Panel>
        </section>
      ) : null}
    </>
  );
}
