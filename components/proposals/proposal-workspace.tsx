"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import {
  ArrowLeft,
  ArrowRight,
  Bath,
  BedDouble,
  BedSingle,
  Building2,
  Check,
  ChevronDown,
  CircleAlert,
  CircleCheck,
  CookingPot,
  DoorOpen,
  Eye,
  Hammer,
  HelpCircle,
  House,
  KeyRound,
  LampDesk,
  Mail,
  Layers,
  PaintRoller,
  Pencil,
  Send,
  ShowerHead,
  Sofa,
  Sparkles,
  Store,
  Trees,
  Tv,
  UtensilsCrossed,
  WashingMachine,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { FormProvider, useFieldArray, useForm, useFormContext, useWatch, type Path } from "react-hook-form";
import { toast } from "sonner";
import { createLead, readEnquiry, updateLead } from "@/app/(app)/leads/actions";
import { deleteAgreement, redraftAgreement, refreshStudioDetails, saveAgreement, sendAgreement, startAgreement } from "@/app/(app)/proposals/actions";
import { applyServerErrors, FormError, genericFailure } from "@/components/form/field";
import { Button } from "@/components/ui/button";
import { dangerOutline, Pill } from "@/components/ui/panel";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { leadSources } from "@/lib/leads/pipeline";
import {
  agreementUpdatesFromLead,
  budgetRanges,
  checkForm,
  checkProposal,
  commonRooms,
  emptyLead,
  feeBasisShort,
  sendChecklist,
  type ChecklistItem,
  type ChecklistKey,
  fillFromEnquiry,
  leadProposalPreview,
  noteKeys,
  noteLine,
  projectKinds,
  safeAgreementForm,
  setNoteLine,
  stepAfter,
  stepForLeadField,
  timings,
  toggleRoom,
  workspaceSteps,
  type FinanceFacts,
  type Readiness,
  type WorkspaceStep,
} from "@/lib/leads/workspace";
import { formatMoney, moneyInputValue, parseMoney } from "@/lib/pricing/money";
import { suggestFee } from "@/lib/proposals/fees";
import { formFromContent, roomsFromText, type AgreementForm } from "@/lib/proposals/form";
import { isProposalType, proposalTypeLabels, proposalTypes, type AgreementContent, type ProposalSettings, type ProposalType } from "@/lib/proposals/types";
import { cn } from "@/lib/utils";
import { formatAuPhone } from "@/lib/validation/common";
import { enquirySchema, leadSchema, type EnquiryInput, type LeadInput } from "@/lib/validation/leads";
import { agreementFormSchema, sendAgreementSchema, type SendAgreementInput } from "@/lib/validation/proposals";
import { FeeSummary, MoreWording, ScopeSections, WordingField } from "./agreement-builder";
import { AgreementRequests, type AgreementRequestRow, type DayChoice } from "./send-panel";
import { CompactArea, CompactSelect, CompactText, IconTiles, RoomPicker, Segmented, StepCard } from "./workspace-fields";
import { PreviewPaper, PreviewSheet } from "./workspace-preview";

// The New Lead and Proposal workspace. On the left, the lead and its proposal in four steps: Client, Project,
// Proposal and Send. On the right, the agreement exactly as the client will read it, following every change.
// The same screen adds a new lead, writes the proposal for an existing one, and edits a draft proposal later.
// Saving uses the same actions as everywhere else, so the lead and proposal records and their pages are the same.

export type WorkspaceAgreement = {
  id: string;
  initial: AgreementForm;
  base: AgreementContent;
  send: {
    defaults: { name: string; email: string; days: string };
    days: DayChoice[];
  };
  requests: AgreementRequestRow[];
  canDelete: boolean;
  // Where deleting the draft goes back to.
  projectId: string | null;
};

export type WorkspaceProps = {
  title: string;
  meta?: ReactNode;
  actions?: ReactNode;
  helpHref: string | null;
  lead: { id: string; values: LeadInput } | null;
  agreement: WorkspaceAgreement | null;
  settings: ProposalSettings;
  finance: FinanceFacts;
  readiness: Readiness;
  initialStep: WorkspaceStep;
  // A received email the new lead is being made from. The server reads it and fills the details in.
  fromEmail?: FromEmail | null;
};

export type FromEmail = { id: string; threadId: string; subject: string; sender: string; receivedAt: string };

const typeTitle = (t: ProposalType) => proposalTypeLabels[t];
const fixMessage = "Some details need fixing. Check the fields marked in red.";

// The latest value, once typing has paused, so the preview is not redrawn on every key.
function useSettled<T>(value: T, ms = 250): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled((prev) => (JSON.stringify(prev) === JSON.stringify(value) ? prev : value)), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

// A soft highlight on a field just filled from the enquiry, until the designer changes it.
function Filled({ on, onEdit, wide, children }: { on: boolean; onEdit: () => void; wide?: boolean; children: ReactNode }) {
  return (
    <div onInput={on ? onEdit : undefined} className={cn("rounded-md transition-colors duration-500", wide && "sm:col-span-2", on && "-m-1.5 bg-brand/[0.07] p-1.5 ring-1 ring-brand/20")}>
      {children}
    </div>
  );
}

function SectionTitle({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
      <h2 className="text-[1.1rem] leading-tight">{title}</h2>
      {children}
    </div>
  );
}

const kindIcons: Record<string, LucideIcon> = { "New Build": Building2, Renovation: Hammer, "Furnishing a Home": Sofa, "Investment Property": KeyRound, Commercial: Store };
const roomIcons: Record<string, LucideIcon> = {
  "living room": Sofa,
  "dining room": UtensilsCrossed,
  kitchen: CookingPot,
  "main bedroom": BedDouble,
  bedroom: BedSingle,
  bathroom: Bath,
  ensuite: ShowerHead,
  study: LampDesk,
  laundry: WashingMachine,
  entry: DoorOpen,
  "media room": Tv,
  "outdoor area": Trees,
};
const roomIcon = (room: string): LucideIcon => roomIcons[room.toLowerCase()] ?? House;

// What each kind of proposal covers, said in a few words for its tile.
const typeBlurbs: Record<ProposalType, { text: string; icon: LucideIcon }> = {
  furniture_styling: { text: "Furniture, Art and Styling", icon: Sofa },
  interiors_finishes: { text: "Finishes, Fixtures and Selections", icon: PaintRoller },
  full_interior_design: { text: "Finishes and Furniture Together", icon: Layers },
};

// ----- Step 1 and 2 for a lead -----

function EnquiryBox({ onFill }: { onFill: (draft: Parameters<typeof fillFromEnquiry>[1]) => void }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const panel = useId();
  const enquiry = useForm<EnquiryInput>({ resolver: zodResolver(enquirySchema), mode: "onTouched", defaultValues: { text: "" } });
  const read = enquiry.handleSubmit(async (values) => {
    setError(null);
    const result = await readEnquiry(values).catch(() => null);
    if (!result) return setError(genericFailure);
    if (!result.ok) return "fieldErrors" in result ? applyServerErrors<EnquiryInput>(enquiry.setError, result.fieldErrors) : undefined;
    onFill(result.draft);
    enquiry.reset({ text: "" });
    setOpen(false);
  });
  return (
    <section aria-label="Read an enquiry" className="mb-5 rounded-lg bg-background/60 ring-1 ring-foreground/[0.07]">
      <button type="button" aria-expanded={open} aria-controls={panel} onClick={() => setOpen(!open)} className="flex h-10 w-full items-center justify-between gap-3 px-3 text-left">
        <span className="flex min-w-0 items-center gap-2.5">
          <Sparkles aria-hidden className="size-4 shrink-0 text-plum" strokeWidth={1.8} />
          <span className="text-sm font-medium">Paste an Enquiry</span>
          <span className="hidden truncate text-[13px] text-muted-foreground sm:inline">Fill the details from an email or website form</span>
        </span>
        <ChevronDown aria-hidden className={cn("size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
      </button>
      {open ? (
        <div id={panel} className="border-t border-border/70 p-3">
          <FormProvider {...enquiry}>
            <form onSubmit={read} noValidate aria-label="Paste an enquiry" className="grid gap-3">
              <CompactArea<EnquiryInput> name="text" label="Enquiry Text" rows={4} placeholder="Paste the email or website form here" />
              <FormError message={error} />
              <div className="flex flex-wrap items-center gap-3">
                <Button type="submit" variant="outline" disabled={enquiry.formState.isSubmitting}>
                  {enquiry.formState.isSubmitting ? "Reading" : "Fill From Enquiry"}
                </Button>
                <p className="text-[13px] text-muted-foreground">AI reads it. Check what it fills in.</p>
              </div>
            </form>
          </FormProvider>
        </div>
      ) : null}
    </section>
  );
}

// The email a new lead is being made from. Its details are read on the server as soon as the page opens.
function FromEmailCard({ email, state, onRetry }: { email: FromEmail; state: "reading" | "filled" | "failed"; onRetry: () => void }) {
  return (
    <section aria-label="Made from an email" data-guide="leads.fromemail" className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg bg-background/60 px-3 py-2.5 ring-1 ring-foreground/[0.07]">
      <span className="flex min-w-0 flex-1 items-center gap-2.5">
        <Mail aria-hidden className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.8} />
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium">From an Email: {email.subject}</span>
          <span className="block truncate text-[13px] text-muted-foreground">
            {email.sender}.{" "}
            {state === "reading" ? "Reading the email and filling in the details." : state === "filled" ? "Details filled in from the email. Check them." : "The email could not be read. Fill the details in yourself, or try again."}
          </span>
        </span>
      </span>
      <span className="flex items-center gap-3 text-[13px]">
        {state === "failed" ? (
          <button type="button" onClick={onRetry} className="font-medium underline underline-offset-4">
            Try Again
          </button>
        ) : null}
        <Link href={`/inbox/email?view=all&thread=${email.threadId}`} className="text-muted-foreground underline underline-offset-4 hover:text-foreground">
          Open the Email
        </Link>
      </span>
    </section>
  );
}

const sourceOptions = leadSources.map((s) => ({ value: s.value, label: s.label }));

function LeadClientFields({ filled, unmark }: { filled: Set<string>; unmark: (name: string) => void }) {
  const f = (name: keyof LeadInput) => ({ on: filled.has(name), onEdit: () => unmark(name) });
  return (
    <div className="grid gap-x-4 gap-y-5 sm:grid-cols-2">
      <Filled {...f("clientName")}>
        <CompactText<LeadInput> name="clientName" label="Client Name" required maxLength={120} placeholder="A person, a couple or a company" />
      </Filled>
      <Filled {...f("contactName")}>
        <CompactText<LeadInput> name="contactName" label="Contact Name" maxLength={120} placeholder="If you talk to someone else" />
      </Filled>
      <Filled {...f("email")}>
        <CompactText<LeadInput> name="email" label="Email Address" type="email" inputMode="email" autoCapitalize="none" spellCheck={false} maxLength={254} placeholder="name@example.com" />
      </Filled>
      <Filled {...f("phone")}>
        <CompactText<LeadInput> name="phone" label="Mobile" type="tel" inputMode="tel" maxLength={20} phone placeholder="0412 345 678" />
      </Filled>
      <Filled {...f("siteAddress")}>
        <CompactText<LeadInput> name="siteAddress" label="Suburb or Address" maxLength={300} placeholder="Where the work is" />
      </Filled>
      <Filled {...f("source")}>
        <CompactSelect<LeadInput> name="source" label="How They Found You" options={sourceOptions} />
      </Filled>
    </div>
  );
}

function LeadProjectFields({ filled, unmark }: { filled: Set<string>; unmark: (name: string) => void }) {
  const { control, setValue, getValues } = useFormContext<LeadInput>();
  const [rooms, notes] = useWatch({ control, name: ["rooms", "notes"] });
  const f = (name: keyof LeadInput) => ({ on: filled.has(name), onEdit: () => unmark(name) });
  const set = (name: "rooms" | "notes" | "budget", value: string) => setValue(name, value, { shouldDirty: true, shouldValidate: true });
  const answer = (key: string, value: string) => set("notes", setNoteLine(getValues("notes"), key, noteLine(getValues("notes"), key) === value ? null : value));
  const kind = noteLine(notes ?? "", noteKeys.kind);
  const range = noteLine(notes ?? "", noteKeys.budget);
  const timing = noteLine(notes ?? "", noteKeys.timing);
  return (
    <div className="grid gap-4">
      <StepCard title="The Project">
        <IconTiles label="Project Type" options={projectKinds.map((k) => ({ value: k, icon: kindIcons[k] }))} value={kind} onChange={(k) => answer(noteKeys.kind, k)} />
        <RoomPicker rooms={roomsFromText(rooms ?? "")} common={commonRooms} iconFor={roomIcon} onToggle={(r) => set("rooms", toggleRoom(getValues("rooms"), r))} />
        <Filled {...f("notes")}>
          <CompactArea<LeadInput> name="notes" label="Notes" rows={4} maxLength={6000} placeholder="What they want and anything from the first call. The scope is drafted from these." />
        </Filled>
      </StepCard>
      <StepCard title="Budget and Timing">
        <div className="grid items-end gap-x-4 gap-y-5 sm:grid-cols-[minmax(0,1fr)_9.5rem]">
          <Segmented
            label="Budget Range"
            options={budgetRanges.map((b) => ({ value: b.label, short: b.short, title: b.label }))}
            value={range}
            onChange={(label) => {
              const picking = range !== label;
              answer(noteKeys.budget, label);
              const band = budgetRanges.find((b) => b.label === label);
              if (picking && band) set("budget", moneyInputValue(band.estimateCents));
            }}
          />
          <Filled {...f("budget")}>
            <CompactText<LeadInput> name="budget" label="Estimate" inputMode="decimal" maxLength={20} before="$" placeholder="Including GST" />
          </Filled>
        </div>
        <Segmented label="Timing" options={timings.map((t) => ({ value: t.label, short: t.short, title: t.label }))} value={timing} onChange={(t) => answer(noteKeys.timing, t)} />
      </StepCard>
    </div>
  );
}

// ----- Step 1 and 2 for a proposal written for a project, which has no lead -----

function AgreementClientFields() {
  return (
    <div className="grid gap-x-4 gap-y-5 sm:grid-cols-2">
      <CompactText<AgreementForm> name="client.name" label="Client Name" required maxLength={160} placeholder="A person, a couple or a company" />
      <CompactText<AgreementForm> name="client.attention" label="Contact Name" maxLength={160} placeholder="The person to address" />
      <CompactText<AgreementForm> name="client.email" label="Email Address" type="email" inputMode="email" autoCapitalize="none" spellCheck={false} maxLength={254} placeholder="name@example.com" />
      <CompactText<AgreementForm> name="client.phone" label="Mobile" type="tel" inputMode="tel" maxLength={20} phone placeholder="0412 345 678" />
      <CompactText<AgreementForm> name="siteAddress" label="Suburb or Address" maxLength={300} placeholder="Where the work is" className="sm:col-span-2" />
    </div>
  );
}

function AgreementProjectFields() {
  const { control, setValue, getValues } = useFormContext<AgreementForm>();
  const rooms = useWatch({ control, name: "rooms" });
  return (
    <div className="grid gap-4">
      <StepCard title="The Project">
        <RoomPicker rooms={roomsFromText(rooms ?? "")} common={commonRooms} iconFor={roomIcon} onToggle={(r) => setValue("rooms", toggleRoom(getValues("rooms"), r), { shouldDirty: true })} />
      </StepCard>
      <StepCard title="Budget">
        <CompactText<AgreementForm> name="budgetAmount" label="Estimate" inputMode="decimal" maxLength={20} before="$" placeholder="Including GST" className="max-w-56" />
      </StepCard>
    </div>
  );
}

// ----- Step 3 -----

function TypeTiles({ value, onChange, feeFor }: { value: ProposalType | ""; onChange: (t: ProposalType) => void; feeFor: (t: ProposalType) => number }) {
  return (
    <div role="radiogroup" aria-label="Proposal Type" className="grid gap-2 sm:grid-cols-3">
      {proposalTypes.map((t) => {
        const on = value === t;
        const fee = feeFor(t);
        const Icon = typeBlurbs[t].icon;
        return (
          <button
            key={t}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={typeTitle(t)}
            onClick={() => onChange(t)}
            className={cn(
              "relative flex min-h-[8.5rem] flex-col items-start gap-2 rounded-xl p-3.5 text-left ring-1 ring-inset transition-colors",
              on ? "bg-sage/[0.07] ring-2 ring-sage" : "bg-card ring-foreground/12 hover:ring-foreground/30",
            )}
          >
            <span className={cn("flex size-8 items-center justify-center rounded-md", on ? "bg-sage/15 text-sage" : "bg-muted text-foreground/70")}>
              <Icon aria-hidden className="size-4" strokeWidth={1.8} />
            </span>
            {on ? <CircleCheck aria-hidden className="absolute right-3 top-3 size-5 text-sage" strokeWidth={2} /> : null}
            <span className="grid gap-0.5">
              <span className="text-[15px] font-medium leading-snug">{typeTitle(t)}</span>
              <span className="text-[13px] leading-snug text-muted-foreground">{typeBlurbs[t].text}</span>
            </span>
            <span className="mt-auto pt-1 text-[13px] text-muted-foreground">{fee > 0 ? `From ${formatMoney(fee)} + GST` : "Fee set when drafted"}</span>
          </button>
        );
      })}
    </div>
  );
}

function ReadinessNotice({ readiness }: { readiness: Readiness }) {
  if (readiness.ready) return null;
  return (
    <div role="note" className="mb-5 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg bg-clay/[0.06] px-3 py-2.5 ring-1 ring-clay/25">
      <CircleAlert aria-hidden className="size-4 shrink-0 text-clay" />
      <p className="min-w-0 flex-1 text-sm text-clay">Proposal Settings need finishing: {readiness.missing.charAt(0).toLowerCase() + readiness.missing.slice(1)}.</p>
      <Link href={readiness.href} className="inline-flex h-8 shrink-0 items-center rounded-md bg-card px-3 text-[13px] font-medium ring-1 ring-inset ring-foreground/12 hover:ring-foreground/30">
        Finish Settings
      </Link>
    </div>
  );
}

// The fee as one figure, with how it was suggested. Edit opens the amounts underneath.
function FeeTile({ amount, note, onEdit, editing }: { amount: string; note: string; onEdit?: () => void; editing?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-xl bg-background/60 px-4 py-3 ring-1 ring-foreground/[0.07]">
      <div className="min-w-0">
        <p className="font-heading text-[1.5rem] leading-tight">{amount}</p>
        <p className="mt-0.5 text-[13px] text-muted-foreground">{note}</p>
      </div>
      {onEdit ? (
        <button type="button" aria-expanded={editing} onClick={onEdit} className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-md px-2 text-sm font-medium underline-offset-4 hover:underline">
          <Pencil aria-hidden className="size-3.5" />
          {editing ? "Done" : "Edit"}
        </button>
      ) : null}
    </div>
  );
}

// ----- Step 4 -----

function Checklist({ items, onFix }: { items: ChecklistItem[]; onFix: (item: ChecklistItem) => void }) {
  const ready = items.filter((i) => i.value).length;
  const groups = ["Client", "Project", "Proposal"] as const;
  return (
    <section aria-label="Ready to send" className="grid gap-3">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-[1.1rem] leading-tight">Ready to Send</h2>
        <p className={cn("text-sm font-medium", ready === items.length ? "text-[var(--success)]" : "text-muted-foreground")}>
          {ready} of {items.length} Ready
        </p>
      </div>
      <div aria-hidden className="h-1.5 overflow-hidden rounded-full bg-foreground/10">
        <div className="h-full rounded-full bg-sage transition-[width] duration-500" style={{ width: `${Math.round((ready / items.length) * 100)}%` }} />
      </div>
      <div className="grid gap-3">
        {groups.map((g) => (
          <div key={g} className="overflow-hidden rounded-lg ring-1 ring-foreground/[0.07]">
            <p className="border-b border-border/60 bg-muted/40 px-3 py-1.5 text-[12px] font-medium text-muted-foreground">{g}</p>
            <ul className="divide-y divide-border/60">
              {items
                .filter((i) => i.group === g)
                .map((i) => (
                  <li key={i.key} className="flex min-h-11 items-center gap-3 bg-card px-3 py-1.5 text-sm">
                    {i.value ? <CircleCheck aria-hidden className="size-4 shrink-0 text-[var(--success)]" /> : <CircleAlert aria-hidden className="size-4 shrink-0 text-clay" />}
                    <span className="w-28 shrink-0 text-muted-foreground">{i.label}</span>
                    {i.value ? (
                      <span className="min-w-0 flex-1 truncate">{i.value}</span>
                    ) : (
                      <>
                        <span className="min-w-0 flex-1 text-clay">Missing</span>
                        <button
                          type="button"
                          onClick={() => onFix(i)}
                          aria-label={`Fix ${i.label}`}
                          className="inline-flex h-8 shrink-0 items-center rounded-md px-3 text-[13px] font-medium ring-1 ring-inset ring-foreground/12 hover:ring-foreground/30"
                        >
                          Fix
                        </button>
                      </>
                    )}
                  </li>
                ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}

// Sends the saved proposal. The button stays off until everything is ready, with the one thing in the way said
// underneath. When it is ready it says who it goes to, with a way to change that and to see it as the client will.
function SendCard({ agreement, blocked, onPreview }: { agreement: WorkspaceAgreement | null; blocked: string | null; onPreview: () => void }) {
  const router = useRouter();
  const [change, setChange] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const form = useForm<SendAgreementInput>({ resolver: zodResolver(sendAgreementSchema), mode: "onTouched", defaultValues: agreement?.send.defaults ?? { name: "", email: "", days: "14" } });
  const [name, email, days] = useWatch({ control: form.control, name: ["name", "email", "days"] });
  const submit = form.handleSubmit(
    async (values) => {
      if (!agreement) return;
      setError(null);
      const result = await sendAgreement(agreement.id, values).catch(() => null);
      if (!result) return setError(genericFailure);
      if (!result.ok) {
        if ("fieldErrors" in result) {
          applyServerErrors<SendAgreementInput>(form.setError, result.fieldErrors);
          setChange(true);
        } else setError(result.formError);
        return;
      }
      toast.success(result.emailed ? "Sent for signature" : "Saved, but the email could not be sent. Use Resend to try again.");
      router.refresh();
    },
    () => setChange(true),
  );
  return (
    <section aria-label="Send to sign" className="grid gap-3 rounded-xl bg-background/60 p-4 ring-1 ring-foreground/[0.07]">
      <h2 className="text-[1.1rem] leading-tight">Send to Sign</h2>
      {agreement?.requests.length ? (
        <div className="overflow-hidden rounded-lg bg-card ring-1 ring-foreground/[0.07] [&_li]:px-3! [&_li]:py-3!">
          <AgreementRequests rows={agreement.requests} days={agreement.send.days} defaultDays={agreement.send.defaults.days} />
        </div>
      ) : null}
      <FormProvider {...form}>
        <form onSubmit={submit} noValidate aria-label="Send for signature" className="grid gap-3">
          {!blocked ? (
            <p className="text-sm leading-relaxed">
              Goes to <span className="font-medium">{name || "the client"}</span> at <span className="font-medium">{email || "their email"}</span>. The private link lasts {days} days.{" "}
              <button type="button" aria-expanded={change} onClick={() => setChange(!change)} className="font-medium underline underline-offset-4">
                {change ? "Done" : "Change"}
              </button>{" "}
              <button type="button" onClick={onPreview} className="inline-flex items-center gap-1 font-medium underline underline-offset-4">
                <Eye aria-hidden className="size-3.5" />
                See It as the Client Will
              </button>
            </p>
          ) : null}
          <div className={cn("grid gap-x-4 gap-y-5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_8.5rem]", !(change && !blocked) && "hidden")}>
            <CompactText<SendAgreementInput> name="name" label="Who Signs" maxLength={120} />
            <CompactText<SendAgreementInput> name="email" label="Their Email" type="email" inputMode="email" autoCapitalize="none" spellCheck={false} maxLength={254} />
            <CompactSelect<SendAgreementInput> name="days" label="Link Expires After" options={agreement?.send.days ?? []} />
          </div>
          <div className="grid justify-items-start gap-1.5">
            <Button type="submit" disabled={Boolean(blocked) || form.formState.isSubmitting}>
              <Send aria-hidden className="size-4" />
              {form.formState.isSubmitting ? "Sending" : "Send to Sign"}
            </Button>
            {blocked ? (
              <p className="flex items-start gap-1.5 text-[13px] text-clay">
                <CircleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0" />
                {blocked}
              </p>
            ) : (
              <p className="text-[13px] text-muted-foreground">They read it on any device and sign with their name. No account needed.</p>
            )}
            <FormError message={error} />
          </div>
        </form>
      </FormProvider>
    </section>
  );
}

// ----- The workspace -----

export function ProposalWorkspace({ title, meta, actions, helpHref, lead, agreement, settings, finance, readiness, initialStep, fromEmail = null }: WorkspaceProps) {
  const router = useRouter();
  const [step, setStepState] = useState<WorkspaceStep>(initialStep);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState<null | "save" | "finish" | "draft" | "redraft" | "studio" | "delete">(null);
  const [filled, setFilled] = useState<Set<string>>(new Set());
  const [redraftNotes, setRedraftNotes] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [editFee, setEditFee] = useState(false);
  const top = useRef<HTMLDivElement | null>(null);
  const tabsId = useId();

  // The lead's details are on the left whenever there is a lead, or one is being added. A proposal written for a
  // project has no lead, so its own client details are shown instead.
  const leadMode = !agreement || Boolean(lead);
  const leadForm = useForm<LeadInput>({
    resolver: zodResolver(leadSchema),
    mode: "onTouched",
    defaultValues: lead ? { ...lead.values, phone: formatAuPhone(lead.values.phone) } : emptyLead,
  });
  const [fallback] = useState<AgreementForm>(
    () =>
      agreement?.initial ??
      formFromContent(
        leadProposalPreview({
          settings,
          finance,
          lead: emptyLead,
          type: "furniture_styling",
        }).content,
        "furniture_styling",
      ),
  );
  const agreementForm = useForm<AgreementForm>({
    resolver: zodResolver(agreementFormSchema),
    mode: "onTouched",
    defaultValues: {
      ...fallback,
      client: {
        ...fallback.client,
        phone: formatAuPhone(fallback.client.phone),
      },
    },
  });
  // One list of terms, shared by the quick choices and the full list, so both always agree.
  const clauseArray = useFieldArray({
    control: agreementForm.control,
    name: "clauses",
  });

  const leadValues = useWatch({ control: leadForm.control }) as LeadInput;
  const agreementValues = useWatch({
    control: agreementForm.control,
  }) as AgreementForm;
  const leadDirty = leadForm.formState.isDirty;
  const agreementDirty = agreementForm.formState.isDirty;
  const dirty = (leadMode && leadDirty) || (Boolean(agreement) && agreementDirty);

  // Once a proposal is started, a change to the lead's details is copied into the proposal, so the preview follows.
  useEffect(() => {
    if (!agreement || !lead) return;
    let prev = { ...leadForm.getValues() };
    return leadForm.subscribe({
      formState: { values: true },
      callback: ({ values }) => {
        const next = { ...values };
        const updates = agreementUpdatesFromLead(prev, next, {
          clientAddress: agreementForm.getValues("client.address"),
          siteAddress: agreementForm.getValues("siteAddress"),
        });
        for (const [path, value] of updates) agreementForm.setValue(path, value, { shouldDirty: true });
        prev = next;
      },
    });
  }, [agreement, lead, leadForm, agreementForm]);

  // Warn before leaving with unsaved changes.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const closePreview = useCallback(() => setPreviewOpen(false), []);

  const setStep = useCallback((next: WorkspaceStep) => {
    setStepState(next);
    setFormError(null);
    const url = new URL(window.location.href);
    url.searchParams.set("step", next);
    window.history.replaceState(window.history.state, "", url);
    const el = top.current;
    if (el && el.getBoundingClientRect().top < 0) el.scrollIntoView({ block: "start" });
  }, []);

  // ----- What the preview shows -----
  const leadType: ProposalType | "" = isProposalType(leadValues.proposalType) ? leadValues.proposalType : "";
  const type: ProposalType | "" = agreement ? agreementValues.type : leadType;
  const settledLead = useSettled(leadValues);
  const settledAgreement = useSettled(agreementValues);
  const check = useMemo(() => {
    if (agreement) return checkForm(safeAgreementForm(settledAgreement, agreement.base, agreement.initial), agreement.base);
    const t = isProposalType(settledLead.proposalType) ? settledLead.proposalType : "furniture_styling";
    return checkProposal(
      leadProposalPreview({
        settings,
        finance,
        lead: { ...emptyLead, ...settledLead },
        type: t,
      }).content,
      t,
    );
  }, [agreement, settledAgreement, settledLead, settings, finance]);

  // The fee the studio's fee rules suggest, for each type, from the rooms and budget as they are now.
  const roomCount = roomsFromText((agreement ? agreementValues.rooms : leadValues.rooms) ?? "").length;
  const budgetText = (agreement ? agreementValues.budgetAmount : leadValues.budget) ?? "";
  const budgetCents = budgetText.trim() ? parseMoney(budgetText) : null;
  const feeFor = useCallback((t: ProposalType) => suggestFee({ rules: settings.feeRules, type: t, roomCount, budgetCents }), [settings.feeRules, roomCount, budgetCents]);
  const suggestion = feeFor(type || "furniture_styling");

  // ----- Saving -----

  // Checks and saves whatever has changed: the lead, then the proposal. Opens the step with any problem.
  const saveAll = async (): Promise<{
    leadId: string | null;
    created: boolean;
  } | null> => {
    setFormError(null);
    if (leadMode && !(await leadForm.trigger())) {
      const first = Object.keys(leadForm.formState.errors)[0];
      if (first) setStep(stepForLeadField(first));
      setFormError(fixMessage);
      return null;
    }
    if (agreement && !(await agreementForm.trigger())) {
      const errors = agreementForm.formState.errors;
      setStep(!lead && (errors.client || errors.siteAddress) ? "client" : !lead && (errors.rooms || errors.budgetAmount) ? "project" : "proposal");
      setFormError(fixMessage);
      return null;
    }
    let leadId = lead?.id ?? null;
    let created = false;
    if (leadMode && (!leadId || leadForm.formState.isDirty)) {
      const values = leadForm.getValues();
      const result = await (leadId ? updateLead(leadId, values) : createLead(values, { fromEmail: fromEmail?.id ?? null })).catch(() => null);
      if (!result) {
        setFormError(genericFailure);
        return null;
      }
      if (!result.ok) {
        if ("fieldErrors" in result) {
          applyServerErrors<LeadInput>(leadForm.setError, result.fieldErrors);
          const first = Object.keys(result.fieldErrors)[0];
          if (first) setStep(stepForLeadField(first));
          setFormError(fixMessage);
        } else setFormError(result.formError);
        return null;
      }
      if (!leadId && "id" in result && typeof result.id === "string") {
        leadId = result.id;
        created = true;
      }
      leadForm.reset(values);
    }
    if (agreement && agreementForm.formState.isDirty) {
      const values = agreementForm.getValues();
      const result = await saveAgreement(agreement.id, values).catch(() => null);
      if (!result) {
        setFormError(genericFailure);
        return null;
      }
      if (!result.ok) {
        if ("fieldErrors" in result) applyServerErrors<AgreementForm>(agreementForm.setError, result.fieldErrors);
        setFormError("formError" in result ? result.formError : fixMessage);
        return null;
      }
      agreementForm.reset(values);
    }
    return { leadId, created };
  };

  const save = async () => {
    setBusy("save");
    const done = await saveAll();
    setBusy(null);
    if (!done) return;
    if (done.created && done.leadId) {
      toast.success("Lead added");
      router.replace(`/leads/${done.leadId}/proposal?step=${step}`);
      return;
    }
    toast.success(agreement ? "Proposal saved" : "Lead saved");
    router.refresh();
  };

  const finishLater = async () => {
    setBusy("finish");
    const done = await saveAll();
    setBusy(null);
    if (!done) return;
    toast.success(done.created ? "Lead added" : "Saved");
    router.push(done.leadId ? `/leads/${done.leadId}` : agreement?.projectId ? `/projects/${agreement.projectId}/proposal` : "/leads");
  };

  // Starts the proposal through the usual path: the lead is saved, then the proposal is written from the studio's
  // standard wording with the scope drafted from the notes.
  const draftScope = async () => {
    if (!leadType) return setFormError("Choose the kind of proposal first.");
    setBusy("draft");
    const done = await saveAll();
    if (!done?.leadId) return setBusy(null);
    const result = await startAgreement({ leadId: done.leadId }, { type: leadType, notes: "" }).catch(() => null);
    if (!result?.ok) {
      setBusy(null);
      setFormError(result && "formError" in result ? result.formError : genericFailure);
      // The lead was added on the way, so carry on from its own address rather than adding it twice.
      if (done.created) router.replace(`/leads/${done.leadId}/proposal?step=proposal`);
      return;
    }
    toast.success(result.drafted ? "Scope drafted. Read it through and edit anything." : "Proposal started from your standard wording.");
    router.push(`/proposals/${result.id}?step=proposal`);
  };

  const redraft = async () => {
    if (!agreement) return;
    setBusy("redraft");
    const done = await saveAll();
    if (!done) return setBusy(null);
    const result = await redraftAgreement(agreement.id, {
      notes: redraftNotes,
    }).catch(() => null);
    setBusy(null);
    if (!result) return setFormError(genericFailure);
    if (!result.ok) return setFormError("formError" in result ? result.formError : genericFailure);
    toast.success("Scope drafted again. Read it through.");
    router.refresh();
  };

  const refreshStudio = async () => {
    if (!agreement) return;
    setBusy("studio");
    const result = await refreshStudioDetails(agreement.id).catch(() => null);
    setBusy(null);
    if (!result?.ok) return setFormError(result && "formError" in result ? result.formError : genericFailure);
    toast.success("Studio details updated from Proposal Settings");
    router.refresh();
  };

  const removeDraft = async () => {
    if (!agreement) return;
    setBusy("delete");
    const result = await deleteAgreement(agreement.id).catch(() => null);
    setBusy(null);
    if (!result?.ok) return setFormError(result && "formError" in result ? result.formError : genericFailure);
    toast.success("Draft deleted");
    router.push(result.leadId ? `/leads/${result.leadId}` : result.projectId ? `/projects/${result.projectId}/proposal` : "/leads");
  };

  const chooseType = (t: ProposalType) => {
    if (leadMode) leadForm.setValue("proposalType", t, { shouldDirty: true });
    if (agreement) agreementForm.setValue("type", t, { shouldDirty: true });
  };

  const applyStandardWording = () => {
    if (!agreement || !type) return;
    const t = settings.types[type];
    agreementForm.setValue("serviceName", t.serviceName, { shouldDirty: true });
    agreementForm.setValue("scopeIntro", t.scopeIntro, { shouldDirty: true });
    agreementForm.setValue(
      "scope",
      t.scope.map((s) => ({ ...s })),
      { shouldDirty: true },
    );
    agreementForm.setValue("deliverables", t.deliverables, {
      shouldDirty: true,
    });
    agreementForm.setValue("budgetLabel", t.budgetLabel, { shouldDirty: true });
    agreementForm.setValue("budgetText", t.budgetText, { shouldDirty: true });
    toast.success(`Standard ${typeTitle(type)} wording added. Save to keep it.`);
  };

  const onFill = (draft: Parameters<typeof fillFromEnquiry>[1]) => {
    const { values, filled: keys } = fillFromEnquiry(leadForm.getValues(), draft);
    for (const key of keys)
      leadForm.setValue(key as Path<LeadInput>, values[key], {
        shouldDirty: true,
        shouldValidate: true,
      });
    setFilled(new Set(keys));
    toast.success(keys.length ? "Filled from the enquiry. Check the details." : "Nothing new found in the enquiry.");
  };
  // A lead made from an email: the server reads that email once, as the page opens, and fills the details in.
  const [emailState, setEmailState] = useState<"reading" | "filled" | "failed">("reading");
  const fillRef = useRef(onFill);
  useEffect(() => {
    fillRef.current = onFill;
  });
  const readEmail = useCallback(async (again = false) => {
    if (!fromEmail) return;
    if (again) setEmailState("reading");
    const result = await readEnquiry({ emailId: fromEmail.id }).catch(() => null);
    if (!result?.ok) return setEmailState("failed");
    fillRef.current(result.draft);
    setEmailState("filled");
  }, [fromEmail]);
  const emailRead = useRef(false);
  useEffect(() => {
    if (!fromEmail || lead || emailRead.current) return;
    emailRead.current = true;
    void readEmail();
  }, [fromEmail, lead, readEmail]);

  const unmark = (name: string) =>
    setFilled((prev) => {
      if (!prev.has(name)) return prev;
      const next = new Set(prev);
      next.delete(name);
      return next;
    });

  // ----- Steps -----

  const done: Record<WorkspaceStep, boolean> = {
    client: leadMode ? (leadValues.clientName ?? "").trim().length >= 2 : (agreementValues.client?.name ?? "").trim().length >= 2,
    project: roomCount > 0 || Boolean(budgetCents) || Boolean(leadMode && (leadValues.notes ?? "").trim()),
    proposal: Boolean(agreement),
    send: false,
  };
  const current = workspaceSteps.find((s) => s.key === step)!;
  const index = workspaceSteps.indexOf(current);
  const saveLabel = agreement ? "Save Proposal" : "Save Lead";

  const leadFormLabel = lead ? "Lead details" : "New lead";
  const submitSave = (e: React.FormEvent) => {
    e.preventDefault();
    void save();
  };

  // Opens the step with a missing item and puts the cursor where it is filled in.
  const fix = (item: ChecklistItem) => {
    setStep(item.step);
    if (item.key === "fee") setEditFee(true);
    const selector: Record<ChecklistKey, string> = {
      clientName: agreement && !lead ? '[name="client.name"]' : '[name="clientName"]',
      email: agreement && !lead ? '[name="client.email"]' : '[name="email"]',
      site: '[name="siteAddress"]',
      rooms: "[data-room-input]",
      type: '[role="radiogroup"][aria-label="Proposal Type"] [role="radio"]',
      fee: '[name="feeExGst"]',
      scope: agreement ? '[name^="scope."]' : "[data-draft-scope]",
    };
    window.setTimeout(() => {
      const el = document.querySelector<HTMLElement>(selector[item.key]);
      el?.scrollIntoView({ block: "center" });
      el?.focus();
    }, 60);
  };

  let body: ReactNode;
  if (step === "client") {
    body = leadMode ? (
      <>
        {!agreement && fromEmail && !lead ? <FromEmailCard email={fromEmail} state={emailState} onRetry={() => void readEmail(true)} /> : !agreement ? <EnquiryBox onFill={onFill} /> : null}
        <FormProvider {...leadForm}>
          <form onSubmit={submitSave} noValidate aria-label={leadFormLabel}>
            <LeadClientFields filled={filled} unmark={unmark} />
          </form>
        </FormProvider>
      </>
    ) : (
      <FormProvider {...agreementForm}>
        <form onSubmit={submitSave} noValidate aria-label="Client details">
          <AgreementClientFields />
        </form>
      </FormProvider>
    );
  } else if (step === "project") {
    body = leadMode ? (
      <FormProvider {...leadForm}>
        <form onSubmit={submitSave} noValidate aria-label={leadFormLabel}>
          <LeadProjectFields filled={filled} unmark={unmark} />
        </form>
      </FormProvider>
    ) : (
      <FormProvider {...agreementForm}>
        <form onSubmit={submitSave} noValidate aria-label="Project details">
          <AgreementProjectFields />
        </form>
      </FormProvider>
    );
  } else if (step === "proposal") {
    const feeNow = agreement ? (parseMoney(agreementValues.feeExGst) ?? 0) : suggestion.cents;
    const feeNote = agreement && feeNow !== suggestion.cents ? `Set by you. ${feeBasisShort(suggestion.basis)} would be ${formatMoney(suggestion.cents)}` : feeBasisShort(suggestion.basis);
    const draftLine = busy === "draft" || busy === "redraft" ? "Drafting from your notes. This can take up to a minute." : null;
    body = (
      <div className="grid gap-6">
        <ReadinessNotice readiness={readiness} />
        <section aria-label="Proposal type" className="-mt-1">
          <SectionTitle title="Proposal Type">
            {agreement && type ? (
              <button type="button" className="text-[13px] text-muted-foreground underline underline-offset-4 hover:text-foreground" onClick={applyStandardWording}>
                Use the Standard Wording
              </button>
            ) : null}
          </SectionTitle>
          <TypeTiles value={type} onChange={chooseType} feeFor={(t) => feeFor(t).cents} />
        </section>
        {agreement ? (
          <FormProvider {...agreementForm}>
            <form onSubmit={submitSave} noValidate aria-label="Edit proposal" className="grid gap-6">
              <section aria-label="Design fee">
                <SectionTitle title="Design Fee" />
                <FeeTile amount={feeNow ? `${formatMoney(feeNow)} + GST` : "Not set"} note={feeNote} editing={editFee} onEdit={() => setEditFee(!editFee)} />
                <div className={cn("mt-4 grid gap-4", !editFee && "hidden")}>
                  <div className="grid gap-x-4 gap-y-5 sm:grid-cols-3">
                    <CompactText<AgreementForm> name="feeExGst" label="Design Fee Before GST (AUD)" inputMode="decimal" maxLength={20} before="$" />
                    <CompactText<AgreementForm> name="depositPercent" label="Deposit on Signing (%)" inputMode="decimal" maxLength={6} />
                    <CompactText<AgreementForm> name="balanceBusinessDays" label="Balance Due (Business Days)" inputMode="numeric" maxLength={3} />
                  </div>
                  {moneyInputValue(suggestion.cents) !== agreementValues.feeExGst ? (
                    <div>
                      <button
                        type="button"
                        className="text-sm underline underline-offset-4"
                        onClick={() => agreementForm.setValue("feeExGst", moneyInputValue(suggestion.cents), { shouldDirty: true, shouldValidate: true })}
                      >
                        Use the Suggested Fee of {formatMoney(suggestion.cents)}
                      </button>
                    </div>
                  ) : null}
                  <FeeSummary base={agreement.base} />
                </div>
              </section>
              <section aria-label="Scope of services">
                <SectionTitle title="Scope of Services" />
                <div className="mb-5 grid gap-2">
                  <Textarea
                    value={redraftNotes}
                    onChange={(e) => setRedraftNotes(e.target.value)}
                    rows={1}
                    aria-label="Anything to add for the draft"
                    placeholder="Anything to add, such as the outdoor area"
                    className="min-h-10 bg-card"
                    maxLength={4000}
                  />
                  <div className="grid justify-items-start gap-1.5">
                    <Button type="button" variant="outline" disabled={busy !== null} onClick={redraft}>
                      <Sparkles aria-hidden className="size-4" />
                      {busy === "redraft" ? "Drafting" : "Draft Scope Again"}
                    </Button>
                    <p role="status" className="text-[13px] text-muted-foreground">
                      {draftLine ?? "AI redrafts the summary, scope and deliverables from your notes. Your terms stay as they are."}
                    </p>
                  </div>
                </div>
                <div className="grid gap-3">
                  <WordingField name="scopeIntro" label="Introduction" rows={3} />
                  <ScopeSections />
                </div>
              </section>
              <section aria-label="More of the proposal">
                <SectionTitle title="More of the Proposal" />
                <MoreWording clauses={clauseArray} />
              </section>
            </form>
          </FormProvider>
        ) : (
          <>
            <section aria-label="Design fee">
              <SectionTitle title="Design Fee" />
              <FeeTile amount={`${formatMoney(suggestion.cents)} + GST`} note={`${feeBasisShort(suggestion.basis)}. You can change it once drafted`} />
            </section>
            <section aria-label="Scope of services">
              <SectionTitle title="Scope of Services" />
              <div className="grid justify-items-start gap-1.5">
                <Button type="button" disabled={busy !== null} onClick={draftScope} data-draft-scope>
                  <Sparkles aria-hidden className="size-4" />
                  {busy === "draft" ? "Drafting" : "Draft Scope"}
                </Button>
                <p role="status" className="text-[13px] text-muted-foreground">
                  {draftLine ?? `Saves the lead and drafts the scope from your notes. Until then, the preview shows your standard ${typeTitle(type || "furniture_styling")} wording.`}
                </p>
              </div>
            </section>
          </>
        )}
      </div>
    );
  } else {
    const rooms = roomsFromText((agreement ? agreementValues.rooms : leadValues.rooms) ?? "");
    const items = sendChecklist({
      clientName: (agreement ? agreementValues.client?.name : leadValues.clientName) ?? "",
      email: (agreement ? agreementValues.client?.email : leadValues.email) ?? "",
      site: (agreement ? agreementValues.siteAddress : leadValues.siteAddress) ?? "",
      rooms,
      typeLabel: type ? typeTitle(type) : null,
      feeCents: agreement ? (parseMoney(agreementValues.feeExGst) ?? 0) : null,
      scopeSections: agreement ? check.content.scope.filter((x) => x.heading.trim() || x.body.trim()).length : null,
    });
    const firstMissing = items.find((i) => !i.value);
    const blocked = !agreement
      ? "Draft the scope in the Proposal step first."
      : firstMissing
        ? `Add the ${firstMissing.label.toLowerCase()} first.`
        : check.missing.length
          ? `Fill in ${check.missing[0]} first.`
          : check.unknown.length
            ? `Check the placeholder {${check.unknown[0]}}. It is not one the proposal knows.`
            : dirty
              ? "Save your changes first."
              : null;
    body = (
      <div className="grid gap-6">
        <Checklist items={items} onFix={fix} />
        <SendCard key={agreement?.id ?? "none"} agreement={agreement} blocked={blocked} onPreview={() => setPreviewOpen(true)} />
        {agreement ? (
          <p className="flex flex-wrap items-center justify-between gap-x-3 text-[13px] text-muted-foreground">
            <span>
              Designer: <span className="text-foreground">{agreement.base.studio.legalName || "Not set yet"}</span>
            </span>
            <button type="button" className="min-h-10 underline underline-offset-4 hover:text-foreground disabled:opacity-50" disabled={busy !== null || dirty} onClick={refreshStudio}>
              {busy === "studio" ? "Updating" : "Refresh From Proposal Settings"}
            </button>
          </p>
        ) : null}
        {agreement?.canDelete ? (
          <section aria-label="Delete draft" className="flex flex-wrap items-center gap-3 border-t border-border/70 pt-5">
            {confirmDelete ? (
              <>
                <p className="text-sm">This draft will be deleted. This cannot be undone.</p>
                <Button type="button" variant="destructive" disabled={busy !== null} onClick={removeDraft}>
                  {busy === "delete" ? "Deleting" : "Confirm Delete"}
                </Button>
                <button type="button" className="min-h-10 px-2 text-sm underline underline-offset-4" onClick={() => setConfirmDelete(false)}>
                  Keep It
                </button>
              </>
            ) : (
              <>
                <button type="button" className={dangerOutline} onClick={() => setConfirmDelete(true)}>
                  Delete This Draft
                </button>
                <p className="text-sm text-muted-foreground">Only a draft never sent can be deleted.</p>
              </>
            )}
          </section>
        ) : null}
      </div>
    );
  }

  return (
    <div ref={top} className="scroll-mt-4">
      <header className="rise mb-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
          <h1 className="truncate text-[1.9rem] leading-tight sm:text-[2.1rem]">{title}</h1>
          {meta ? <div className="text-sm text-muted-foreground">{meta}</div> : null}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {actions}
          <button
            type="button"
            onClick={() => setPreviewOpen(true)}
            className="inline-flex h-10 items-center gap-2 rounded-md bg-card px-4 font-medium ring-1 ring-inset ring-foreground/12 hover:ring-foreground/30 pointer-coarse:h-11 xl:hidden"
          >
            <Eye aria-hidden className="size-4" />
            Preview
          </button>
          {helpHref ? (
            <Link
              href={helpHref}
              className="inline-flex h-10 items-center gap-2 rounded-md px-3 text-muted-foreground ring-1 ring-inset ring-foreground/10 hover:text-foreground hover:ring-foreground/25 pointer-coarse:h-11"
            >
              <HelpCircle aria-hidden className="size-4" strokeWidth={1.7} />
              Help
            </Link>
          ) : null}
        </div>
      </header>

      <div className="rise grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <div className="min-w-0">
          <div role="tablist" aria-label="Steps" className="mb-4 grid grid-cols-4 gap-1 rounded-xl bg-card p-1 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
            {workspaceSteps.map((s, i) => {
              const on = s.key === step;
              return (
                <Tooltip key={s.key}>
                  <TooltipTrigger
                    type="button"
                    role="tab"
                    id={`${tabsId}-${s.key}`}
                    aria-selected={on}
                    aria-controls={`${tabsId}-panel`}
                    onClick={() => setStep(s.key)}
                    className={cn(
                      "flex h-10 min-w-0 items-center justify-center gap-1.5 rounded-lg px-1.5 text-[13px] font-medium transition-colors pointer-coarse:h-11 sm:text-sm",
                      on ? "bg-foreground text-background" : "text-foreground/70 hover:bg-muted hover:text-foreground",
                    )}
                  >
                    {done[s.key] && !on ? (
                      <Check aria-hidden className="size-4 shrink-0 text-[var(--success)]" />
                    ) : (
                      <span aria-hidden className={cn("shrink-0", on ? "text-background/70" : "text-muted-foreground")}>
                        {i + 1}
                      </span>
                    )}
                    <span className="truncate">{s.label}</span>
                  </TooltipTrigger>
                  <TooltipContent>{s.text}</TooltipContent>
                </Tooltip>
              );
            })}
          </div>

          <div id={`${tabsId}-panel`} role="tabpanel" aria-labelledby={`${tabsId}-${step}`} className="rounded-2xl bg-card p-4 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] sm:p-5">
            {body}
          </div>

          <div className="sticky bottom-3 z-10 mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-2xl bg-card/95 px-4 py-3 shadow-[var(--shadow-lift)] ring-1 ring-foreground/10 backdrop-blur">
            <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
              {step === "send" ? (
                <Button type="button" variant="outline" disabled={busy !== null} onClick={finishLater}>
                  {busy === "finish" ? "Saving" : "Save and Finish Later"}
                </Button>
              ) : (
                <Button type="button" variant="outline" disabled={busy !== null || (Boolean(lead || agreement) && !dirty)} onClick={save}>
                  {busy === "save" ? "Saving" : saveLabel}
                </Button>
              )}
              {dirty ? <Pill tone="ochre">Unsaved Changes</Pill> : lead || agreement ? <span className="text-sm text-muted-foreground">All changes saved</span> : null}
            </div>
            <div className="flex items-center gap-2">
              {index > 0 ? (
                <Button type="button" variant="ghost" onClick={() => setStep(stepAfter(step, -1))} aria-label={`Back to ${workspaceSteps[index - 1].label}`}>
                  <ArrowLeft aria-hidden className="size-4" />
                  Back
                </Button>
              ) : null}
              {index < workspaceSteps.length - 1 ? (
                <Button type="button" onClick={() => setStep(stepAfter(step, 1))}>
                  Next: {workspaceSteps[index + 1].label}
                  <ArrowRight aria-hidden className="size-4" />
                </Button>
              ) : null}
            </div>
            <div className="basis-full empty:hidden">
              <FormError message={formError} />
            </div>
          </div>
        </div>

        <aside aria-label="Live preview" className="hidden min-w-0 xl:sticky xl:top-6 xl:flex xl:h-[calc(100dvh-3rem)] xl:flex-col xl:overflow-hidden xl:rounded-2xl xl:bg-muted/50 xl:ring-1 xl:ring-foreground/[0.06]">
          <div className="flex items-center justify-between gap-3 border-b border-border/70 px-4 py-2.5 text-sm">
            <span className="font-medium">Live Preview</span>
            <span className="text-muted-foreground">As the client sees it</span>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 2xl:p-4">
            <PreviewPaper doc={check.doc} />
          </div>
        </aside>
      </div>

      {previewOpen ? <PreviewSheet doc={check.doc} onClose={closePreview} /> : null}
    </div>
  );
}
