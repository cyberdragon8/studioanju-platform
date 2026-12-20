"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import {
  ArrowUpRight,
  Check,
  CircleAlert,
  Clock,
  Copy,
  KeyRound,
  Mail,
  MapPin,
  Palette,
  Pencil,
  Phone,
  Presentation,
  ScrollText,
  ShoppingCart,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { FormProvider, useForm } from "react-hook-form";
import { toast } from "sonner";
import { saveClient } from "@/app/(app)/clients/actions";
import { applyServerErrors, EmailField, FormError, genericFailure, PhoneField, TextField } from "@/components/form/field";
import { Button, buttonVariants } from "@/components/ui/button";
import type { ClientRowData } from "@/lib/clients/overview";
import { formatMoney } from "@/lib/pricing/money";
import { phaseFor, type Phase } from "@/lib/projects/steps";
import { relativeTime } from "@/lib/team/rules";
import { accentText, stageAccent } from "@/lib/ui/accents";
import { cn } from "@/lib/utils";
import { clientSchema, type ClientInput } from "@/lib/validation/projects";
import { formatAuPhone, telHref } from "@/lib/validation/common";

// What opens under a client's row. Three columns on a wide screen: Contact over Portal Access, Projects over Money,
// and Recent Activity down the right. Cards in the same row are the same height. On a phone they stack. A footer bar
// holds Open Full Page.

const ago = (iso: string | null) => (iso ? relativeTime(new Date(iso)).replace(/^./, (c) => c.toUpperCase()) : "Never");
const whole = (cents: number) => formatMoney(Math.round(cents / 100) * 100);
const MAX_ACTIVITY = 6;

// One icon for each of the six steps, so a project's stage reads as a status and not as a link.
const phaseIcons: Record<Phase, LucideIcon> = {
  brief: ScrollText,
  design: Palette,
  presentation: Presentation,
  ordering: ShoppingCart,
  installation: Wrench,
  handover: KeyRound,
};

/** A project's step as coloured text with its icon, such as Design. */
export function StageText({ stage, label, className }: { stage: string; label: string; className?: string }) {
  const Icon = phaseIcons[phaseFor(stage)];
  return (
    <span className={cn("inline-flex min-w-0 items-center gap-1 font-medium", accentText[stageAccent[stage] ?? "slate"], className)}>
      <Icon aria-hidden className="size-3.5 shrink-0" strokeWidth={1.8} />
      <span className="truncate">{label}</span>
    </span>
  );
}

const smallButton = (className?: string) => cn(buttonVariants({ variant: "outline", size: "sm" }), "pointer-coarse:h-11", className);
const iconButton = "inline-flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none pointer-coarse:size-11";

function Card({ title, action, children, className }: { title: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section aria-label={title} className={cn("flex h-full min-w-0 flex-col rounded-xl bg-card p-4 ring-1 ring-foreground/[0.06]", className)}>
      <header className="mb-3 flex min-h-8 items-center justify-between gap-3">
        <h3 className="font-sans text-sm font-medium text-foreground">{title}</h3>
        {action}
      </header>
      <div className="flex min-w-0 flex-1 flex-col text-sm">{children}</div>
    </section>
  );
}

/** The client's email and phone as links, each with its icon. Used in the row itself. */
export function ContactLines({ c }: { c: Pick<ClientRowData, "email" | "phone" | "name"> }) {
  return (
    <span className="grid min-w-0 gap-0.5">
      {c.email ? (
        <a href={`mailto:${c.email}`} title={`Email ${c.name}`} className="flex min-w-0 items-center gap-1.5 underline-offset-4 hover:underline">
          <Mail aria-hidden className="size-3.5 shrink-0 text-muted-foreground" strokeWidth={1.7} />
          <span className="truncate">{c.email}</span>
        </a>
      ) : null}
      {c.phone ? (
        <a href={telHref(c.phone)} title={`Call ${c.name}`} className="flex min-w-0 items-center gap-1.5 underline-offset-4 hover:underline">
          <Phone aria-hidden className="size-3.5 shrink-0 text-muted-foreground" strokeWidth={1.7} />
          <span className="truncate">{formatAuPhone(c.phone)}</span>
        </a>
      ) : null}
    </span>
  );
}

function CopyIcon({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      aria-label={`Copy ${label}`}
      title={`Copy ${label}`}
      className={iconButton}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          toast.success(`${label.replace(/^./, (x) => x.toUpperCase())} copied`);
          setTimeout(() => setCopied(false), 1600);
        } catch {
          toast.error("Could not copy. Select the text and copy it instead.");
        }
      }}
    >
      {copied ? <Check aria-hidden className="size-4" strokeWidth={2} /> : <Copy aria-hidden className="size-4" strokeWidth={1.7} />}
    </button>
  );
}

function ContactRow({ icon: Icon, label, children, actions }: { icon: LucideIcon; label: string; children: ReactNode; actions: ReactNode }) {
  return (
    <li className="flex min-w-0 items-center gap-2.5 py-1">
      <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.7} />
      <span className="min-w-0 flex-1 truncate" title={typeof children === "string" ? children : undefined}>
        <span className="sr-only">{label}: </span>
        {children}
      </span>
      <span className="flex shrink-0 items-center">{actions}</span>
    </li>
  );
}

function ContactCard({ c, editing, onEditing }: { c: ClientRowData; editing: boolean; onEditing: (on: boolean) => void }) {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<ClientInput>({
    resolver: zodResolver(clientSchema),
    mode: "onTouched",
    defaultValues: { name: c.name, email: c.email ?? "", phone: formatAuPhone(c.phone), address: c.address ?? "", notes: c.notes ?? "" },
  });
  const submit = form.handleSubmit(async (values) => {
    setFormError(null);
    const result = await saveClient(c.id, values).catch(() => null);
    if (!result) return setFormError(genericFailure);
    if (!result.ok) {
      if ("fieldErrors" in result) applyServerErrors<ClientInput>(form.setError, result.fieldErrors);
      else setFormError(result.formError);
      return;
    }
    toast.success("Contact details saved");
    onEditing(false);
    router.refresh();
  });

  return (
    <Card
      title="Contact"
      action={
        editing ? null : (
          <button type="button" onClick={() => onEditing(true)} className={smallButton()}>
            <Pencil aria-hidden strokeWidth={1.8} />
            Edit
          </button>
        )
      }
    >
      {editing ? (
        <FormProvider {...form}>
          <form onSubmit={submit} noValidate aria-label={`Contact details for ${c.name}`} className="grid">
            <EmailField<ClientInput> name="email" label="Email Address" />
            <PhoneField<ClientInput> name="phone" label="Phone" />
            <TextField<ClientInput> name="address" label="Address" maxLength={300} autoComplete="off" placeholder="Street, suburb, state and postcode" />
            <FormError message={formError} />
            <div className="flex flex-wrap gap-2">
              <Button type="submit" size="sm" className="pointer-coarse:h-11" disabled={form.formState.isSubmitting}>
                {form.formState.isSubmitting ? "Saving" : "Save Contact"}
              </Button>
              <Button type="button" size="sm" variant="ghost" className="pointer-coarse:h-11" onClick={() => onEditing(false)}>
                Cancel
              </Button>
            </div>
          </form>
        </FormProvider>
      ) : c.email || c.phone || c.address ? (
        <ul className="-my-1">
          {c.phone ? (
            <ContactRow
              icon={Phone}
              label="Phone"
              actions={
                <>
                  <CopyIcon value={formatAuPhone(c.phone)} label="phone number" />
                  <a href={telHref(c.phone)} aria-label={`Call ${c.name}`} title={`Call ${c.name}`} className={iconButton}>
                    <Phone aria-hidden className="size-4" strokeWidth={1.7} />
                  </a>
                </>
              }
            >
              {formatAuPhone(c.phone)}
            </ContactRow>
          ) : null}
          {c.email ? (
            <ContactRow
              icon={Mail}
              label="Email"
              actions={
                <>
                  <CopyIcon value={c.email} label="email address" />
                  <a href={`mailto:${c.email}`} aria-label={`Email ${c.name}`} title={`Email ${c.name}`} className={iconButton}>
                    <Mail aria-hidden className="size-4" strokeWidth={1.7} />
                  </a>
                </>
              }
            >
              {c.email}
            </ContactRow>
          ) : null}
          {c.address ? (
            <ContactRow icon={MapPin} label="Address" actions={<CopyIcon value={c.address} label="address" />}>
              {c.address}
            </ContactRow>
          ) : null}
        </ul>
      ) : (
        <p className="text-muted-foreground">No contact details yet.</p>
      )}
    </Card>
  );
}

function PortalCard({ c }: { c: ClientRowData }) {
  const project = c.projects[0];
  return (
    <Card title="Portal Access">
      {c.portal.length ? (
        <ul className="grid grid-cols-1 gap-1.5">
          {c.portal.map((p) => (
            <li key={p.email} className="flex min-w-0 items-center justify-between gap-3">
              <span className="min-w-0 truncate" title={p.email}>
                {p.name}
              </span>
              {p.lastSeen ? (
                <span className="flex shrink-0 items-center gap-1 text-[13px] text-[var(--success)]">
                  <Check aria-hidden className="size-3.5" strokeWidth={2} />
                  Seen {relativeTime(new Date(p.lastSeen))}
                </span>
              ) : (
                <span className="flex shrink-0 items-center gap-1 text-[13px] text-clay">
                  <Clock aria-hidden className="size-3.5" strokeWidth={1.8} />
                  Not Signed In Yet
                </span>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <p className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
            <KeyRound aria-hidden className="size-4 shrink-0" strokeWidth={1.7} />
            No portal access yet
          </p>
          {project ? (
            <Link href={`/projects/${project.id}/portal`} title={`Give access on the Portal page of ${project.name}`} className={smallButton()}>
              Give Access
            </Link>
          ) : null}
        </div>
      )}
    </Card>
  );
}

function ProjectsCard({ c, className }: { c: ClientRowData; className?: string }) {
  return (
    <Card title="Projects" className={className}>
      {c.projects.length ? (
        <ul className="-mx-2 grid grid-cols-1 gap-0.5">
          {c.projects.map((p) => (
            <li key={p.id} className="min-w-0">
              <Link href={`/projects/${p.id}`} className="flex min-w-0 items-center justify-between gap-3 rounded-md px-2 py-1.5 transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                <span className="grid min-w-0">
                  <span className="truncate font-medium" title={p.name}>
                    {p.name}
                  </span>
                  <StageText stage={p.stage} label={p.stageLabel} className="text-[13px]" />
                </span>
                <span className={cn("shrink-0 tabular-nums lining-nums", !p.valueCents && "text-muted-foreground")}>{p.valueCents ? whole(p.valueCents) : "No Budget"}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <p className="text-muted-foreground">No projects yet</p>
          <Link href="/projects/new?start=scratch" className={smallButton()}>
            Start a Project
          </Link>
        </div>
      )}
    </Card>
  );
}

function MoneyCard({ money }: { money: NonNullable<ClientRowData["money"]> }) {
  const overdue = money.overdueCents > 0;
  const nothing = !money.invoicedCents && !money.paidCents && !money.owedCents;
  return (
    <Card title="Money">
      {nothing ? (
        <p className="text-muted-foreground">No invoices yet</p>
      ) : (
        <dl className="grid grid-cols-3 gap-3" title="Sent invoices only, including GST">
          {[
            { label: "Invoiced", value: money.invoicedCents },
            { label: "Paid", value: money.paidCents },
            { label: "Owed", value: money.owedCents, warn: overdue },
          ].map((f) => (
            <div key={f.label} className="min-w-0">
              <dt className="text-[13px] text-muted-foreground">{f.label}</dt>
              <dd className={cn("flex items-center gap-1 truncate font-medium tabular-nums lining-nums", f.warn && "text-clay")}>
                {f.warn ? <CircleAlert aria-hidden className="size-3.5 shrink-0" strokeWidth={1.8} /> : null}
                {whole(f.value)}
                {f.warn ? <span className="sr-only">, {whole(money.overdueCents)} overdue</span> : null}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </Card>
  );
}

function ActivityCard({ c, className }: { c: ClientRowData; className?: string }) {
  const project = c.projects[0];
  const rows = c.activity.slice(0, MAX_ACTIVITY);
  return (
    <Card
      title="Recent Activity"
      className={className}
      action={
        rows.length && project ? (
          <Link href={`/projects/${project.id}/activity`} title={`All activity on ${project.name}`} className={smallButton()}>
            Show All
          </Link>
        ) : null
      }
    >
      {rows.length ? (
        <ul className="grid grid-cols-1 divide-y divide-border/60">
          {rows.map((a) => (
            <li key={a.id} className="flex min-w-0 items-baseline justify-between gap-3 py-2 first:pt-0 last:pb-0">
              <span className="min-w-0 flex-1 truncate" title={a.text}>
                {a.text}
              </span>
              <time dateTime={a.at} className="shrink-0 whitespace-nowrap text-[13px] text-muted-foreground">
                {ago(a.at)}
              </time>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-muted-foreground">Nothing recorded yet</p>
      )}
    </Card>
  );
}

export function ClientPanel({ c, editing, onEditing }: { c: ClientRowData; editing: boolean; onEditing: (on: boolean) => void }) {
  const money = c.money;
  return (
    <div className="px-4 pt-1 pb-4 sm:px-5">
      {/* Two columns from a medium width, three on a wide one. Each card is placed by hand so a row's cards share a
          height and nothing leaves a gap. Without Money, Projects runs the full height of its column. */}
      <div className="grid grid-cols-1 gap-4 @xl:grid-cols-2 @4xl:grid-cols-3">
        <div className="min-w-0 @xl:col-start-1 @xl:row-start-1">
          <ContactCard c={c} editing={editing} onEditing={onEditing} />
        </div>
        <div className="min-w-0 @xl:col-start-1 @xl:row-start-2">
          <PortalCard c={c} />
        </div>
        <div className={cn("min-w-0 @xl:col-start-2 @xl:row-start-1", !money && "@xl:row-span-2")}>
          <ProjectsCard c={c} />
        </div>
        {money ? (
          <div className="min-w-0 @xl:col-start-2 @xl:row-start-2">
            <MoneyCard money={money} />
          </div>
        ) : null}
        <div className="min-w-0 @xl:col-span-2 @xl:row-start-3 @4xl:col-span-1 @4xl:col-start-3 @4xl:row-span-2 @4xl:row-start-1">
          <ActivityCard c={c} />
        </div>
      </div>
      <div className="mt-4 flex items-center justify-end border-t border-border/70 pt-3">
        <Link href={`/clients/${c.id}`} className={smallButton()}>
          Open Full Page
          <ArrowUpRight aria-hidden strokeWidth={1.7} />
        </Link>
      </div>
    </div>
  );
}
