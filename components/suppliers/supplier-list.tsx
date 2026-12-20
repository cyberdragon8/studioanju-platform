"use client";

import { Menu } from "@base-ui/react/menu";
import { ArrowUpRight, BadgePercent, Check, ChevronRight, Ellipsis, KeyRound, Mail, Package, Pause, Pencil, Play, RefreshCw, Search, TriangleAlert, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState, useTransition, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { saveOrderEmails, startImport, updateSupplierQuick } from "@/app/(app)/suppliers/actions";
import { Drawer } from "@/components/selection/drawer";
import { CredentialsForm } from "@/components/suppliers/import-settings";
import { RulesManager } from "@/components/suppliers/rules-manager";
import { FormError, genericFailure } from "@/components/form/field";
import { IngestLine } from "@/components/suppliers/ingest-status";
import { SupplierLogo } from "@/components/suppliers/supplier-logo";
import { isActiveRun, runResult, type RunStatus } from "@/components/suppliers/run-result";
import { GoodText, ProblemText, RunStatusText, StatusTag } from "@/components/suppliers/status-text";
import { Autocomplete } from "@/components/ui/autocomplete";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { EmptyState } from "@/components/ui/panel";
import { rankSuggestions } from "@/lib/search/suggest";
import type { SupplierMark } from "@/lib/suppliers/logo-parse";
import { supplierSchema } from "@/lib/validation/catalogue";
import { cn } from "@/lib/utils";

export type SupplierRowData = {
  id: string;
  name: string;
  website: string | null;
  orderEmail: string | null;
  contactName: string | null;
  phone: string | null;
  freightNote: string | null;
  rules: { id: string; matchType: "category" | "brand"; matchValue: string; discount: string; discountBps: number }[];
  discount: string; // percentage as text, for example "20" or "12.5"
  discountBps: number;
  leadTimeDays: number | null;
  active: boolean;
  products: number;
  schedule: "off" | "daily" | "weekly" | "monthly";
  canImport: boolean;
  loginNeeded: boolean;
  lastRun: { status: RunStatus; when: string; at: string; byHand: boolean; detail: string } | null;
  // Products still being prepared for search and look-alikes after an import.
  preparing: number;
  // How the import signs in and fetches. Only sent to studio admins; null for everyone else.
  access: { loginSaved: boolean; loginSavedOn: string | null; reads: string | null; useProxy: boolean; proxyAvailable: boolean } | null;
  // The supplier's logo tile. Null hides it, before logos are set up.
  logo: SupplierMark | null;
};

type Filter = "all" | "active" | "paused" | "attention";

const scheduleText = { off: "Only when asked", daily: "Every night", weekly: "Every week", monthly: "Every 4 weeks" } as const;

// What needs doing for a supplier, as short labels. A supplier with any of these shows under Needs Attention.
const problems: { label: string; why: string; test: (s: SupplierRowData) => boolean }[] = [
  { label: "Needs Order Email", why: "Stock checks and orders have nowhere to go.", test: (s) => !s.orderEmail },
  { label: "Import Failed", why: "The last import could not read anything. Open the supplier to see why.", test: (s) => s.lastRun?.status === "failed" },
  { label: "Needs Login", why: "Set to read a signed in trade portal, but no login is saved.", test: (s) => s.loginNeeded },
  { label: "No Discount", why: "No trade discount is set, so products cost the full retail price.", test: (s) => s.discount === "0" },
];
const problemsOf = (s: SupplierRowData) => problems.filter((p) => p.test(s));

// The same checks the server makes, so a wrong value is caught beside the field before anything is sent.
const problemWith = (field: "defaultDiscount" | "leadTimeDays" | "orderEmail" | "contactName" | "phone" | "website" | "freightNote", value: string) => {
  const result = supplierSchema.shape[field].safeParse(value);
  return result.success ? null : (result.error.issues[0]?.message ?? "Check this value");
};

function domain(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

type EditKind = "number" | "email" | "text" | "url" | "tel";
const inputModes: Record<EditKind, "decimal" | "email" | "text" | "url" | "tel"> = { number: "decimal", email: "email", text: "text", url: "url", tel: "tel" };

/**
 * A value that turns into a small field when clicked. Enter or leaving the field saves, Escape cancels. An empty
 * value shows as a muted Add. With feedback on, a short Saved tick shows once the change is saved.
 */
function InlineEdit({
  label,
  display,
  value,
  suffix,
  check,
  onSave,
  muted,
  kind = "number",
  empty = "Add",
  maxLength,
  feedback,
  figure,
}: {
  label: string;
  display?: ReactNode;
  value: string;
  suffix?: string;
  check: (v: string) => string | null;
  onSave: (v: string) => Promise<boolean>;
  muted?: boolean;
  kind?: EditKind;
  empty?: string;
  maxLength?: number;
  feedback?: boolean;
  /** Shows the value large, as the figure at the top of a card. */
  figure?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, startTransition] = useTransition();
  const input = useRef<HTMLInputElement>(null);
  const errorId = useId();
  const wide = kind !== "number";

  useEffect(() => {
    if (!saved) return;
    const t = setTimeout(() => setSaved(false), 1800);
    return () => clearTimeout(t);
  }, [saved]);

  const save = () => {
    if (draft.trim() === value) {
      setError(null);
      return setEditing(false);
    }
    const problem = check(draft.trim());
    setError(problem);
    // A wrong value stays in the field with its message. Escape puts the old value back.
    if (problem) return;
    startTransition(async () => {
      if (await onSave(draft.trim())) {
        setEditing(false);
        if (feedback) setSaved(true);
      } else input.current?.focus();
    });
  };

  if (!editing) {
    const isEmpty = !value && display == null;
    return (
      <span className="inline-flex max-w-full items-center gap-2">
        <button
          type="button"
          aria-label={`Edit ${label}`}
          onClick={() => {
            setDraft(value);
            setError(null);
            setSaved(false);
            setEditing(true);
            requestAnimationFrame(() => input.current?.select());
          }}
          className={cn(
            "group/edit -mx-1.5 inline-flex max-w-full items-center gap-1.5 whitespace-nowrap rounded-md px-1.5 text-left transition-colors hover:bg-muted pointer-coarse:min-h-11",
            figure ? "min-h-11" : "h-8",
            (muted || isEmpty) && "font-normal text-muted-foreground",
          )}
        >
          <span className={cn(wide && "truncate", figure && "font-heading text-[2.1rem] leading-none")}>{isEmpty ? empty : (display ?? value)}</span>
          <Pencil aria-hidden className="size-3 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover/edit:opacity-100 group-focus-visible/edit:opacity-100 pointer-coarse:opacity-60" />
        </button>
        {saved ? (
          <span role="status" className="inline-flex shrink-0 items-center gap-1 text-[12.5px] font-medium text-sage">
            <Check aria-hidden className="size-3.5" />
            Saved
          </span>
        ) : null}
      </span>
    );
  }
  return (
    <span className={cn("grid gap-1", wide && "w-full")}>
      <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap", wide && "w-full")}>
        <input
          ref={input}
          aria-label={label}
          type={kind === "number" ? "text" : kind}
          inputMode={inputModes[kind]}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={maxLength ?? (kind === "number" ? 6 : 254)}
          value={draft}
          disabled={pending}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          onChange={(e) => {
            setDraft(e.target.value);
            if (error) setError(check(e.target.value.trim()));
          }}
          onBlur={save}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              save();
            }
            if (e.key === "Escape") {
              e.stopPropagation();
              setError(null);
              setEditing(false);
            }
          }}
          className={cn(
            "h-8 rounded-md border border-input bg-card px-2 text-sm font-normal text-foreground aria-invalid:border-destructive pointer-coarse:h-11",
            wide ? "w-full min-w-0 max-w-80" : "w-16 tabular-nums",
          )}
        />
        {suffix ? <span className="text-[13px] font-normal text-muted-foreground">{suffix}</span> : null}
      </span>
      {error ? (
        <span id={errorId} role="alert" className="block max-w-64 whitespace-normal text-[13px] font-medium text-destructive">
          {error}
        </span>
      ) : null}
    </span>
  );
}

/** A choice that saves as soon as it changes, with the same Saved tick. */
function InlineSelect<T extends string>({ label, value, options, onSave }: { label: string; value: T; options: Record<T, string>; onSave: (v: T) => Promise<boolean> }) {
  const [saved, setSaved] = useState(false);
  const [pending, startTransition] = useTransition();
  useEffect(() => {
    if (!saved) return;
    const t = setTimeout(() => setSaved(false), 1800);
    return () => clearTimeout(t);
  }, [saved]);
  return (
    <span className="inline-flex items-center gap-2">
      <select
        aria-label={label}
        value={value}
        disabled={pending}
        onChange={(e) => {
          const next = e.target.value as T;
          startTransition(async () => {
            if (await onSave(next)) setSaved(true);
          });
        }}
        className="-mx-1.5 h-8 cursor-pointer rounded-md border-0 bg-transparent px-1.5 pr-6 text-[13.5px] font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring pointer-coarse:h-11"
      >
        {(Object.keys(options) as T[]).map((k) => (
          <option key={k} value={k}>
            {options[k]}
          </option>
        ))}
      </select>
      {saved ? (
        <span role="status" className="inline-flex items-center gap-1 text-[12.5px] font-medium text-sage">
          <Check aria-hidden className="size-3.5" />
          Saved
        </span>
      ) : null}
    </span>
  );
}

/** An on or off setting that saves straight away. */
function InlineSwitch({ label, checked, disabled, onSave }: { label: string; checked: boolean; disabled?: boolean; onSave: (v: boolean) => Promise<boolean> }) {
  const [pending, startTransition] = useTransition();
  return (
    <span className="inline-flex items-center gap-2.5">
      <input
        type="checkbox"
        role="switch"
        aria-label={label}
        checked={checked}
        disabled={disabled || pending}
        onChange={(e) => {
          const next = e.target.checked;
          startTransition(async () => void (await onSave(next)));
        }}
        className="relative h-5 w-9 shrink-0 cursor-pointer appearance-none rounded-full bg-foreground/15 transition-colors before:absolute before:left-0.5 before:top-0.5 before:size-4 before:rounded-full before:bg-white before:shadow before:transition-transform checked:bg-sage checked:before:translate-x-4 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none motion-reduce:before:transition-none"
      />
      <span className={cn("text-[13.5px]", checked ? "font-medium" : "text-muted-foreground")}>{checked ? "On" : "Off"}</span>
    </span>
  );
}

/** Four equal tiles above the list: a label, one figure, one short line. Counts follow the list, so a change made here shows straight away. */
function Figures({ rows, week, onShowAttention }: { rows: SupplierRowData[]; week: { added: number; priceChanges: number }; onShowAttention: () => void }) {
  const inUse = rows.filter((s) => s.active).length;
  const products = rows.reduce((sum, s) => sum + s.products, 0);
  const attention = rows.filter((s) => problemsOf(s).length).length;
  const n = (v: number) => v.toLocaleString("en-AU");
  const tiles: { label: string; value: string; note: string; tone?: string }[] = [
    { label: "In Use", value: n(inUse), note: `of ${n(rows.length)} ${rows.length === 1 ? "supplier" : "suppliers"}` },
    { label: "Products", value: n(products), note: "across all suppliers" },
    { label: "This Week", value: n(week.added), note: `new ${week.added === 1 ? "product" : "products"}, ${n(week.priceChanges)} ${week.priceChanges === 1 ? "price change" : "price changes"}` },
    attention
      ? { label: "Needs Attention", value: n(attention), note: attention === 1 ? "supplier to fix" : "suppliers to fix", tone: "text-clay" }
      : { label: "Needs Attention", value: "0", note: "All good", tone: "text-sage" },
  ];
  return (
    <dl className="mb-5 grid grid-cols-2 gap-px overflow-hidden rounded-xl bg-border/70 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] @2xl:grid-cols-4">
      {tiles.map((t, i) => {
        const button = i === 3 && attention > 0;
        return (
          <div key={t.label} className={cn("relative flex min-w-0 flex-col bg-card px-4 py-3", button && "transition-colors hover:bg-muted/40")}>
            <dt className="text-xs text-muted-foreground">{t.label}</dt>
            <dd className={cn("mt-1 font-heading text-[1.6rem] leading-none", t.tone)}>{t.value}</dd>
            <dd className="mt-1.5 text-[12.5px] leading-4 text-muted-foreground @2xl:truncate">{t.note}</dd>
            {button ? (
              <button
                type="button"
                onClick={onShowAttention}
                aria-label={attention === 1 ? "Show the supplier that needs attention" : `Show the ${attention} suppliers that need attention`}
                className="absolute inset-0 focus-visible:outline-offset-[-2px]"
              />
            ) : null}
          </div>
        );
      })}
    </dl>
  );
}

/** Order emails for every supplier missing one, saved together. Shown in the Needs Attention view. */
function OrderEmails({ suppliers, onSaved }: { suppliers: SupplierRowData[]; onSaved: (emails: Record<string, string>) => void }) {
  const router = useRouter();
  const baseId = useId();
  const [values, setValues] = useState<Record<string, string>>({});
  // Messages from the server, kept until the address is changed.
  const [errors, setErrors] = useState<Record<string, string>>({});
  // An address is checked once its field has been left, and all of them on Save.
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const filled = Object.entries(values).filter(([id, v]) => v.trim() && suppliers.some((s) => s.id === id));
  const problemFor = (id: string) => errors[id] ?? (touched[id] ? problemWith("orderEmail", values[id] ?? "") : null);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setErrors({});
    setTouched(Object.fromEntries(filled.map(([id]) => [id, true])));
    const wrong = suppliers.find((s) => filled.some(([id]) => id === s.id) && problemWith("orderEmail", values[s.id] ?? ""));
    if (wrong) return document.getElementById(`${baseId}-${wrong.id}`)?.focus();
    startTransition(async () => {
      const result = await saveOrderEmails(filled.map(([supplierId, orderEmail]) => ({ supplierId, orderEmail }))).catch(() => null);
      if (!result) return setFormError(genericFailure);
      if (!result.ok) {
        if ("fieldErrors" in result) return setErrors(Object.fromEntries(Object.entries(result.fieldErrors).map(([id, messages]) => [id, messages[0]])));
        return setFormError(result.formError);
      }
      toast.success(result.saved === 1 ? "Order email saved" : `${result.saved} order emails saved`);
      onSaved(Object.fromEntries(filled.map(([id, v]) => [id, v.trim().toLowerCase()])));
      setValues({});
      router.refresh();
    });
  };

  return (
    <form onSubmit={submit} noValidate aria-label="Add order emails" className="mb-4 overflow-hidden rounded-2xl bg-card shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
      <div className="px-4 pb-3 pt-4 sm:px-5">
        <h2 className="font-sans text-[15px] font-medium leading-snug tracking-normal">Add Order Emails</h2>
        <p className="mt-0.5 text-[13px] leading-relaxed text-muted-foreground">
          {suppliers.length === 1 ? "1 supplier has" : `${suppliers.length} suppliers have`} nowhere to send stock checks and orders. Fill in the ones you know and save them together.
        </p>
      </div>
      <ul className="divide-y divide-border/70 border-t border-border/70">
        {suppliers.map((s) => {
          const id = `${baseId}-${s.id}`;
          const error = problemFor(s.id);
          return (
            <li key={s.id} className="grid items-center gap-x-4 gap-y-1.5 px-4 py-2.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)] sm:px-5">
              <label htmlFor={id} className="truncate text-sm font-medium">
                <span className="sr-only">Order email for </span>
                {s.name}
              </label>
              <div className="min-w-0">
                <Input
                  id={id}
                  type="email"
                  inputMode="email"
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  maxLength={254}
                  placeholder="orders@example.com"
                  value={values[s.id] ?? ""}
                  onChange={(e) => {
                    setValues((v) => ({ ...v, [s.id]: e.target.value }));
                    setErrors((all) => Object.fromEntries(Object.entries(all).filter(([id]) => id !== s.id)));
                  }}
                  onBlur={() => setTouched((t) => ({ ...t, [s.id]: true }))}
                  aria-invalid={error ? true : undefined}
                  aria-describedby={error ? `${id}-error` : undefined}
                  className="h-9 rounded-md"
                />
                {error ? (
                  <p id={`${id}-error`} role="alert" className="mt-1 text-[13px] font-medium text-destructive">
                    {error}
                  </p>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border/70 bg-muted/30 px-4 py-3 sm:px-5">
        <Button type="submit" size="sm" disabled={pending || !filled.length} className="pointer-coarse:h-11">
          {pending ? "Saving" : "Save Order Emails"}
        </Button>
        <FormError message={formError} />
      </div>
    </form>
  );
}

// Below the 56rem container width each row is a card. From it up, the list is a table.
const cell = "block @4xl:table-cell @4xl:border-b @4xl:border-border/70 @4xl:px-3 @4xl:py-2.5 @4xl:align-middle";
const caption =
  "@max-4xl:before:mb-1 @max-4xl:before:block @max-4xl:before:text-[0.68rem] @max-4xl:before:font-semibold @max-4xl:before:uppercase @max-4xl:before:tracking-[0.12em] @max-4xl:before:text-muted-foreground @max-4xl:before:content-[attr(data-label)]";
const fact = cn(cell, caption, "basis-1/2 pr-3 @xl:basis-1/4");
const head = "px-3 py-3 text-left text-[0.8125rem] font-medium whitespace-nowrap text-muted-foreground align-bottom";
const menuItem = "min-h-9 gap-2.5 rounded-md px-2.5 text-[13.5px] pointer-coarse:min-h-11";
const quietIcon = "size-3.5 shrink-0";

type QuickPatch = {
  defaultDiscount?: string;
  leadTimeDays?: string;
  active?: boolean;
  contactName?: string;
  phone?: string;
  website?: string;
  orderEmail?: string;
  freightNote?: string;
  schedule?: SupplierRowData["schedule"];
  useProxy?: boolean;
};
// Saves one change. An empty ok message saves quietly, for fields that show their own Saved tick.
type SaveFn = (s: SupplierRowData, patch: QuickPatch, optimistic: Partial<SupplierRowData>, ok: string) => Promise<boolean>;

const leadTimeText = (days: number | null) => (days == null ? "Not set" : `${days} ${days === 1 ? "day" : "days"}`);

type CardTone = "clay" | "sage" | "ochre" | "slate";
const cardTones: Record<CardTone, string> = { clay: "bg-clay/12 text-clay", sage: "bg-sage/12 text-sage", ochre: "bg-ochre/12 text-ochre", slate: "bg-slate/12 text-slate" };

/**
 * One of the cards inside an open supplier. Every card has the same parts in the same places: a header of one
 * height, an optional large figure, label and value rows, and a footer pinned to the bottom so footers line up.
 */
function Card({ title, icon: Icon, tone, figure, children, footer, className }: { title: string; icon: typeof Check; tone: CardTone; figure?: ReactNode; children: ReactNode; footer?: ReactNode; className?: string }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={cn("flex min-w-0 flex-col rounded-xl bg-card shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.07]", className)}>
      <header className="flex h-14 shrink-0 items-center gap-2.5 px-5">
        <span aria-hidden className={cn("flex size-7 shrink-0 items-center justify-center rounded-md", cardTones[tone])}>
          <Icon className="size-3.5" strokeWidth={1.8} />
        </span>
        <h3 id={id} className="font-sans text-[14px] font-medium leading-5 tracking-normal">
          {title}
        </h3>
      </header>
      {figure ? <div className="flex h-16 shrink-0 items-baseline gap-2 px-5 pt-1">{figure}</div> : null}
      <div className="flex-1 px-5 pb-1">{children}</div>
      {footer ? <div className="flex min-h-14 flex-wrap items-center gap-x-3 gap-y-2 border-t border-border/70 px-5 py-2.5">{footer}</div> : null}
    </section>
  );
}

/** Label and value rows, each 44px, with a hairline between them. */
function Facts({ children }: { children: ReactNode }) {
  return <dl className="divide-y divide-border/70 border-t border-border/70 text-[13.5px]">{children}</dl>;
}

function Fact({ label, children, labelTitle }: { label: ReactNode; children: ReactNode; labelTitle?: string }) {
  return (
    <div className="grid min-h-11 grid-cols-[8.5rem_minmax(0,1fr)] items-center gap-x-3 py-1.5">
      <dt title={labelTitle} className="truncate text-muted-foreground">
        {label}
      </dt>
      <dd className="min-w-0 font-medium">{children}</dd>
    </div>
  );
}

const unitText = "text-[13px] text-muted-foreground";

/** Everything about one supplier, opened under its row. Every value saves through the same action as the row's edits. */
function SupplierDetail({ s, importing, onSave, onImport }: { s: SupplierRowData; importing: boolean; onSave: SaveFn; onImport: (s: SupplierRowData) => void }) {
  const running = s.lastRun ? isActiveRun(s.lastRun.status) : false;
  const link = "underline decoration-foreground/25 underline-offset-4 hover:decoration-foreground";
  const muted = "font-normal text-muted-foreground";
  const [drawer, setDrawer] = useState<"rules" | "login" | null>(null);
  const toggle = () => void onSave(s, { active: !s.active }, { active: !s.active }, s.active ? `${s.name} is paused` : `${s.name} is back in use`);
  // A text value from the full form, edited in place. Blank clears it.
  const text = (field: "contactName" | "phone" | "website" | "freightNote" | "orderEmail", value: string) => onSave(s, { [field]: value }, { [field]: value ? (field === "orderEmail" ? value.toLowerCase() : value) : null }, "");
  const footButton = "pointer-coarse:h-11";

  const orderEmail = (
    <InlineEdit
      kind="email"
      feedback
      label={`Order email for ${s.name}`}
      value={s.orderEmail ?? ""}
      empty="Add Order Email"
      check={(v) => (v ? problemWith("orderEmail", v) : "Enter an email address like name@example.com")}
      onSave={(v) => text("orderEmail", v)}
    />
  );

  return (
    <div className="p-4 sm:p-6">
      <div className={cn("grid gap-4", s.access ? "@3xl:grid-cols-2" : "@3xl:grid-cols-3")}>
        {/* Side by side, Pricing and Catalogue share the top row so their large figures sit on one line. */}
        <Card title="Contact" icon={Mail} tone="slate" className={s.access ? "@3xl:order-3" : undefined}>
          {!s.orderEmail ? (
            <div className="mb-3 rounded-lg bg-clay/10 px-3 pb-1.5 pt-2.5">
              <p className="flex items-start gap-1.5 text-[13px] font-medium leading-snug text-clay">
                <TriangleAlert aria-hidden className={cn(quietIcon, "mt-0.5")} />
                No order email. Stock checks and orders have nowhere to go.
              </p>
              <div className="mt-1 grid min-h-11 grid-cols-[8.5rem_minmax(0,1fr)] items-center gap-x-3 text-[13.5px]">
                <span className="text-muted-foreground">Order Email</span>
                <span className="min-w-0 font-medium">{orderEmail}</span>
              </div>
            </div>
          ) : null}
          <Facts>
            {s.orderEmail ? <Fact label="Order Email">{orderEmail}</Fact> : null}
            <Fact label="Contact Person">
              <InlineEdit kind="text" feedback maxLength={120} label={`Contact person for ${s.name}`} value={s.contactName ?? ""} check={(v) => problemWith("contactName", v)} onSave={(v) => text("contactName", v)} />
            </Fact>
            <Fact label="Phone">
              <InlineEdit kind="tel" feedback maxLength={40} label={`Phone for ${s.name}`} value={s.phone ?? ""} check={(v) => problemWith("phone", v)} onSave={(v) => text("phone", v)} />
            </Fact>
            <Fact label="Website">
              <span className="flex min-w-0 items-center gap-1">
                <InlineEdit kind="url" feedback maxLength={500} label={`Website for ${s.name}`} display={s.website ? domain(s.website) : undefined} value={s.website ?? ""} check={(v) => problemWith("website", v)} onSave={(v) => text("website", v)} />
                {s.website ? (
                  <a href={s.website} target="_blank" rel="noreferrer noopener" aria-label={`Visit ${domain(s.website)}`} className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground pointer-coarse:size-11">
                    <ArrowUpRight aria-hidden className={quietIcon} />
                  </a>
                ) : null}
              </span>
            </Fact>
          </Facts>
        </Card>

        <Card
          title="Pricing"
          icon={BadgePercent}
          tone="ochre"
          className={s.access ? "@3xl:order-1" : undefined}
          figure={
            <>
              <InlineEdit
                figure
                feedback
                label={`Trade discount for ${s.name}`}
                display={`${s.discount}%`}
                value={s.discount}
                suffix="%"
                check={(v) => problemWith("defaultDiscount", v)}
                onSave={(v) => onSave(s, { defaultDiscount: v }, { discount: v.replace(/\.0+$/, "") }, "")}
              />
              <span className={unitText}>{s.discount === "0" ? "no trade discount" : "off retail"}</span>
            </>
          }
          footer={
            <Button type="button" size="sm" variant="outline" onClick={() => setDrawer("rules")} className={footButton}>
              <BadgePercent aria-hidden className="size-3.5" />
              Manage Rules
            </Button>
          }
        >
          <Facts>
            {s.rules.map((r) => (
              <Fact key={r.id} label={r.matchValue} labelTitle={r.matchValue}>
                {r.discount}% off <span className={muted}>{r.matchType === "brand" ? "brand" : "category"}</span>
              </Fact>
            ))}
            {s.rules.length ? null : (
              <Fact label="Rules">
                <span className={muted}>None, every product gets {s.discount}% off</span>
              </Fact>
            )}
            <Fact label="Freight">
              <InlineEdit kind="text" feedback maxLength={300} label={`Freight for ${s.name}`} value={s.freightNote ?? ""} check={(v) => problemWith("freightNote", v)} onSave={(v) => text("freightNote", v)} />
            </Fact>
            <Fact label="Lead Time">
              <InlineEdit
                feedback
                label={`Lead time for ${s.name}`}
                display={s.leadTimeDays == null ? undefined : leadTimeText(s.leadTimeDays)}
                value={s.leadTimeDays == null ? "" : String(s.leadTimeDays)}
                suffix="days"
                check={(v) => problemWith("leadTimeDays", v)}
                onSave={(v) => onSave(s, { leadTimeDays: v }, { leadTimeDays: v === "" ? null : Number(v) }, "")}
              />
            </Fact>
          </Facts>
        </Card>

        <Card
          title="Catalogue"
          icon={Package}
          tone="sage"
          className={s.access ? "@3xl:order-2" : undefined}
          figure={
            <>
              <span className="inline-flex min-h-11 items-center font-heading text-[2.1rem] leading-none">{s.products.toLocaleString("en-AU")}</span>
              <Link href={`/catalogue?supplier=${s.id}`} className={cn(unitText, link, "inline-flex items-center gap-0.5")}>
                {s.products === 1 ? "product" : "products"}, view in catalogue
                <ArrowUpRight aria-hidden className={quietIcon} />
              </Link>
            </>
          }
          footer={
            <>
              <Button type="button" size="sm" variant="outline" disabled={!s.canImport || running || importing} onClick={() => onImport(s)} className={footButton}>
                <RefreshCw aria-hidden className={cn("size-3.5", (running || importing) && "animate-spin motion-reduce:animate-none")} />
                {running || importing ? "Import Running" : "Import Now"}
              </Button>
              {!s.canImport ? <span className="text-[12.5px] text-muted-foreground">Set up importing on the full page first</span> : null}
            </>
          }
        >
          <Facts>
            <Fact label="Last Import">{s.lastRun ? <RunStatusText status={s.lastRun.status} when={s.lastRun.when} /> : <span className={muted}>{s.canImport ? "Not run yet" : "Manual only"}</span>}</Fact>
            <Fact label="Result">{s.lastRun ? <span className="block truncate" title={s.lastRun.detail}>{s.lastRun.detail}</span> : <span className={muted}>None yet</span>}</Fact>
            <Fact label="Schedule">
              {s.canImport ? (
                <InlineSelect label={`How often to check ${s.name} for changes`} value={s.schedule} options={scheduleText} onSave={(v) => onSave(s, { schedule: v }, { schedule: v }, "")} />
              ) : (
                <span className={muted}>Not set up</span>
              )}
            </Fact>
          </Facts>
        </Card>

        {s.access ? (
          <Card
            title="Access"
            icon={KeyRound}
            tone="slate"
            className="@3xl:order-4"
            footer={
              <Button type="button" size="sm" variant="outline" onClick={() => setDrawer("login")} className={footButton}>
                <KeyRound aria-hidden className="size-3.5" />
                Manage Login
              </Button>
            }
          >
            <Facts>
              <Fact label="Trade Login">
                {s.access.loginSaved ? (
                  <GoodText>Saved{s.access.loginSavedOn ? ` ${s.access.loginSavedOn}` : ""}</GoodText>
                ) : s.loginNeeded ? (
                  <ProblemText>Needed, none saved</ProblemText>
                ) : (
                  <span className={muted}>None saved, not needed</span>
                )}
              </Fact>
              <Fact label="How It Reads">{s.access.reads ?? <span className={muted}>Not set up</span>}</Fact>
              <Fact label="Proxy">
                <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                  <InlineSwitch
                    label={`Use the proxy for ${s.name}`}
                    checked={s.access.useProxy}
                    disabled={!s.canImport || (!s.access.proxyAvailable && !s.access.useProxy)}
                    onSave={(v) => onSave(s, { useProxy: v }, { access: { ...s.access!, useProxy: v } }, v ? "Proxy on" : "Proxy off")}
                  />
                  {!s.access.proxyAvailable ? <span className="text-[12.5px] font-normal text-muted-foreground">Not connected</span> : null}
                </span>
              </Fact>
            </Facts>
          </Card>
        ) : null}
      </div>

      <div className="mt-5 flex flex-wrap items-center justify-end gap-2.5">
        <Button type="button" variant="outline" onClick={toggle} className="h-9 gap-1.5 px-4 text-sm pointer-coarse:h-11">
          {s.active ? <Pause aria-hidden className="size-3.5" /> : <Play aria-hidden className="size-3.5" />}
          {s.active ? "Pause Supplier" : "Resume Supplier"}
        </Button>
        <Link href={`/suppliers/${s.id}`} className="inline-flex h-9 items-center gap-1.5 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground pointer-coarse:h-11">
          Open Full Page
          <span aria-hidden>
            <ArrowUpRight className="size-4" />
          </span>
        </Link>
      </div>

      <Drawer open={drawer === "rules"} onClose={() => setDrawer(null)} eyebrow={s.name} title="Trade Discount Rules" description="For brands or categories this supplier discounts differently. Everything else gets the default discount.">
        <RulesManager supplierId={s.id} defaultBps={s.discountBps} rules={s.rules.map((r) => ({ id: r.id, matchType: r.matchType, matchValue: r.matchValue, discountBps: r.discountBps }))} />
      </Drawer>
      {s.access ? (
        <Drawer open={drawer === "login"} onClose={() => setDrawer(null)} eyebrow={s.name} title="Trade Portal Login" description="Only needed when trade prices sit behind a sign in. The login is encrypted, never shown again, and used only to read this supplier's prices.">
          <CredentialsForm supplierId={s.id} savedText={s.access.loginSavedOn ? `A login was saved on ${s.access.loginSavedOn}.` : null} />
        </Drawer>
      ) : null}
    </div>
  );
}

// Clicks on these, inside a row, do their own thing rather than open the row.
const ownControls = "a, button, input, textarea, select, label, [role='menuitem'], [role='menu']";

function Row({
  s,
  open,
  importing,
  onToggle,
  onSave,
  onImport,
}: {
  s: SupplierRowData;
  open: boolean;
  importing: boolean;
  onToggle: (id: string) => void;
  onSave: SaveFn;
  onImport: (s: SupplierRowData) => void;
}) {
  const issues = problemsOf(s);
  const running = s.lastRun ? isActiveRun(s.lastRun.status) : false;
  const result = s.lastRun ? runResult[s.lastRun.status] : null;
  const toggle = () => void onSave(s, { active: !s.active }, { active: !s.active }, s.active ? `${s.name} is paused` : `${s.name} is back in use`);
  const detailId = `supplier-detail-${s.id}`;
  // The open supplier is marked by a line down its left edge, green when all is well and clay when something needs doing.
  const accent = issues.length
    ? { card: "@max-4xl:shadow-[inset_3px_0_0_var(--clay)]", cell: "@4xl:shadow-[inset_3px_0_0_var(--clay)]" }
    : { card: "@max-4xl:shadow-[inset_3px_0_0_var(--sage)]", cell: "@4xl:shadow-[inset_3px_0_0_var(--sage)]" };
  // The panel's contents are built the first time it opens, then kept so closing can animate.
  const [built, setBuilt] = useState(open);
  if (open && !built) setBuilt(true);

  return (
    <>
      <tr
        id={`supplier-${s.id}`}
        data-guide="suppliers.row"
        data-open={open || undefined}
        tabIndex={0}
        aria-expanded={open}
        aria-controls={detailId}
        onClick={(e) => {
          const target = e.target as Element;
          // Clicks inside the actions menu arrive here through its portal, and controls handle themselves.
          if (!e.currentTarget.contains(target) || target.closest(ownControls)) return;
          if (window.getSelection()?.toString()) return;
          onToggle(s.id);
        }}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget || (e.key !== "Enter" && e.key !== " ")) return;
          e.preventDefault();
          onToggle(s.id);
        }}
        className={cn(
          "flex cursor-pointer scroll-mt-24 flex-wrap items-start gap-y-3 px-4 py-3.5 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:px-5 @max-4xl:hover:bg-muted/20 @4xl:table-row @4xl:p-0 @4xl:hover:bg-muted/30",
          open && cn("bg-muted/50 @max-4xl:hover:bg-muted/50 @4xl:hover:bg-muted/50", accent.card),
        )}
      >
        <td className={cn(cell, "order-1 min-w-0 flex-1 pr-3 @max-4xl:basis-3/5 @4xl:pl-5", open && cn("@4xl:border-b-transparent", accent.cell))}>
          <span className="flex min-w-0 items-start gap-2">
            <ChevronRight aria-hidden className={cn("mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform duration-200 motion-reduce:transition-none", open && "rotate-90")} />
            <SupplierLogo name={s.name} mark={s.logo} size={24} className={cn("-mt-0.5", !s.active && "opacity-60")} />
            <span className="min-w-0">
              <span title={s.name} className={cn("block truncate text-[14.5px] font-medium leading-5", !s.active && "text-foreground/60", open && "font-semibold")}>
                {s.name}
              </span>
              <span className="block truncate text-[12.5px] leading-5 text-muted-foreground">
                {s.website ? (
                  <a href={s.website} target="_blank" rel="noreferrer noopener" className="hover:text-foreground hover:underline hover:underline-offset-2">
                    {domain(s.website)}
                  </a>
                ) : (
                  "No website"
                )}
              </span>
            </span>
          </span>
        </td>

        <td data-label="Trade Discount" className={cn(fact, "order-5 whitespace-nowrap", open && "@4xl:border-b-transparent")}>
          <InlineEdit
            label={`Trade discount for ${s.name}`}
            display={`${s.discount}% off`}
            value={s.discount}
            suffix="% off"
            muted={s.discount === "0"}
            check={(v) => problemWith("defaultDiscount", v)}
            onSave={(v) => onSave(s, { defaultDiscount: v }, { discount: v.replace(/\.0+$/, "") }, "Trade discount saved")}
          />
        </td>

        <td data-label="Lead Time" className={cn(fact, "order-6 whitespace-nowrap", open && "@4xl:border-b-transparent")}>
          <InlineEdit
            label={`Lead time for ${s.name}`}
            display={leadTimeText(s.leadTimeDays)}
            value={s.leadTimeDays == null ? "" : String(s.leadTimeDays)}
            suffix="days"
            muted={s.leadTimeDays == null}
            check={(v) => problemWith("leadTimeDays", v)}
            onSave={(v) => onSave(s, { leadTimeDays: v }, { leadTimeDays: v === "" ? null : Number(v) }, "Lead time saved")}
          />
        </td>

        <td data-label="Products" className={cn(fact, "order-7 @4xl:text-right", open && "@4xl:border-b-transparent")}>
          <Link href={`/catalogue?supplier=${s.id}`} className="inline-flex h-8 items-center tabular-nums underline-offset-4 hover:underline pointer-coarse:h-11">
            {s.products.toLocaleString("en-AU")}
          </Link>
        </td>

        <td data-label="Last Import" className={cn(fact, "order-8", open && "@4xl:border-b-transparent")}>
          {s.lastRun && result ? (
            <span className="block min-w-0" title={`${s.lastRun.byHand ? "Started by hand" : "Started on schedule"}, ${s.lastRun.at}. ${result.label}: ${s.lastRun.detail}. Checks for changes: ${scheduleText[s.schedule].toLowerCase()}.`}>
              <RunStatusText status={s.lastRun.status} when={s.lastRun.when} />
              <span className="mt-0.5 block truncate text-xs leading-4 text-muted-foreground">{s.lastRun.detail}</span>
            </span>
          ) : s.canImport ? (
            <span className="block min-w-0">
              <span className="block leading-5 text-muted-foreground">Not run yet</span>
              <span className="mt-0.5 block truncate text-xs leading-4 text-muted-foreground">Checks {scheduleText[s.schedule].toLowerCase()}</span>
            </span>
          ) : (
            <span className="block min-w-0" title="No website import is set up. Products come from price lists or are added by hand.">
              <span className="block leading-5 text-muted-foreground">Manual Only</span>
              <span className="mt-0.5 block truncate text-xs leading-4 text-muted-foreground">Price lists or by hand</span>
            </span>
          )}
          {s.preparing ? <IngestLine supplierId={s.id} supplierName={s.name} initialPending={s.preparing} className="mt-1.5" /> : null}
        </td>

        <td data-label="Health" className={cn(cell, "order-4 basis-full", issues.length ? "" : "@max-4xl:hidden", open && "@4xl:border-b-transparent")}>
          {issues.length ? (
            <span className="grid gap-0.5">
              {issues.map((p) => (
                <ProblemText key={p.label} title={p.why}>
                  {p.label}
                </ProblemText>
              ))}
            </span>
          ) : (
            <GoodText>Ready</GoodText>
          )}
        </td>

        <td className={cn(cell, "order-2 shrink-0 self-center @4xl:pr-4", open && "@4xl:border-b-transparent")}>
          <span className="flex items-center justify-end gap-1">
            <StatusTag active={s.active} />
            <DropdownMenu>
              <DropdownMenuTrigger
                aria-label={`Actions for ${s.name}`}
                className="flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground pointer-coarse:size-11"
              >
                {importing ? <RefreshCw aria-hidden className="size-4 animate-spin" /> : <Ellipsis aria-hidden className="size-4" />}
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" sideOffset={6} className="w-60 rounded-lg p-1.5">
                <DropdownMenuItem disabled={!s.canImport || running || importing} onClick={() => onImport(s)} className={menuItem}>
                  <RefreshCw aria-hidden className="text-muted-foreground" />
                  <span className="grid">
                    <span>{running ? "Import Running" : "Import Now"}</span>
                    {!s.canImport ? <span className="text-xs text-muted-foreground">Set up importing on its page first</span> : null}
                  </span>
                </DropdownMenuItem>
                <DropdownMenuItem onClick={toggle} className={menuItem}>
                  {s.active ? <Pause aria-hidden className="text-muted-foreground" /> : <Play aria-hidden className="text-muted-foreground" />}
                  {s.active ? "Pause Supplier" : "Resume Supplier"}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <Menu.LinkItem closeOnClick render={<Link href={`/suppliers/${s.id}`} />} className={cn("flex items-center rounded-md outline-none focus:bg-accent [&_svg]:size-4", menuItem)}>
                  <ArrowUpRight aria-hidden className="text-muted-foreground" />
                  Open Supplier
                </Menu.LinkItem>
                <Menu.LinkItem closeOnClick render={<Link href={`/catalogue?supplier=${s.id}`} />} className={cn("flex items-center rounded-md outline-none focus:bg-accent [&_svg]:size-4", menuItem)}>
                  <Package aria-hidden className="text-muted-foreground" />
                  View Products
                </Menu.LinkItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </span>
        </td>
      </tr>
      <tr data-detail className={cn("block @4xl:table-row", open && cn("bg-muted/50", accent.card))}>
        <td colSpan={7} className={cn("block p-0 @4xl:table-cell", open && cn("@4xl:border-b @4xl:border-border/70", accent.cell))}>
          <div
            id={detailId}
            role="region"
            aria-label={`${s.name} details`}
            data-guide="suppliers.detail"
            inert={!open}
            className={cn("grid transition-[grid-template-rows] duration-300 ease-out motion-reduce:transition-none", open ? "grid-rows-[1fr]" : "grid-rows-[0fr]")}
          >
            <div className="min-h-0 overflow-hidden">{built ? <SupplierDetail s={s} importing={importing} onSave={onSave} onImport={onImport} /> : null}</div>
          </div>
        </td>
      </tr>
    </>
  );
}

export function SupplierList({ rows, week, initialOpen = null }: { rows: SupplierRowData[]; week: { added: number; priceChanges: number }; initialOpen?: string | null }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [local, setLocal] = useState<Record<string, Partial<SupplierRowData>>>({});
  const [importing, setImporting] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(() => (initialOpen && rows.some((r) => r.id === initialOpen) ? initialOpen : null));

  // A supplier opened from a link is brought into view once, when the page first shows.
  const arrived = useRef(openId);
  useEffect(() => {
    if (!arrived.current) return;
    document.getElementById(`supplier-${arrived.current}`)?.scrollIntoView({ block: "start" });
    arrived.current = null;
  }, []);

  // Only one supplier is open at a time. The address keeps ?open= so a refresh or a shared link opens the same one.
  const toggleOpen = (id: string) => {
    const next = openId === id ? null : id;
    setOpenId(next);
    const params = new URLSearchParams(window.location.search);
    if (next) params.set("open", next);
    else params.delete("open");
    const search = params.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${search ? `?${search}` : ""}`);
  };

  const merged = useMemo(() => rows.map((r) => ({ ...r, ...local[r.id] })), [rows, local]);
  const counts = {
    all: merged.length,
    active: merged.filter((s) => s.active).length,
    paused: merged.filter((s) => !s.active).length,
    attention: merged.filter((s) => problemsOf(s).length).length,
  };
  const q = query.trim().toLowerCase();
  const shown = merged.filter((s) => {
    if (filter === "active" && !s.active) return false;
    if (filter === "paused" && s.active) return false;
    if (filter === "attention" && !problemsOf(s).length) return false;
    return !q || s.name.toLowerCase().includes(q) || (s.website ?? "").toLowerCase().includes(q);
  });
  const missingEmail = filter === "attention" ? shown.filter((s) => !s.orderEmail) : [];

  const save: SaveFn = async (s, patch, optimistic, ok) => {
    const before = local[s.id];
    setLocal((l) => ({ ...l, [s.id]: { ...l[s.id], ...optimistic } }));
    const result = await updateSupplierQuick(s.id, patch).catch(() => null);
    if (!result?.ok) {
      setLocal((l) => ({ ...l, [s.id]: before ?? {} }));
      const message = result && "fieldErrors" in result ? Object.values(result.fieldErrors ?? {}).flat()[0] : result && "formError" in result ? result.formError : null;
      toast.error(message ?? "That change could not be saved. Try again.");
      return false;
    }
    if (ok) toast.success(ok);
    router.refresh();
    return true;
  };

  const runImport = async (s: SupplierRowData) => {
    setImporting(s.id);
    const result = await startImport(s.id).catch(() => null);
    setImporting(null);
    if (!result?.ok) return void toast.error(result && "formError" in result ? result.formError : "The import could not be started. Try again.");
    toast.success(`Import started for ${s.name}`);
    router.refresh();
  };

  const filters: { key: Filter; label: string }[] = [
    { key: "all", label: "All" },
    { key: "active", label: "In Use" },
    { key: "paused", label: "Paused" },
    { key: "attention", label: "Needs Attention" },
  ];

  return (
    <section aria-label="Supplier list" data-guide="suppliers.list" className="rise @container">
      <Figures rows={merged} week={week} onShowAttention={() => setFilter("attention")} />

      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2.5">
        <Autocomplete
          aria-label="Find a supplier"
          type="search"
          value={query}
          onValueChange={setQuery}
          onPick={(s) => setQuery(s.label)}
          suggestions={(text) => rankSuggestions(merged, text, (s) => [s.name, s.website ?? ""], 6).map((s) => ({ id: s.id, label: s.name, meta: s.products === 1 ? "1 product" : `${s.products.toLocaleString("en-AU")} products` }))}
          listLabel="Supplier names"
          placeholder="Find a supplier"
          wrapperClassName="w-full @xl:w-72"
          className="h-10 rounded-md bg-card pl-9 pr-10 text-sm pointer-coarse:h-11 [&::-webkit-search-cancel-button]:hidden"
        >
          <Search aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          {query ? (
            <button type="button" aria-label="Clear the search" onClick={() => setQuery("")} className="absolute right-1 top-1/2 flex size-8 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-muted pointer-coarse:size-11">
              <X aria-hidden className="size-4" />
            </button>
          ) : null}
        </Autocomplete>
        <div role="group" aria-label="Show suppliers" className="flex max-w-full overflow-x-auto rounded-lg bg-muted p-1 [scrollbar-width:none]">
          {filters.map((f) => (
            <button
              key={f.key}
              type="button"
              aria-pressed={filter === f.key}
              onClick={() => setFilter(f.key)}
              className={cn(
                "inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-3 text-[13px] transition-colors pointer-coarse:h-11 pointer-coarse:px-3.5",
                filter === f.key ? "bg-card font-medium shadow-[var(--shadow-soft)]" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {f.label}
              <span className={cn("text-xs tabular-nums", filter === f.key ? "text-muted-foreground" : "text-muted-foreground/70", f.key === "attention" && counts.attention > 0 && filter !== f.key && "text-destructive")}>{counts[f.key]}</span>
            </button>
          ))}
        </div>
        <p role="status" className="text-[13px] text-muted-foreground @2xl:ml-auto">
          {shown.length === merged.length ? (merged.length === 1 ? "1 supplier" : `${merged.length} suppliers`) : `${shown.length} of ${merged.length} suppliers`}
        </p>
      </div>

      {missingEmail.length ? <OrderEmails suppliers={missingEmail} onSaved={(emails) => setLocal((l) => ({ ...l, ...Object.fromEntries(Object.entries(emails).map(([id, orderEmail]) => [id, { ...l[id], orderEmail }])) }))} /> : null}

      {shown.length === 0 ? (
        <EmptyState
          title={filter === "attention" && !q ? "Nothing Needs Attention" : "No Suppliers Match"}
          action={
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setFilter("all");
              }}
              className="inline-flex h-10 items-center rounded-md px-4 text-sm font-medium ring-1 ring-inset ring-foreground/15 hover:ring-foreground/35 pointer-coarse:h-11"
            >
              Show All Suppliers
            </button>
          }
        >
          {filter === "attention" && !q ? "Every supplier has an order email, a trade discount, a working import and any login its import needs." : "Try a different name, or show all suppliers."}
        </EmptyState>
      ) : (
        <div className="overflow-hidden rounded-2xl bg-card shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
          <table aria-label="Suppliers" className="block w-full border-collapse text-sm @4xl:table @4xl:table-fixed">
            <thead className="sr-only @4xl:not-sr-only @4xl:table-header-group">
              <tr>
                <th scope="col" className={cn(head, "border-b border-border/70 pl-[2.75rem]")}>
                  Supplier
                </th>
                <th scope="col" className={cn(head, "w-[6.75rem] border-b border-border/70")}>
                  Discount
                </th>
                <th scope="col" className={cn(head, "w-[6.25rem] border-b border-border/70")}>
                  Lead Time
                </th>
                <th scope="col" className={cn(head, "w-24 border-b border-border/70 text-right")}>
                  Products
                </th>
                <th scope="col" className={cn(head, "w-[11.5rem] border-b border-border/70")}>
                  Last Import
                </th>
                <th scope="col" className={cn(head, "w-44 border-b border-border/70")}>
                  Health
                </th>
                <th scope="col" className={cn(head, "w-[9.5rem] border-b border-border/70 pr-[3.25rem] text-right")}>
                  Status
                </th>
              </tr>
            </thead>
            <tbody className="block @4xl:table-row-group @max-4xl:[&>tr[data-detail]:not(:last-child)]:border-b @max-4xl:[&>tr[data-detail]]:border-border/70 @4xl:[&>tr:last-child>td]:border-b-0 @4xl:[&>tr:nth-last-child(2)>td]:border-b-0">
              {shown.map((s) => (
                <Row key={s.id} s={s} open={openId === s.id} importing={importing === s.id} onToggle={toggleOpen} onSave={save} onImport={(r) => void runImport(r)} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
