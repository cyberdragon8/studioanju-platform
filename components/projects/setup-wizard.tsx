"use client";

import { upload } from "@vercel/blob/client";
import {
  ArrowLeft,
  ArrowRight,
  Bath,
  BedDouble,
  BookOpen,
  Check,
  CookingPot,
  FileUp,
  Handshake,
  House,
  PencilLine,
  Plus,
  Rocket,
  Search,
  Send,
  Sofa,
  Trees,
  UserRound,
  UtensilsCrossed,
  X,
  type LucideIcon,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { createProjectFromSetup, registerSetupDocument, saveSetup } from "@/app/(app)/projects/setup-actions";
import { FormError, genericFailure } from "@/components/form/field";
import { AddressLookup } from "@/components/listings/address-lookup";
import { HelpTip } from "@/components/help-tip";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { TipKey } from "@/lib/help/tips";
import { leadStatusLabels } from "@/lib/leads/pipeline";
import { formatMoney, parseMoney } from "@/lib/pricing/money";
import { proposalTypeLabels, proposalTypes } from "@/lib/proposals/types";
import type { WizardLead } from "@/lib/setup/queries";
import {
  checkStep,
  emptySetup,
  findClientMatch,
  prefillFromLead,
  setupSteps,
  splitBudget,
  stepIndex,
  suggestProjectName,
  wizardRooms,
  type ClientCandidate,
  type SetupData,
  type SetupStep,
  type StepProblems,
} from "@/lib/setup/wizard";
import { cn } from "@/lib/utils";
import { formatAuPhone } from "@/lib/validation/common";
import { budgetRangeLabel, enquiryTimings, timingLabel, type EnquiryTiming } from "@/lib/validation/enquiry";
import { checkUpload } from "@/lib/validation/projects";

export type WizardProps = {
  setupId: string | null;
  initialStep: SetupStep;
  initialData: SetupData;
  leads: WizardLead[];
  clients: ClientCandidate[];
  designers: { id: string; name: string }[];
  isAdmin: boolean;
  canPrice: boolean;
  defaults: { targetMargin: string; gstInclusive: boolean; assignedTo: string | null };
  /** The lead picked before the wizard opened, from a lead's page or the Inbox. */
  presetLeadId: string | null;
};

const roomIcons: Record<(typeof wizardRooms)[number], LucideIcon> = {
  "Living Room": Sofa,
  "Dining Room": UtensilsCrossed,
  Kitchen: CookingPot,
  Bedrooms: BedDouble,
  Bathrooms: Bath,
  Study: BookOpen,
  "Outdoor Areas": Trees,
  "Whole Home": House,
};

const moneyText = (cents: number) => (cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2));
const cleanName = (name: string) => name.replace(/[^\w.\- ]+/g, "").trim().replace(/\s+/g, "-").slice(-120) || "document";
const stepTips: Record<SetupStep, TipKey> = {
  start: "wizard.start",
  client: "wizard.client",
  project: "wizard.project",
  rooms: "wizard.rooms",
  brief: "wizard.brief",
  team: "wizard.team",
  next: "wizard.next",
  review: "wizard.review",
};
const stepIntro: Record<SetupStep, string> = {
  start: "Choose where this project comes from.",
  client: "Who the project is for. Check the details we filled in.",
  project: "Name the project and set the budget.",
  rooms: "Tap each room in the project. Sizes and budgets are optional.",
  brief: "What the client wants, in their words or yours.",
  team: "Who runs the project, and when the client can sign in.",
  next: "What happens when you press Create.",
  review: "Check everything, then create the project.",
};

/** A large choice tile. Pressed tiles carry a tick, never a coloured dot. */
function Tile({ pressed, onClick, icon: Icon, title, text, guide, disabled }: { pressed: boolean; onClick: () => void; icon?: LucideIcon; title: string; text?: ReactNode; guide?: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      disabled={disabled}
      data-guide={guide}
      className={cn(
        "relative flex min-h-24 w-full flex-col items-start gap-2 rounded-2xl bg-card p-4 text-left shadow-[var(--shadow-soft)] ring-1 transition-shadow outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-55 sm:p-5",
        pressed ? "ring-2 ring-foreground" : "ring-foreground/[0.08] hover:ring-foreground/25",
      )}
    >
      {Icon ? (
        <span aria-hidden className="flex size-10 items-center justify-center rounded-full bg-muted text-foreground">
          <Icon className="size-5" strokeWidth={1.6} />
        </span>
      ) : null}
      <span className="pr-7 font-heading text-[1.25rem] leading-tight">{title}</span>
      {text ? <span className="text-sm leading-relaxed text-muted-foreground">{text}</span> : null}
      {pressed ? (
        <span aria-hidden className="absolute right-3 top-3 flex size-6 items-center justify-center rounded-full bg-foreground text-background">
          <Check className="size-3.5" strokeWidth={2.4} />
        </span>
      ) : null}
    </button>
  );
}

function Field({ id, label, error, hint, children }: { id: string; label: string; error?: string; hint?: string; children: ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && !error ? <p className="text-[13px] text-muted-foreground">{hint}</p> : null}
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-[13px] font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function SummaryCard({ title, onChange, children }: { title: string; onChange: () => void; children: ReactNode }) {
  return (
    <section aria-label={title} className="rounded-2xl bg-card p-5 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <h3 className="font-heading text-[1.25rem] leading-tight">{title}</h3>
        <button type="button" onClick={onChange} className="text-sm font-medium underline underline-offset-4">
          Change<span className="sr-only"> {title}</span>
        </button>
      </div>
      <div className="grid gap-1 text-[15px] leading-relaxed">{children}</div>
    </section>
  );
}

const Quiet = ({ children }: { children: ReactNode }) => <span className="text-muted-foreground">{children}</span>;

export function SetupWizard(props: WizardProps) {
  const router = useRouter();
  const uid = useId();
  const [step, setStep] = useState<SetupStep>(props.initialStep);
  const [data, setData] = useState<SetupData>(props.initialData);
  const [visited, setVisited] = useState(() => stepIndex(props.initialStep));
  const [chosenStart, setChosenStart] = useState<"lead" | "document" | "fresh" | null>(props.initialData.start);
  const [leadId, setLeadId] = useState<string | null>(props.initialData.leadId ?? props.presetLeadId);
  const [search, setSearch] = useState("");
  const [problems, setProblems] = useState<StepProblems>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [files, setFiles] = useState<{ file: File; kind: "plan" | "other" }[]>([]);
  const [fileError, setFileError] = useState<string | null>(null);
  const [customRoom, setCustomRoom] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const firstRender = useRef(true);

  const lead = props.leads.find((l) => l.id === leadId) ?? null;
  const fromLead = data.start === "lead" ? (props.leads.find((l) => l.id === data.leadId) ?? null) : null;
  const signedLead = fromLead?.status === "signed";
  const index = stepIndex(step);
  const match = useMemo(() => (data.client.existingId ? null : findClientMatch(props.clients, data.client)), [props.clients, data.client]);
  const existingClient = data.client.existingId ? (props.clients.find((c) => c.id === data.client.existingId) ?? null) : null;
  const inviteEmail = existingClient?.email || data.client.email.trim();
  const budgetCents = parseMoney(data.project.budget);
  const allocated = data.rooms.reduce((sum, r) => sum + (parseMoney(r.budget) ?? 0), 0);

  // Each new step is announced by moving focus to its heading.
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    heading.current?.focus();
  }, [step]);

  const set = <K extends keyof SetupData>(key: K, value: Partial<SetupData[K]>) => setData((d) => ({ ...d, [key]: { ...(d[key] as object), ...value } }) as SetupData);

  // Saves run one after another, so pressing Continue quickly never starts a second setup.
  const savedId = useRef(props.setupId);
  const saves = useRef<Promise<void>>(Promise.resolve());
  const [saving, setSaving] = useState(0);
  const persist = (nextStep: SetupStep, next: SetupData) => {
    setSaving((n) => n + 1);
    saves.current = saves.current.then(async () => {
      const result = await saveSetup(savedId.current, { step: nextStep, data: next }).catch(() => null);
      setSaving((n) => n - 1);
      if (!result) return void toast.error("This step could not be saved. Your answers are still here.");
      if (!result.ok) return setFormError(result.formError);
      if (!savedId.current) {
        savedId.current = result.id;
        // Keeps the address bar on this setup, so a refresh carries on from here.
        window.history.replaceState(null, "", `/projects/new?setup=${result.id}`);
      }
    });
    return saves.current;
  };

  const go = (target: SetupStep) => {
    setProblems({});
    setFormError(null);
    setStep(target);
    setVisited((v) => Math.max(v, stepIndex(target)));
  };

  const onContinue = async (event?: React.FormEvent) => {
    event?.preventDefault();
    setFormError(null);
    let next = data;
    if (step === "start") {
      if (!chosenStart) return setProblems({ start: "Choose how to start" });
      if (chosenStart === "document") return router.push("/projects/new?start=document");
      if (chosenStart === "lead") {
        if (!lead) return setProblems({ lead: "Choose a lead from the list" });
        if (data.leadId !== lead.id) next = prefillFromLead(emptySetup(props.defaults), lead, lead.answers);
      } else if (data.start !== "fresh") next = { ...emptySetup(props.defaults), start: "fresh", client: data.client.existingId ? data.client : emptySetup().client };
    }
    const found = checkStep(step, next);
    if (Object.keys(found).length) return setProblems(found);
    if (step === "client" && !next.project.nameEdited) {
      const name = existingClient ? existingClient.name : next.client.name;
      const suggestion = suggestProjectName({ clientName: name, suburb: next.client.suburb, address: next.project.address });
      if (suggestion) next = { ...next, project: { ...next.project, name: suggestion } };
    }
    if (step === "client" && next.client.phone) next = { ...next, client: { ...next.client, phone: formatAuPhone(next.client.phone) } };
    if (step === "team" && !next.start) next = { ...next, start: "fresh" };
    // A fresh project has no proposal to wait for. It starts when Create is pressed.
    if (step === "team" && next.start === "fresh") next = { ...next, next: "start" };
    if (step === "team" && signedLead) next = { ...next, next: "start" };
    // Sending a proposal first is the recommended way for a lead that has not signed.
    if (step === "team" && next.start === "lead" && !signedLead && !next.next) next = { ...next, next: "proposal" };
    const target = setupSteps[index + 1]?.key;
    if (!target) return;
    setData(next);
    go(target);
    void persist(target, next);
  };

  const onCreate = async () => {
    setBusy("Creating");
    setFormError(null);
    await saves.current;
    if (!savedId.current) {
      setBusy(null);
      return setFormError(genericFailure);
    }
    const result = await createProjectFromSetup(savedId.current, { data }).catch(() => null);
    if (!result) {
      setBusy(null);
      return setFormError(genericFailure);
    }
    if (!result.ok) {
      setBusy(null);
      setFormError(result.formError);
      if ("step" in result && result.step) go(result.step as SetupStep);
      return;
    }
    // Attached files go up once the project exists. A file that fails never undoes the project.
    let failed = 0;
    for (const [i, { file, kind }] of files.entries()) {
      setBusy(`Uploading ${i + 1} of ${files.length}`);
      try {
        const blob = await upload(`${result.uploadPrefix}${cleanName(file.name)}`, file, { access: "private", handleUploadUrl: "/api/uploads", clientPayload: result.projectId, contentType: file.type });
        const saved = await registerSetupDocument({ projectId: result.projectId, kind, pathname: blob.pathname, filename: file.name, contentType: file.type, sizeBytes: file.size });
        if (!saved.ok) failed++;
      } catch {
        failed++;
      }
    }
    if (failed) toast.error(`${failed === 1 ? "One file" : `${failed} files`} could not be uploaded. Add ${failed === 1 ? "it" : "them"} from the project's Documents tab.`);
    toast.success(result.next.startsWith("/projects/") ? `${result.projectName} is set up` : `${result.projectName} is set up. Now write the proposal.`);
    router.push(result.next);
  };

  const addFiles = (list: FileList | null) => {
    setFileError(null);
    const picked = [...(list ?? [])];
    for (const f of picked) {
      const problem = checkUpload(f);
      if (problem) return setFileError(`${f.name}: ${problem}`);
    }
    setFiles((now) => [...now, ...picked.map((file) => ({ file, kind: /plan|floor|layout/i.test(file.name) ? ("plan" as const) : ("other" as const) }))].slice(0, 10));
  };

  const toggleRoom = (name: string) =>
    setData((d) => ({ ...d, rooms: d.rooms.some((r) => r.name === name) ? d.rooms.filter((r) => r.name !== name) : [...d.rooms, { name, length: "", width: "", budget: "" }] }));
  const setRoom = (i: number, value: Partial<SetupData["rooms"][number]>) => setData((d) => ({ ...d, rooms: d.rooms.map((r, j) => (j === i ? { ...r, ...value } : r)) }));
  const splitEvenly = () => {
    const shares = splitBudget(budgetCents, data.rooms.length);
    setData((d) => ({ ...d, rooms: d.rooms.map((r, i) => ({ ...r, budget: shares[i] ? moneyText(shares[i]) : "" })) }));
  };
  const addCustomRoom = () => {
    const name = customRoom.trim().slice(0, 80);
    if (!name || data.rooms.some((r) => r.name.toLowerCase() === name.toLowerCase())) return setCustomRoom("");
    setData((d) => ({ ...d, rooms: [...d.rooms, { name, length: "", width: "", budget: "" }] }));
    setCustomRoom("");
  };

  const shownLeads = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? props.leads.filter((l) => [l.clientName, l.email, l.phone, l.answers.suburb, l.siteAddress].some((v) => (v ?? "").toLowerCase().includes(q))) : props.leads;
  }, [props.leads, search]);

  const field = (name: string) => `${uid}-${name}`;
  const invalid = (name: string) => (problems[name] ? { "aria-invalid": true as const, "aria-describedby": `${field(name)}-error` } : {});

  // ----- The steps -----

  const startStep = (
    <div className="grid gap-6">
      <div role="group" aria-label="Start from" className="grid gap-4 sm:grid-cols-3">
        <Tile guide="wizard.start.lead" icon={Handshake} pressed={chosenStart === "lead"} onClick={() => setChosenStart("lead")} title="A Lead" text={`A website enquiry or a lead you added. ${props.leads.length ? `${props.leads.length} open.` : "None open."}`} />
        <Tile guide="wizard.start.document" icon={FileUp} pressed={chosenStart === "document"} onClick={() => setChosenStart("document")} title="A Document" text="Upload or paste what the client sent. The details are drafted for you." />
        <Tile guide="wizard.start.fresh" icon={PencilLine} pressed={chosenStart === "fresh"} onClick={() => setChosenStart("fresh")} title="Fresh" text="Enter the details yourself." />
      </div>
      {problems.start ? (
        <p role="alert" className="text-sm font-medium text-destructive">
          {problems.start}
        </p>
      ) : null}
      {chosenStart === "document" ? <p className="text-muted-foreground">Continue opens the document import. Nothing is saved until you check the draft.</p> : null}
      {chosenStart === "lead" ? (
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
          <div className="grid gap-3" data-guide="wizard.start.leadList">
            <div className="relative">
              <Search aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input type="search" aria-label="Search leads" placeholder="Search by name, email, phone or suburb" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-10" />
            </div>
            {shownLeads.length ? (
              <ul aria-label="Open leads" className="grid max-h-[28rem] gap-2 overflow-y-auto p-0.5">
                {shownLeads.map((l) => (
                  <li key={l.id}>
                    <button
                      type="button"
                      aria-pressed={leadId === l.id}
                      onClick={() => {
                        setLeadId(l.id);
                        setProblems({});
                      }}
                      className={cn("flex w-full items-start justify-between gap-4 rounded-xl bg-card px-4 py-3 text-left ring-1 outline-none focus-visible:ring-3 focus-visible:ring-ring/50", leadId === l.id ? "ring-2 ring-foreground" : "ring-foreground/[0.08] hover:ring-foreground/25")}
                    >
                      <span className="min-w-0">
                        <span className="block font-medium">{l.clientName}</span>
                        <span className="block truncate text-sm text-muted-foreground">{[l.answers.suburb || l.siteAddress, l.rooms.length ? `${l.rooms.length} ${l.rooms.length === 1 ? "room" : "rooms"}` : null].filter(Boolean).join(", ") || "No details yet"}</span>
                      </span>
                      <span className="shrink-0 text-right text-[13px] text-muted-foreground">
                        <span className="block">{l.origin === "website" ? "Website Enquiry" : "Added by Hand"}</span>
                        <span className="block">
                          {leadStatusLabels[l.status]}, {new Date(l.createdAt).toLocaleDateString("en-AU", { day: "numeric", month: "short" })}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="rounded-xl px-4 py-6 text-muted-foreground ring-1 ring-foreground/[0.08]">{props.leads.length ? "No lead matches that search." : "No open leads. Add one on the Leads page, or start fresh."}</p>
            )}
            {problems.lead ? (
              <p role="alert" className="text-sm font-medium text-destructive">
                {problems.lead}
              </p>
            ) : null}
          </div>
          <aside aria-label="Enquiry answers" className="rounded-2xl bg-card p-5 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] lg:sticky lg:top-6">
            {lead ? (
              <>
                <h3 className="font-heading text-[1.35rem] leading-tight">{lead.clientName}</h3>
                <p className="text-sm text-muted-foreground">{lead.origin === "website" ? "Their answers on the website enquiry form" : "What is on the lead"}</p>
                <dl className="mt-4 grid gap-2.5 text-[14px]">
                  {[
                    ["Email", lead.email],
                    ["Mobile", lead.phone ? formatAuPhone(lead.phone) : null],
                    ["Suburb", lead.answers.suburb || null],
                    ["Address", lead.siteAddress],
                    ["Project Type", lead.answers.projectType || (lead.proposalType && (proposalTypes as readonly string[]).includes(lead.proposalType) ? proposalTypeLabels[lead.proposalType as keyof typeof proposalTypeLabels] : null)],
                    ["Rooms", lead.rooms.join(", ") || null],
                    ["Budget", lead.answers.budgetRange ? budgetRangeLabel(lead.answers.budgetRange) : lead.budgetCents ? formatMoney(lead.budgetCents) : null],
                    ["Timing", lead.answers.timing ? timingLabel(lead.answers.timing) : null],
                    ["Heard From", lead.answers.heardFrom || null],
                  ]
                    .filter(([, v]) => v)
                    .map(([k, v]) => (
                      <div key={k} className="grid grid-cols-[7rem_minmax(0,1fr)] gap-3">
                        <dt className="text-muted-foreground">{k}</dt>
                        <dd className="break-words">{v}</dd>
                      </div>
                    ))}
                </dl>
                {lead.answers.message ? <p className="mt-4 line-clamp-[10] whitespace-pre-wrap border-t border-border/70 pt-4 text-[14px] leading-relaxed">{lead.answers.message}</p> : null}
              </>
            ) : (
              <p className="text-muted-foreground">Choose a lead to see what they told you.</p>
            )}
          </aside>
        </div>
      ) : null}
    </div>
  );

  const clientStep = (
    <div className="grid max-w-2xl gap-5" data-guide="wizard.client.form">
      {match && match.client.id !== data.client.dismissedMatch ? (
        <div role="status" data-guide="wizard.client.match" className="rounded-2xl bg-card p-5 ring-2 ring-foreground/70">
          <p className="font-medium">
            {match.client.name} is already a client with this {match.by === "email" ? "email" : "phone number"}.
          </p>
          <p className="mt-1 text-sm text-muted-foreground">Use them so this project sits with their others, or keep going as a new client.</p>
          <div className="mt-4 flex flex-wrap gap-3">
            <Button type="button" onClick={() => set("client", { existingId: match.client.id })}>
              Use This Client
            </Button>
            <Button type="button" variant="outline" onClick={() => set("client", { dismissedMatch: match.client.id })}>
              Keep as a New Client
            </Button>
          </div>
        </div>
      ) : null}
      {existingClient ? (
        <div className="rounded-2xl bg-card p-5 ring-1 ring-foreground/[0.08]">
          <p className="font-heading text-[1.35rem] leading-tight">{existingClient.name}</p>
          <p className="mt-1 text-sm text-muted-foreground">{[existingClient.email, existingClient.phone ? formatAuPhone(existingClient.phone) : null].filter(Boolean).join(", ") || "Already on file"}</p>
          <button type="button" className="mt-3 text-sm font-medium underline underline-offset-4" onClick={() => set("client", { existingId: null, dismissedMatch: existingClient.id })}>
            Use a New Client Instead
          </button>
        </div>
      ) : (
        <>
          <Field id={field("name")} label="Client Name" error={problems.name}>
            <Input id={field("name")} value={data.client.name} onChange={(e) => set("client", { name: e.target.value })} autoComplete="off" maxLength={120} {...invalid("name")} />
          </Field>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field id={field("email")} label="Email" error={problems.email}>
              <Input id={field("email")} type="email" inputMode="email" value={data.client.email} onChange={(e) => set("client", { email: e.target.value })} autoComplete="off" maxLength={254} {...invalid("email")} />
            </Field>
            <Field id={field("phone")} label="Mobile" error={problems.phone} hint="Like 0412 345 678">
              <Input id={field("phone")} type="tel" inputMode="tel" value={data.client.phone} onChange={(e) => set("client", { phone: e.target.value })} onBlur={(e) => set("client", { phone: formatAuPhone(e.target.value) })} autoComplete="off" maxLength={30} {...invalid("phone")} />
            </Field>
          </div>
          <Field id={field("suburb")} label="Suburb">
            <Input id={field("suburb")} value={data.client.suburb} onChange={(e) => set("client", { suburb: e.target.value })} autoComplete="off" maxLength={80} />
          </Field>
        </>
      )}
    </div>
  );

  const projectStep = (
    <div className="grid gap-6">
      <div className="grid max-w-2xl gap-5">
        <Field id={field("pname")} label="Project Name" error={problems.name} hint="Suggested from the suburb and surname. Change it if you like.">
          <Input id={field("pname")} data-guide="wizard.project.name" value={data.project.name} onChange={(e) => set("project", { name: e.target.value, nameEdited: true })} autoComplete="off" maxLength={120} {...invalid("name")} />
        </Field>
        <Field id={field("address")} label="Site Address">
          <Input id={field("address")} value={data.project.address} onChange={(e) => set("project", { address: e.target.value })} autoComplete="off" maxLength={300} />
        </Field>
        <AddressLookup address={data.project.address} className="-mt-3" />
      </div>
      <fieldset className="grid gap-3">
        <legend className="mb-2 font-medium">Project Type</legend>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {proposalTypes.map((t) => (
            <Tile key={t} pressed={data.project.type === t} onClick={() => set("project", { type: t })} title={proposalTypeLabels[t]} />
          ))}
          <Tile pressed={data.project.type === "not_sure"} onClick={() => set("project", { type: "not_sure" })} title="Not Sure Yet" />
        </div>
      </fieldset>
      <fieldset className="grid gap-3">
        <legend className="mb-2 font-medium">Timing</legend>
        <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {enquiryTimings.map((t) => (
            <Tile key={t.value} pressed={data.project.timing === t.value} onClick={() => set("project", { timing: data.project.timing === t.value ? "" : t.value })} title={t.label} />
          ))}
        </div>
      </fieldset>
      <div className="grid max-w-2xl gap-5 sm:grid-cols-2">
        <Field id={field("budget")} label="Client Budget" error={problems.budget} hint={fromLead?.answers.budgetRange ? `From their range, ${budgetRangeLabel(fromLead.answers.budgetRange)}` : "Optional"}>
          <Input id={field("budget")} data-guide="wizard.project.budget" inputMode="decimal" value={data.project.budget} onChange={(e) => set("project", { budget: e.target.value })} autoComplete="off" maxLength={20} {...invalid("budget")} />
        </Field>
        <Field id={field("margin")} label="Target Margin (%)" error={problems.targetMargin} hint={props.canPrice ? "From your studio settings" : "Set by a studio admin"}>
          <Input id={field("margin")} inputMode="decimal" value={data.project.targetMargin} onChange={(e) => set("project", { targetMargin: e.target.value })} disabled={!props.canPrice} autoComplete="off" maxLength={6} {...invalid("targetMargin")} />
        </Field>
      </div>
      <fieldset className="grid max-w-2xl gap-3">
        <legend className="mb-2 flex items-center gap-1 font-medium">
          The Budget Figure <HelpTip tip="project.gst" />
        </legend>
        <div className="grid gap-3 sm:grid-cols-2">
          <Tile pressed={data.project.gstInclusive} onClick={() => set("project", { gstInclusive: true })} title="Includes GST" text="Most household budgets do." />
          <Tile pressed={!data.project.gstInclusive} onClick={() => set("project", { gstInclusive: false })} title="Before GST" />
        </div>
      </fieldset>
    </div>
  );

  const roomsStep = (
    <div className="grid gap-6">
      <div role="group" aria-label="Rooms" data-guide="wizard.rooms.tiles" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {wizardRooms.map((r) => (
          <Tile key={r} icon={roomIcons[r]} pressed={data.rooms.some((x) => x.name === r)} onClick={() => toggleRoom(r)} title={r} />
        ))}
      </div>
      <div className="flex max-w-md items-end gap-3">
        <div className="grid flex-1 gap-1.5">
          <Label htmlFor={field("custom")}>Another Room</Label>
          <Input
            id={field("custom")}
            value={customRoom}
            onChange={(e) => setCustomRoom(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addCustomRoom();
              }
            }}
            placeholder="Such as Laundry"
            maxLength={80}
            autoComplete="off"
          />
        </div>
        <Button type="button" variant="outline" onClick={addCustomRoom}>
          <Plus aria-hidden /> Add
        </Button>
      </div>
      {data.rooms.length ? (
        <div className="grid gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">
              {budgetCents ? `${formatMoney(allocated)} of ${formatMoney(budgetCents)} given to rooms.` : "Add a client budget on the Project step to split it across rooms."}
            </p>
            <Button type="button" variant="outline" size="sm" onClick={splitEvenly} disabled={!budgetCents} data-guide="wizard.rooms.split">
              Split the Budget Evenly
            </Button>
          </div>
          <ul aria-label="Chosen rooms" className="divide-y divide-border/70 rounded-2xl bg-card ring-1 ring-foreground/[0.06]">
            {data.rooms.map((r, i) => (
              <li key={r.name} className="grid items-end gap-3 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_6rem_6rem_8rem_auto]">
                <span className="self-center font-medium">{r.name}</span>
                {(["length", "width"] as const).map((k) => (
                  <div key={k} className="grid gap-1">
                    <Label htmlFor={field(`${k}${i}`)} className="text-[13px] text-muted-foreground">
                      {k === "length" ? "Length (m)" : "Width (m)"}
                    </Label>
                    <Input id={field(`${k}${i}`)} inputMode="decimal" value={r[k]} onChange={(e) => setRoom(i, { [k]: e.target.value })} className="h-10" aria-invalid={problems[`rooms.${i}.${k}`] ? true : undefined} />
                  </div>
                ))}
                <div className="grid gap-1">
                  <Label htmlFor={field(`budget${i}`)} className="text-[13px] text-muted-foreground">
                    Budget
                  </Label>
                  <Input id={field(`budget${i}`)} inputMode="decimal" value={r.budget} onChange={(e) => setRoom(i, { budget: e.target.value })} className="h-10" aria-invalid={problems[`rooms.${i}.budget`] ? true : undefined} />
                </div>
                <Button type="button" variant="ghost" size="icon-lg" aria-label={`Remove ${r.name}`} onClick={() => setData((d) => ({ ...d, rooms: d.rooms.filter((_, j) => j !== i) }))}>
                  <X aria-hidden />
                </Button>
              </li>
            ))}
          </ul>
          {Object.keys(problems).length ? (
            <p role="alert" className="text-sm font-medium text-destructive">
              {Object.values(problems)[0]}
            </p>
          ) : null}
        </div>
      ) : (
        <p className="text-muted-foreground">No rooms chosen. You can add rooms later from the project.</p>
      )}
    </div>
  );

  const briefStep = (
    <div className="grid max-w-3xl gap-6">
      <Field id={field("brief")} label="Design Brief" hint={fromLead?.answers.message ? "Their enquiry message, ready to edit" : "What the client wants, the feel and anything that must stay"}>
        <Textarea id={field("brief")} data-guide="wizard.brief.text" value={data.brief.text} onChange={(e) => set("brief", { text: e.target.value })} rows={8} maxLength={10000} className="min-h-40 bg-card text-[15px]" />
      </Field>
      <Field id={field("pin")} label="Pinterest Board" error={problems.pinterestUrl} hint="Optional. Paste the link to a public board and its pins are brought in.">
        <Input id={field("pin")} data-guide="wizard.brief.pinterest" type="url" inputMode="url" value={data.brief.pinterestUrl} onChange={(e) => set("brief", { pinterestUrl: e.target.value })} placeholder="https://www.pinterest.com.au/name/board" autoComplete="off" maxLength={500} {...invalid("pinterestUrl")} />
      </Field>
      <div className="grid gap-2" data-guide="wizard.brief.files">
        <Label htmlFor={field("files")}>Documents and Plans</Label>
        <Input id={field("files")} type="file" multiple accept=".pdf,.docx,.txt,.md,application/pdf,text/plain" onChange={(e) => {
          addFiles(e.target.files);
          e.target.value = "";
        }} className="h-auto py-2" />
        <p className="text-[13px] text-muted-foreground">PDF, Word or text, up to 25 MB each. They are uploaded when you press Create, and are not kept in a saved draft.</p>
        {fileError ? (
          <p role="alert" className="text-[13px] font-medium text-destructive">
            {fileError}
          </p>
        ) : null}
        {files.length ? (
          <ul aria-label="Files to attach" className="divide-y divide-border/70 rounded-xl ring-1 ring-foreground/[0.08]">
            {files.map((f, i) => (
              <li key={`${f.file.name}-${i}`} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-sm">
                <span className="min-w-0 break-all">{f.file.name}</span>
                <span className="flex items-center gap-3">
                  <label className="flex items-center gap-2">
                    <input type="checkbox" className="size-4 accent-[var(--foreground)]" checked={f.kind === "plan"} onChange={(e) => setFiles((all) => all.map((x, j) => (j === i ? { ...x, kind: e.target.checked ? "plan" : "other" } : x)))} />
                    This Is a Plan
                  </label>
                  <Button type="button" variant="ghost" size="icon" aria-label={`Remove ${f.file.name}`} onClick={() => setFiles((all) => all.filter((_, j) => j !== i))}>
                    <X aria-hidden />
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </div>
  );

  const teamStep = (
    <div className="grid gap-7">
      <fieldset className="grid gap-3">
        <legend className="mb-2 font-medium">Designer in Charge</legend>
        <div role="group" data-guide="wizard.team.designer" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {props.designers.map((d) => (
            <Tile key={d.id} icon={UserRound} pressed={data.team.assignedTo === d.id} onClick={() => set("team", { assignedTo: d.id })} title={d.name} />
          ))}
          <Tile pressed={!data.team.assignedTo} onClick={() => set("team", { assignedTo: null })} title="Nobody Yet" />
        </div>
      </fieldset>
      <fieldset className="grid gap-3">
        <legend className="mb-2 font-medium">The Client Portal</legend>
        <div role="group" data-guide="wizard.team.invite" className="grid max-w-2xl gap-3 sm:grid-cols-2">
          <Tile
            pressed={data.team.invite === "now"}
            onClick={() => set("team", { invite: "now" })}
            disabled={!inviteEmail}
            title="Invite the Client to Their Portal Now"
            text={inviteEmail ? `An email goes to ${inviteEmail} when you press Create.` : "Add the client's email on the Client step first."}
          />
          <Tile pressed={data.team.invite === "later" || !inviteEmail} onClick={() => set("team", { invite: "later" })} title="Later" text="Invite them from the client's page when you are ready." />
        </div>
      </fieldset>
    </div>
  );

  const nextStep = (
    <div className="grid max-w-3xl gap-4">
      {signedLead ? (
        <div className="rounded-2xl bg-card p-5 ring-1 ring-foreground/[0.08]">
          <p className="font-heading text-[1.35rem] leading-tight">This Lead Has Signed</p>
          <p className="mt-1 leading-relaxed text-muted-foreground">Create sets them up the usual way for a signed lead: the client, the project, the signed agreement and a draft deposit invoice. Your choices here are added to the project.</p>
        </div>
      ) : data.start === "lead" ? (
        <div role="group" aria-label="What happens next" className="grid gap-4 sm:grid-cols-2">
          <Tile guide="wizard.next.proposal" icon={Send} pressed={data.next === "proposal"} onClick={() => setData((d) => ({ ...d, next: "proposal" }))} title="Send a Proposal First" text="Recommended. The project is set up and the proposal opens, ready to send. It starts properly when they sign." />
          {props.isAdmin ? (
            <Tile guide="wizard.next.startNow" icon={Rocket} pressed={data.next === "start"} onClick={() => setData((d) => ({ ...d, next: "start" }))} title="Start the Project Now" text="For work agreed offline. The lead is marked as signed." />
          ) : null}
        </div>
      ) : (
        <div className="rounded-2xl bg-card p-5 ring-1 ring-foreground/[0.08]">
          <p className="font-heading text-[1.35rem] leading-tight">The Project Starts When You Press Create</p>
          <p className="mt-1 leading-relaxed text-muted-foreground">To send a proposal for it, use the project&apos;s Proposal tab.</p>
        </div>
      )}
      {problems.next ? (
        <p role="alert" className="text-sm font-medium text-destructive">
          {problems.next}
        </p>
      ) : null}
    </div>
  );

  const designerName = props.designers.find((d) => d.id === data.team.assignedTo)?.name ?? "Nobody yet";
  const reviewStep = (
    <div className="grid gap-4 md:grid-cols-2">
      <SummaryCard title="Start From" onChange={() => go("start")}>
        <span>{fromLead ? `${fromLead.clientName}, ${fromLead.origin === "website" ? "website enquiry" : "lead added by hand"}` : "Fresh"}</span>
      </SummaryCard>
      <SummaryCard title="Client" onChange={() => go("client")}>
        {existingClient ? (
          <span>{existingClient.name}, already on file</span>
        ) : (
          <>
            <span>{data.client.name}</span>
            <Quiet>{[data.client.email, data.client.phone, data.client.suburb].filter(Boolean).join(", ") || "No contact details"}</Quiet>
          </>
        )}
      </SummaryCard>
      <SummaryCard title="Project" onChange={() => go("project")}>
        <span>{data.project.name}</span>
        <Quiet>
          {[
            data.project.address,
            (proposalTypes as readonly string[]).includes(data.project.type) ? proposalTypeLabels[data.project.type as keyof typeof proposalTypeLabels] : null,
            data.project.timing ? timingLabel(data.project.timing as EnquiryTiming) : null,
            budgetCents ? `${formatMoney(budgetCents)} ${data.project.gstInclusive ? "including GST" : "before GST"}` : "No budget yet",
            data.project.targetMargin ? `${data.project.targetMargin}% target margin` : null,
          ]
            .filter(Boolean)
            .join(", ")}
        </Quiet>
      </SummaryCard>
      <SummaryCard title="Rooms" onChange={() => go("rooms")}>
        <span>{data.rooms.length ? data.rooms.map((r) => r.name).join(", ") : "None yet"}</span>
        {allocated ? <Quiet>{formatMoney(allocated)} given to rooms</Quiet> : null}
      </SummaryCard>
      <SummaryCard title="Brief and Inspiration" onChange={() => go("brief")}>
        <span className="line-clamp-3 whitespace-pre-wrap">{data.brief.text || "No brief yet"}</span>
        <Quiet>{[data.brief.pinterestUrl ? "Pinterest board linked" : null, files.length ? `${files.length} ${files.length === 1 ? "file" : "files"} to attach` : null].filter(Boolean).join(", ") || "No board or files"}</Quiet>
      </SummaryCard>
      <SummaryCard title="Team and Client" onChange={() => go("team")}>
        <span>{designerName}</span>
        <Quiet>{data.team.invite === "now" && inviteEmail ? `Portal invite to ${inviteEmail}` : "Portal invite later"}</Quiet>
      </SummaryCard>
      <SummaryCard title="Next Step" onChange={() => go("next")}>
        <span>{signedLead ? "Set up as a signed lead" : data.next === "proposal" ? "Send a proposal first" : "Start the project now"}</span>
      </SummaryCard>
    </div>
  );

  const bodies: Record<SetupStep, ReactNode> = { start: startStep, client: clientStep, project: projectStep, rooms: roomsStep, brief: briefStep, team: teamStep, next: nextStep, review: reviewStep };
  const current = setupSteps[index];

  return (
    <div className="grid gap-8">
      <nav aria-label="Setup steps" data-guide="wizard.rail" className="rise -mt-2 overflow-x-auto pb-1">
        <ol className="flex min-w-max gap-1.5">
          {setupSteps.map((s, i) => {
            const reachable = i <= visited && !busy;
            const here = s.key === step;
            return (
              <li key={s.key} className="flex-1">
                <button
                  type="button"
                  disabled={!reachable || here}
                  aria-current={here ? "step" : undefined}
                  onClick={() => go(s.key)}
                  className={cn(
                    "flex w-full min-w-24 flex-col items-start gap-1.5 rounded-lg px-2 py-1.5 text-left text-[13px] outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-default",
                    here ? "font-semibold text-foreground" : i < visited || i < index ? "text-foreground/80 hover:bg-muted" : "text-muted-foreground",
                  )}
                >
                  <span aria-hidden className={cn("h-1 w-full rounded-full", i <= index ? "bg-foreground" : "bg-foreground/12")} />
                  <span>
                    <span className="sr-only">Step {i + 1}: </span>
                    {s.label}
                    {i < index ? <span className="sr-only">, done</span> : null}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      <form onSubmit={step === "review" ? (e) => (e.preventDefault(), void onCreate()) : onContinue} noValidate aria-labelledby={`${uid}-heading`} className="grid gap-7">
        <header>
          <p className="text-[13px] text-muted-foreground">
            Step {index + 1} of {setupSteps.length}
          </p>
          <h2 id={`${uid}-heading`} ref={heading} tabIndex={-1} className="flex items-center gap-1.5 text-[2rem] leading-tight outline-none">
            {current.label === "Brief" ? "Brief and Inspiration" : current.label === "Team" ? "Team and Client" : current.label}
            <HelpTip tip={stepTips[step]} />
          </h2>
          <p className="mt-1 text-muted-foreground">{stepIntro[step]}</p>
        </header>

        {bodies[step]}

        <FormError message={formError} />
        <div className="flex flex-wrap items-center gap-3 border-t border-border/70 pt-5">
          {index > 0 ? (
            <Button type="button" variant="outline" size="lg" onClick={() => go(setupSteps[index - 1].key)} disabled={Boolean(busy)}>
              <ArrowLeft aria-hidden /> Back
            </Button>
          ) : null}
          {step === "review" ? (
            <Button type="submit" size="lg" disabled={Boolean(busy)} data-guide="wizard.review.create">
              {busy ?? "Create"}
            </Button>
          ) : (
            <Button type="submit" size="lg" disabled={busy === "Creating"}>
              {step === "start" && chosenStart === "document" ? "Open the Document Import" : "Continue"} <ArrowRight aria-hidden />
            </Button>
          )}
          {saving > 0 && !busy ? (
            <p role="status" className="text-sm text-muted-foreground">
              Saving your answers
            </p>
          ) : busy ? (
            <p role="status" className="text-sm text-muted-foreground">
              {busy}
            </p>
          ) : null}
        </div>
      </form>
    </div>
  );
}
