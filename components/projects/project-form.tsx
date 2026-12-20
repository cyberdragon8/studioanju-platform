"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { saveProject } from "@/app/(app)/projects/actions";
import { applyTemplate } from "@/app/(app)/projects/task-actions";
import { applyServerErrors, CheckboxField, DateField, genericFailure, SelectField, TextAreaField, TextField } from "@/components/form/field";
import { FormActions, FormPage, FormSection, FormSummary, RowList, Wide } from "@/components/form/form-page";
import { SectionNav } from "@/components/form/section-nav";
import { SiteAddressLookup } from "@/components/listings/address-lookup";
import { useMarginGuard } from "@/components/pricing/margin-guard";
import { summariseBudget } from "@/lib/pricing/budget";
import { formatMoney, parseMoney } from "@/lib/pricing/money";
import { cn } from "@/lib/utils";
import { projectSchema, type ProjectInput } from "@/lib/validation/projects";

const isDay = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));
const isPercent = (value: string) => /^\d{1,2}(\.\d{1,2})?$/.test(value);

/** Whole days from today to a date, counted in the browser's own time zone. */
function daysUntil(day: string): number {
  const [y, m, d] = day.split("-").map(Number);
  const now = new Date();
  return Math.round((new Date(y, m - 1, d).getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) / 86_400_000);
}

const whole = (cents: number) => formatMoney(Math.round(cents / 100) * 100);

/** The figures that follow from what is typed, so the budget can be checked before it is saved. */
function ProjectSummary({ control }: { control: ReturnType<typeof useForm<ProjectInput>>["control"] }) {
  const [budget, gstInclusive, targetMargin, startDate, targetDate] = useWatch({ control, name: ["budget", "gstInclusive", "targetMargin", "startDate", "targetDate"] });
  const cents = parseMoney(budget);
  const figures = cents ? summariseBudget({ budgetCents: cents, gstInclusive, targetMarginBps: isPercent(targetMargin) ? Math.round(Number(targetMargin) * 100) : 0, roomBudgets: [] }) : null;
  const days = isDay(targetDate) ? daysUntil(targetDate) : null;
  const length = isDay(startDate) && isDay(targetDate) ? Math.round((Date.parse(targetDate) - Date.parse(startDate)) / 86_400_000) : null;
  const dayWord = (n: number) => `${Math.abs(n).toLocaleString("en-AU")} ${Math.abs(n) === 1 ? "day" : "days"}`;
  return (
    <FormSummary
      title="At a Glance"
      items={[
        { label: "Budget Including GST", value: figures ? whole(figures.incGst) : "Not Set" },
        { label: "Budget Before GST", value: figures ? whole(figures.exGst) : "Not Set", sub: figures ? `GST ${whole(figures.gst)}` : undefined },
        { label: "Target Margin", value: figures && isPercent(targetMargin) ? whole(figures.targetMargin) : "Not Set", sub: figures && isPercent(targetMargin) ? `Leaves ${whole(figures.maxTradeSpend)} to spend at trade` : undefined },
        {
          label: "Target Date",
          value: days === null ? "Not Set" : days === 0 ? "Today" : days > 0 ? `In ${dayWord(days)}` : `${dayWord(days)} ago`,
          sub: length !== null && length >= 0 ? `${dayWord(length)} from start to finish` : undefined,
        },
      ]}
      note="Clients never see the margin."
    />
  );
}

const anchor = "scroll-mt-[calc(var(--tabs-top,0px)+var(--tabs-h,0px)+1.5rem)]";
const sections = [
  { id: "details-project", title: "Project and Client" },
  { id: "pricing", title: "Budget and Pricing" },
  { id: "details-dates", title: "Dates" },
];

export function ProjectForm({
  projectId,
  initial,
  clients,
  canEditMargin,
  templates,
}: {
  projectId: string | null;
  initial: ProjectInput;
  clients: { id: string; name: string }[];
  canEditMargin: boolean;
  /** The studio's project templates, offered when creating a project. */
  templates?: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<ProjectInput>({ resolver: zodResolver(projectSchema), mode: "onTouched", defaultValues: initial });
  const [clientId, sellPolicy, budgetText, gstInclusive, startDate] = useWatch({ control: form.control, name: ["clientId", "sellPolicy", "budget", "gstInclusive", "startDate"] });
  const budgetCents = parseMoney(budgetText);
  const split = budgetCents ? summariseBudget({ budgetCents, gstInclusive, targetMarginBps: 0, roomBudgets: [] }) : null;
  const budgetHint = split ? (gstInclusive ? `${whole(split.exGst)} before GST, GST ${whole(split.gst)}` : `${whole(split.incGst)} including GST`) : "The whole amount the client has to spend";
  // A planning default: most projects take about 22 weeks from start to finish.
  const setTypicalEnd = () => {
    if (!isDay(startDate)) return;
    const end = new Date(`${startDate}T00:00:00Z`);
    end.setUTCDate(end.getUTCDate() + 22 * 7);
    form.setValue("targetDate", end.toISOString().slice(0, 10), { shouldDirty: true, shouldValidate: true });
  };

  // A change to how client prices are worked out can pull a project's margin under the studio's floor. The server
  // answers with a warning instead of saving, and the guard asks for a reason before saving again.
  const guard = useMarginGuard();
  const onSubmit = form.handleSubmit(
    async (values) => {
      setFormError(null);
      try {
        const result = await guard.run((ack) => saveProject(projectId, values, ack));
        if (!result.ok) {
          if ("fieldErrors" in result) applyServerErrors<ProjectInput>(form.setError, result.fieldErrors);
          else setFormError(result.formError);
          return;
        }
        // What was typed is now saved, so leaving the page is no longer a loss.
        form.reset(form.getValues());
        // The project exists by now, so a template that cannot be added never loses it. Tasks can be added later from the Tasks tab.
        const templateId = projectId ? "" : (values.templateId ?? "");
        const planned = templateId ? await applyTemplate(result.id, templateId).catch(() => null) : null;
        if (templateId && !planned?.ok) toast.error("The project was created, but the template could not be added. Add it from the Tasks tab.");
        toast.success(projectId ? "Project saved" : planned?.ok ? `Project created with ${planned.added} tasks` : "Project created");
        router.push(`/projects/${result.id}`);
        router.refresh();
      } catch {
        setFormError(genericFailure);
      }
    },
    () => setFormError(null),
  );

  return (
    <>
      {/* Beside the form, not inside it, so keys pressed in the margin dialog never save or cancel the form. */}
      {guard.dialog}
      <div className={cn(projectId && "lg:grid lg:grid-cols-[10rem_minmax(0,1fr)] lg:gap-x-8")}>
      {projectId ? <SectionNav label="Project details" sections={sections} /> : <span hidden />}
      <FormPage form={form} onSubmit={onSubmit} onCancel={() => router.back()} aside={<ProjectSummary control={form.control} />} bodyClassName="gap-5 pb-6">
        <div id="details-project" className={anchor}>
        <FormSection title="Project and Client">
          <TextField<ProjectInput> name="name" label="Project Name" size="lg" maxLength={120} placeholder="For example, Paddington Terrace Renovation" autoComplete="off" />
          <SelectField<ProjectInput>
            name="clientId"
            label="Client"
            placeholder="Choose a client"
            options={[{ value: "new", label: "Add a New Client" }, ...clients.map((c) => ({ value: c.id, label: c.name }))]}
            hint="Can be added later"
            allowEmpty
          />
          {clientId === "new" ? (
            <Wide>
              <TextField<ProjectInput> name="newClientName" label="New Client Name" size="md" maxLength={120} autoComplete="off" hint="Their email and phone can be added on the client's page" />
            </Wide>
          ) : null}
          <Wide>
            <TextField<ProjectInput> name="siteAddress" label="Site Address" size="lg" maxLength={300} autoComplete="street-address" placeholder="Street, suburb, state and postcode" />
            <SiteAddressLookup control={form.control} setup={!projectId} />
          </Wide>
          {!projectId && templates?.length ? (
            <SelectField<ProjectInput>
              name="templateId"
              label="Project Template"
              placeholder="No Template"
              options={templates.map((t) => ({ value: t.id, label: t.name }))}
              hint="Optional. Adds the template's phases and tasks, with due dates counted from the start date"
              allowEmpty
            />
          ) : null}
        </FormSection>
        </div>

        <div id="pricing" className={anchor}>
        <FormSection title="Budget and Pricing" data-guide="pricing.policy">
          <div className="grid content-start gap-2">
            <TextField<ProjectInput> name="budget" label="Client Budget (AUD)" tip="project.budget" inputMode="decimal" before="$" format="dollars" placeholder="85000" hint={budgetHint} />
            <CheckboxField<ProjectInput> name="gstInclusive" label="This Budget Includes GST" tip="project.gst" />
          </div>
          <TextField<ProjectInput>
            name="targetMargin"
            label="Target Studio Margin (%)"
            tip="project.margin"
            inputMode="decimal"
            after="%"
            readOnly={!canEditMargin}
            hint={canEditMargin ? "Clients never see this" : "Only a studio admin can change the margin. Clients never see this"}
          />
          <SelectField<ProjectInput>
            name="sellPolicy"
            label="Client Prices Are"
            tip="project.sellPolicy"
            placeholder="Choose"
            disabled={!canEditMargin}
            options={[
              { value: "retail", label: "The Retail Price" },
              { value: "markup", label: "Your Trade Cost Plus a Markup" },
              { value: "discount", label: "Retail Less a Discount" },
            ]}
          />
          {sellPolicy !== "retail" ? (
            <TextField<ProjectInput> name="sellAdjust" label={sellPolicy === "markup" ? "Markup on Trade Cost (%)" : "Discount Off Retail (%)"} inputMode="decimal" after="%" readOnly={!canEditMargin} hint={sellPolicy === "markup" ? "30 means the client pays your cost plus 30%" : "10 means the client pays 10% under retail"} />
          ) : null}
        </FormSection>
        </div>

        <div id="details-dates" className={anchor}>
        <FormSection title="Dates">
          <DateField<ProjectInput> name="startDate" label="Start Date" />
          <div data-span="1" className="grid content-start gap-1">
            <DateField<ProjectInput> name="targetDate" label="Target Completion Date" />
            {isDay(startDate) ? (
              <button type="button" onClick={setTypicalEnd} className="justify-self-start text-[13px] font-medium underline decoration-foreground/25 underline-offset-4 hover:decoration-foreground">
                Set to 22 Weeks After Start
              </button>
            ) : null}
          </div>
        </FormSection>
        </div>

        {projectId ? (
          <p className="text-sm text-muted-foreground">
            The brief, scope and must haves are kept on the{" "}
            <Link href={`/projects/${projectId}/brief`} className="font-medium text-foreground underline underline-offset-4">
              Brief
            </Link>{" "}
            page.
          </p>
        ) : (
        <>
        <div id="details-brief" className={anchor}>
        <FormSection title="Brief" columns={1}>
          <TextAreaField<ProjectInput> name="brief" label="Design Brief" rows={5} className="min-h-32" count={10000} hint="What the client wants, in their words. A few sentences is enough to start" />
        </FormSection>
        </div>

        <div id="details-scope" className={anchor}>
        <FormSection title="Scope and Constraints" columns={1}>
          <RowList<ProjectInput> name="scope" label="Scope of Work" itemName="scope item" placeholder="For example, Living room furniture and styling" hint="Press Enter to add the next one" />
          <RowList<ProjectInput> name="constraints" label="Constraints and Must Haves" itemName="constraint" placeholder="For example, Keep the existing dining table" />
        </FormSection>
        </div>
        </>
        )}

        <FormActions submitLabel={projectId ? "Save Project" : "Create Project"} error={formError} />
      </FormPage>
      </div>
    </>
  );
}
