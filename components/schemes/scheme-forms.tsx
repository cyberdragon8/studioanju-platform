"use client";

import { Check, CircleDashed, Plus, Sofa, Sparkles } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useId, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { chooseRoomScheme, proposeRoomSchemes, removeSchemePiece, renderSchemeAgain, repickScheme, schemeProgress, setPieceLock, swapPiece, chooseProductForPiece } from "@/app/(app)/projects/scheme-actions";
import { FormError } from "@/components/form/field";
import { HelpTip } from "@/components/help-tip";
import { Button } from "@/components/ui/button";
import { ImageCardActions, type ImageCardAction } from "@/components/ui/image-card-actions";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { pollDelay, RENDERING, STARTING, stateSignature, stillWorking, worthWatching, type SchemeState } from "@/lib/schemes/compare";
import { cn } from "@/lib/utils";
import { steerSchema } from "@/lib/validation/schemes";

const failure = "That did not work. Check your connection and try again.";

// ----- Live progress -----

const LiveSchemes = createContext<Record<string, SchemeState>>({});
// Polling gives up after this long. A job that has not finished by then has stopped, and the page says so on reload.
const GIVE_UP_MS = 20 * 60 * 1000;

/**
 * While any of the given schemes is being proposed, re-picked or rendered, asks the server where each is up to:
 * every 2 seconds for the first minute, then every 6, and stops once they have all settled. The progress lines
 * update in place. The page itself is only refreshed when a scheme's status changes, for example when it is ready.
 */
export function SchemeProgressProvider({ projectId, schemes, children }: { projectId: string; schemes: SchemeState[]; children: ReactNode }) {
  const router = useRouter();
  const serverSig = stateSignature(schemes);
  const ids = schemes.map((s) => s.id).join(",");
  const watch = schemes.some(worthWatching);
  const [polled, setPolled] = useState<{ sig: string; states: SchemeState[] } | null>(null);

  useEffect(() => {
    if (!watch || !ids) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let refreshedFor: string | null = null;
    const started = Date.now();
    const next = () => {
      const elapsed = Date.now() - started;
      if (!stopped && elapsed < GIVE_UP_MS) timer = setTimeout(tick, pollDelay(elapsed));
    };
    const tick = async () => {
      if (stopped) return;
      if (document.hidden) return next();
      const result = await schemeProgress(projectId, ids.split(",")).catch(() => null);
      if (stopped) return;
      if (result?.ok) {
        setPolled({ sig: serverSig, states: result.schemes });
        const sig = stateSignature(result.schemes);
        if (sig !== serverSig && sig !== refreshedFor) {
          refreshedFor = sig;
          router.refresh();
        }
        // Settled, and the page already shows it.
        if (!result.schemes.some(worthWatching) && sig === serverSig) return;
      }
      next();
    };
    next();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [projectId, ids, serverSig, watch, router]);

  // What the server rendered, updated by the latest poll made since.
  const live: Record<string, SchemeState> = {};
  for (const s of schemes) live[s.id] = s;
  if (polled?.sig === serverSig) for (const s of polled.states) live[s.id] = s;
  return <LiveSchemes.Provider value={live}>{children}</LiveSchemes.Provider>;
}

/** The progress line for one scheme and a thin moving bar, shown while it is being worked on. */
export function SchemeProgress({ schemeId, initial, className }: { schemeId: string; initial: Omit<SchemeState, "id">; className?: string }) {
  const state = useContext(LiveSchemes)[schemeId] ?? { id: schemeId, ...initial };
  if (!stillWorking(state)) return null;
  const text = state.progress ?? (state.rendering ? RENDERING : STARTING);
  return (
    <div className={cn("w-full max-w-xs rounded-xl bg-card/95 p-4 text-left shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] backdrop-blur", className)}>
      <p className="eyebrow">{state.status === "proposing" ? "Working on It" : "Rendering"}</p>
      <p role="status" aria-live="polite" className="mt-1.5 text-[15px] leading-snug text-foreground">
        {text}
      </p>
      <div aria-hidden className="mt-3 h-1 overflow-hidden rounded-full bg-muted">
        <div className="progress-slide h-full w-2/5 rounded-full bg-brand" />
      </div>
    </div>
  );
}

type Result = { ok: true } | { ok: false; formError?: string; fieldErrors?: Record<string, string[] | undefined> } | null;
const errorOf = (r: Result) => (!r ? failure : r.ok ? null : (r.formError ?? r.fieldErrors?.steer?.[0] ?? "Check the field above and try again."));

function SteerForm({ label, hint, button, busyText, onSubmit }: { label: string; hint: string; button: string; busyText: string; onSubmit: (steer: string) => Promise<Result> }) {
  const field = useId();
  const [steer, setSteer] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const checked = steerSchema.safeParse({ steer });
  const tooLong = checked.success ? null : (checked.error.issues[0]?.message ?? "Keep this under 300 characters");
  return (
    <form
      noValidate
      aria-label={button}
      className="grid max-w-2xl gap-3"
      onSubmit={async (e) => {
        e.preventDefault();
        if (tooLong) return;
        setBusy(true);
        setError(null);
        const result = await onSubmit(steer).catch(() => null);
        setBusy(false);
        const message = errorOf(result);
        if (message) return setError(message);
        setSteer("");
      }}
    >
      <div className="grid gap-1.5">
        <div className="flex min-h-6 items-center gap-1.5">
          <Label htmlFor={field}>{label}</Label>
          <HelpTip tip="schemes.steer" />
        </div>
        <Input id={field} value={steer} maxLength={300} onChange={(e) => setSteer(e.target.value)} aria-invalid={tooLong ? true : undefined} aria-describedby={`${field}-msg`} className="bg-card" />
        <p id={`${field}-msg`} role={tooLong ? "alert" : undefined} className={tooLong ? "text-sm font-medium text-destructive" : "text-sm text-muted-foreground"}>
          {tooLong ?? hint}
        </p>
      </div>
      <FormError message={error} />
      <div>
        <Button type="submit" disabled={busy}>
          {busy ? busyText : button}
        </Button>
      </div>
    </form>
  );
}

export function ProposeSchemes({ projectId, roomId, again }: { projectId: string; roomId: string; again: boolean }) {
  const router = useRouter();
  return (
    <SteerForm
      label="Anything to Steer the Schemes"
      hint="Optional. For example, keep it light and coastal, or use the client's existing oak dining table"
      button={again ? "Propose New Schemes" : "Propose Schemes"}
      busyText="Starting"
      onSubmit={async (steer) => {
        const result = await proposeRoomSchemes(projectId, roomId, { steer });
        if (result.ok) {
          toast.success("Proposing three schemes. This takes a few minutes.");
          router.refresh();
        }
        return result;
      }}
    />
  );
}

export function RepickScheme({ projectId, schemeId }: { projectId: string; schemeId: string }) {
  const router = useRouter();
  return (
    <SteerForm
      label="What Should Change"
      hint="Optional. For example, warmer timbers, or bring the total down. Locked pieces stay as they are"
      button="Re-pick Unlocked Pieces"
      busyText="Starting"
      onSubmit={async (steer) => {
        const result = await repickScheme(projectId, schemeId, { steer });
        if (result.ok) {
          toast.success("Re-picking. This takes a minute or two.");
          router.refresh();
        }
        return result;
      }}
    />
  );
}

function ActionButton({ label, busyLabel, run, variant = "default", done, className }: { label: string; busyLabel: string; run: () => Promise<Result>; variant?: "default" | "outline"; done: string; className?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      type="button"
      variant={variant}
      disabled={busy}
      className={className}
      onClick={async () => {
        setBusy(true);
        const result = await run().catch(() => null);
        setBusy(false);
        const message = errorOf(result);
        if (message) return void toast.error(message);
        toast.success(done);
        router.refresh();
      }}
    >
      {busy ? busyLabel : label}
    </Button>
  );
}

export function ChooseScheme({ projectId, schemeId, chosen, className }: { projectId: string; schemeId: string; chosen: boolean; className?: string }) {
  return <ActionButton className={className} label={chosen ? "Update the Schedule" : "Choose This Scheme"} busyLabel="Saving" done="Scheme copied to the room's selections" run={() => chooseRoomScheme(projectId, schemeId)} />;
}

export function RenderAgain({ projectId, schemeId, variant = "outline" }: { projectId: string; schemeId: string; variant?: "default" | "outline" }) {
  return <ActionButton label="Render Again" busyLabel="Starting" variant={variant} done="Render started" run={() => renderSchemeAgain(projectId, schemeId)} />;
}

export function LockPiece({ projectId, schemeId, pieceId, locked, name }: { projectId: string; schemeId: string; pieceId: string; locked: boolean; name: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      disabled={busy}
      aria-pressed={locked}
      aria-label={`${locked ? "Unlock" : "Lock"} ${name}`}
      className="text-sm underline underline-offset-4 disabled:opacity-50"
      onClick={async () => {
        setBusy(true);
        const result = await setPieceLock(projectId, schemeId, pieceId, !locked).catch(() => null);
        setBusy(false);
        const message = errorOf(result);
        if (message) return void toast.error(message);
        router.refresh();
      }}
    >
      {locked ? "Unlock" : "Lock"}
    </button>
  );
}

export function SwapPiece({ projectId, schemeId, pieceId, variantId, productName }: { projectId: string; schemeId: string; pieceId: string; variantId: string; productName: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      disabled={busy}
      aria-label={`Use ${productName}`}
      onClick={async () => {
        setBusy(true);
        const result = await swapPiece(projectId, schemeId, pieceId, variantId).catch(() => null);
        setBusy(false);
        const message = errorOf(result);
        if (message) return void toast.error(message);
        toast.success(result && result.ok && "wasChosen" in result && result.wasChosen ? "Swapped. Choose the scheme again to update the selections." : "Swapped");
        router.refresh();
      }}
    >
      {busy ? "Swapping" : "Use This"}
    </Button>
  );
}

export type SchemeReadiness = { key: string; label: string; done: boolean; fix?: { label: string; href: string } }[];

const steerExamples = ["Light and Coastal", "Keep Existing Pieces", "Budget Friendly", "Warm Timbers", "Soft Modern"];

/**
 * Asking for schemes for a room, as one card: what schemes are, what the room has ready (inspiration, size,
 * budget), an optional steer with example chips to tap, and one big button. Used when a room has no schemes yet,
 * and again under the schemes to ask for a fresh three.
 */
export function ProposeHero({ projectId, roomId, roomName, readiness, again }: { projectId: string; roomId: string; roomName: string; readiness: SchemeReadiness; again: boolean }) {
  const router = useRouter();
  const field = useId();
  const [steer, setSteer] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const checked = steerSchema.safeParse({ steer });
  const tooLong = checked.success ? null : (checked.error.issues[0]?.message ?? "Keep this under 300 characters");
  const addExample = (text: string) => setSteer((s) => (s.toLowerCase().includes(text.toLowerCase()) ? s : `${s.trim() ? `${s.trim().replace(/[.,]$/, "")}, ` : ""}${text.toLowerCase()}`.slice(0, 300)));

  return (
    <section aria-label={again ? "Propose again" : "No schemes yet"} data-guide="schemes.propose" className="rise rounded-2xl bg-card p-5 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] sm:p-7">
      <div className="flex flex-wrap items-start gap-4">
        <span aria-hidden className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-brand/10 text-brand">
          <Sofa className="size-7" strokeWidth={1.5} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-[1.45rem] leading-tight">{again ? "Propose Again" : "No Schemes Yet"}</h2>
          <p className="mt-1 max-w-2xl text-[15px] leading-relaxed text-muted-foreground">
            {again ? `Three fresh ways to furnish the ${roomName}. The ones above move to Earlier Proposals; nothing is lost.` : `A scheme is one complete way to furnish the ${roomName}, made of products your suppliers sell. You get three to choose from.`}
          </p>
        </div>
      </div>

      {!again ? (
        <ul aria-label="Ready for schemes" className="mt-5 grid gap-2 sm:grid-cols-3">
          {readiness.map((r) => (
            <li key={r.key} className={cn("flex min-h-12 items-center gap-2.5 rounded-xl px-3 py-2", r.done ? "bg-sage/10" : "ring-1 ring-inset ring-border")}>
              <span aria-hidden className={cn("flex size-7 shrink-0 items-center justify-center rounded-lg", r.done ? "bg-sage/15 text-sage" : "bg-muted text-muted-foreground")}>
                {r.done ? <Check className="size-4" strokeWidth={2.6} /> : <CircleDashed className="size-4" strokeWidth={1.8} />}
              </span>
              <span className="min-w-0 flex-1 text-[13.5px]">
                {r.label}
                <span className="sr-only">{r.done ? ", done" : ", not yet"}</span>
              </span>
              {!r.done && r.fix ? (
                <Link href={r.fix.href} className="inline-flex h-8 shrink-0 items-center rounded-md px-2.5 text-[12.5px] font-medium ring-1 ring-inset ring-foreground/15 hover:bg-muted">
                  {r.fix.label}
                </Link>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      <form
        noValidate
        aria-label="Propose Schemes"
        className="mt-5 grid gap-3"
        onSubmit={async (e) => {
          e.preventDefault();
          if (tooLong) return;
          setBusy(true);
          setError(null);
          const result = await proposeRoomSchemes(projectId, roomId, { steer }).catch(() => null);
          setBusy(false);
          const message = errorOf(result);
          if (message) return setError(message);
          setSteer("");
          toast.success("Proposing three schemes. This takes a few minutes.");
          router.refresh();
        }}
      >
        <div className="grid gap-1.5">
          <div className="flex min-h-6 items-center gap-1.5">
            <Label htmlFor={field}>Anything to Steer the Schemes</Label>
            <span className="text-[13px] text-muted-foreground">Optional</span>
            <HelpTip tip="schemes.steer" />
          </div>
          <Input id={field} value={steer} maxLength={300} placeholder="Tap an idea below or type your own" onChange={(e) => setSteer(e.target.value)} aria-invalid={tooLong ? true : undefined} aria-describedby={`${field}-msg`} className="bg-background/60" />
          {tooLong ? (
            <p id={`${field}-msg`} role="alert" className="text-sm font-medium text-destructive">
              {tooLong}
            </p>
          ) : null}
          <div role="group" aria-label="Ideas to steer the schemes" className="flex flex-wrap gap-1.5">
            {steerExamples.map((x) => (
              <button key={x} type="button" onClick={() => addExample(x)} className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-full px-3 text-[12.5px] ring-1 ring-inset ring-border transition-colors hover:bg-muted pointer-coarse:h-10">
                <Plus aria-hidden className="size-3" strokeWidth={2} />
                {x}
              </button>
            ))}
          </div>
        </div>
        <FormError message={error} />
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" size="lg" disabled={busy} className="h-12 px-6 text-[15px]">
            <Sparkles aria-hidden className="size-4" strokeWidth={1.7} />
            {busy ? "Starting" : again ? "Propose 3 New Schemes" : "Propose 3 Schemes"}
          </Button>
          <span className="text-[13px] text-muted-foreground">Takes a few minutes. You can leave this page.</span>
        </div>
      </form>
    </section>
  );
}

/** Takes a piece out of the scheme, for example one no supplier sells yet. */
export function RemovePiece({ projectId, schemeId, pieceId, name, label = "Remove From Scheme", className }: { projectId: string; schemeId: string; pieceId: string; name: string; label?: string; className?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      type="button"
      size="sm"
      variant="ghost"
      disabled={busy}
      className={className}
      aria-label={`Remove ${name} From Scheme`}
      onClick={async () => {
        setBusy(true);
        const result = await removeSchemePiece(projectId, schemeId, pieceId).catch(() => null);
        setBusy(false);
        const message = errorOf(result);
        if (message) return void toast.error(message);
        toast.success(result && result.ok && "wasChosen" in result && result.wasChosen ? `${name} removed. Choose the scheme again to update the selections.` : `${name} removed`);
        router.refresh();
      }}
    >
      {busy ? "Removing" : label}
    </Button>
  );
}

/** The quick buttons over a scheme product photo: View opens the product, and Remove From Scheme once the scheme is settled. */
export function SchemePieceActions({ projectId, schemeId, pieceId, name, productId, canRemove }: { projectId: string; schemeId: string; pieceId: string; name: string; productId: string; canRemove: boolean }) {
  const router = useRouter();
  const actions: ImageCardAction[] = [{ kind: "view", label: "View Product", href: `/catalogue/${productId}` }];
  if (canRemove) {
    actions.push({
      kind: "delete",
      label: "Remove From Scheme",
      confirm: {
        message: `Remove ${name} from this scheme?`,
        confirmLabel: "Remove",
        onConfirm: async () => {
          const result = await removeSchemePiece(projectId, schemeId, pieceId).catch(() => null);
          const message = errorOf(result);
          if (message) return void toast.error(message);
          toast.success(result && result.ok && "wasChosen" in result && result.wasChosen ? `${name} removed. Choose the scheme again to update the selections.` : `${name} removed`);
          router.refresh();
        },
      },
    });
  }
  return <ImageCardActions context="schemeProduct" name={name} actions={actions} tone="light" className="right-1.5 top-1.5 gap-1" />;
}

/** On the catalogue, uses the product being looked at for the scheme piece the designer came to find one for. */
export function UseForPiece({ target, variants }: { target: { projectId: string; schemeId: string; pieceId: string; pieceName: string }; variants: { id: string; name: string; available: boolean }[] }) {
  const router = useRouter();
  const field = useId();
  const choices = variants.filter((v) => v.available).length ? variants.filter((v) => v.available) : variants;
  const [variantId, setVariantId] = useState(choices[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  if (!choices.length) return null;
  return (
    <div className="mt-8 grid gap-3 rounded-xl bg-card p-4 ring-1 ring-foreground/[0.06]">
      <h3 className="text-xl">Use for {target.pieceName}</h3>
      {choices.length > 1 ? (
        <div className="grid gap-1.5">
          <Label htmlFor={field}>Option</Label>
          <select id={field} value={variantId} onChange={(e) => setVariantId(e.target.value)} className="h-11 w-full rounded-md border border-input bg-card px-3.5 text-sm">
            {choices.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      <div>
        <Button
          type="button"
          disabled={busy || !variantId}
          onClick={async () => {
            setBusy(true);
            const result = await chooseProductForPiece(target.projectId, target.schemeId, target.pieceId, variantId).catch(() => null);
            setBusy(false);
            const message = errorOf(result);
            if (message) return void toast.error(message);
            toast.success(`Added to the scheme as the ${target.pieceName.toLowerCase()}`);
            router.push(`/projects/${target.projectId}/schemes/${target.schemeId}`);
          }}
        >
          {busy ? "Saving" : "Use for This Piece"}
        </Button>
      </div>
    </div>
  );
}
