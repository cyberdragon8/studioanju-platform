"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";
import { addComment, approveEverything, decide, recordOpen } from "@/app/present/actions";
import { endLiveSession, setLiveScreen } from "@/app/present/live/actions";
import { BoardView } from "@/components/moodboard/board-view";
import { Button } from "@/components/ui/button";
import { Pill, Stat } from "@/components/ui/panel";
import { Textarea } from "@/components/ui/textarea";
import { BOARD_WIDTH, boardHeight } from "@/lib/moodboards/layout";
import type { ClientItem, Decision, Section } from "@/lib/presentations/content";
import { decisionToast, displayCode, type LiveState } from "@/lib/presentations/live";
import { decisionTargets, sizeText, tally, type Change, type Target } from "@/lib/presentations/summary";
import { formatMoney } from "@/lib/pricing/money";
import { RENDER_CAPTION } from "@/lib/renders/prompt";
import { cn } from "@/lib/utils";
import { commentSchema } from "@/lib/validation/presentations";
import { TourViewerLoader } from "@/components/tour/tour-viewer-loader";
import { BeforeAfter } from "./before-after";
import { Lightbox, useFocusReturn } from "./lightbox";
import { FollowBar, JoinCard, PresenterBar, useLivePoll, type LiveProps } from "./live";
import { WalkTheHome } from "./walk-the-home";
import { poaNote, POA_LABEL } from "@/lib/pricing/poa";

type Props = { presentationId: string; title: string; intro: string | null; studioName: string; logoUrl: string | null; projectName: string; viewerName: string; canDecide: boolean; preview: boolean; sections: Section[]; initialScreen?: number; live?: LiveProps };
type Zoom = (src: string, alt: string) => void;

const when = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Australia/Brisbane" });
const link = "inline-flex items-center text-sm underline underline-offset-4 pointer-coarse:min-h-11 disabled:text-muted-foreground disabled:no-underline";
const money = (cents: number | null) => (cents == null ? POA_LABEL : formatMoney(cents));

function DecisionLine({ decision }: { decision: Decision | null }) {
  if (!decision) return null;
  return (
    <p className="text-sm">
      <span className="font-semibold">{decision.decision === "approved" ? "Approved" : "Declined"}</span> by {decision.by}, {when.format(new Date(decision.at))}
      {decision.note ? <span className="text-muted-foreground">. {decision.note}</span> : null}
    </p>
  );
}

// Shown on an item the client approved that has since been swapped or repriced.
function ChangeNote({ change }: { change: Change | null }) {
  if (!change) return null;
  return (
    <div className="grid gap-1.5 rounded-xl bg-destructive/[0.06] px-4 py-3 text-sm ring-1 ring-destructive/15">
      <span>
        <Pill tone="warn">Changed Since Approval</Pill>
      </span>
      <span>
        You approved {change.before.product ?? "an earlier choice"} at {money(change.before.priceCents)}. It is now {change.now.product} at {money(change.now.priceCents)}.
      </span>
    </div>
  );
}

function DecisionButtons({ presentationId, sectionId, slotId, what, current, changed, seen, onDone }: { presentationId: string; sectionId: string; slotId: string | null; what: string; current: Decision | null; changed?: boolean; seen?: { variantId: string; priceCents: number | null }; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [declining, setDeclining] = useState(false);
  const [note, setNote] = useState("");
  const noteId = useId();
  const approved = current?.decision === "approved" && !changed;

  async function send(decision: "approved" | "declined") {
    setBusy(true);
    const result = await decide(presentationId, sectionId, slotId, { decision, note: decision === "declined" ? note : "", seen }).catch(() => null);
    setBusy(false);
    if (!result?.ok) {
      toast.error(result?.formError ?? "That did not save. Check your connection and try again.");
      // The item changed while the client was looking: show them the update.
      if (result && "stale" in result) onDone();
      return;
    }
    toast.success(decision === "approved" ? "Approved. Thank you." : "Noted. Your designer has been told.");
    setDeclining(false);
    setNote("");
    onDone();
  }

  if (declining) {
    return (
      <div className="grid max-w-md gap-2">
        <label htmlFor={noteId} className="text-sm font-medium">
          What Would You Like Changed?
        </label>
        <Textarea id={noteId} rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} className="bg-card" />
        <div className="flex items-center gap-4">
          <Button type="button" variant="outline" disabled={busy} onClick={() => send("declined")}>
            {busy ? "Sending" : "Send to Designer"}
          </Button>
          <button type="button" className={link} onClick={() => setDeclining(false)}>
            Cancel
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button type="button" size="lg" disabled={busy || approved} onClick={() => send("approved")} aria-label={`Approve ${what}`}>
        {approved ? "Approved" : "Approve"}
      </Button>
      <Button type="button" size="lg" variant="outline" disabled={busy} onClick={() => setDeclining(true)} aria-label={`Ask for changes to ${what}`}>
        Ask for Changes
      </Button>
    </div>
  );
}

function Comments({ presentationId, section, onDone }: { presentationId: string; section: Section; onDone: () => void }) {
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const id = useId();
  return (
    <section aria-label={`Comments on ${section.title}`} className="mt-14 max-w-2xl rounded-2xl bg-card p-6 shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] sm:p-8">
      <h3 className="eyebrow font-sans">Comments</h3>
      {section.comments.length ? (
        <ul className="mt-4 grid gap-3">
          {section.comments.map((c) => (
            <li key={c.id} className={cn("rounded-xl px-4 py-3", c.fromStudio ? "bg-foreground/[0.04] ring-1 ring-foreground/10" : "bg-background")}>
              <p className="text-sm">
                <span className="font-semibold">{c.author}</span>
                <span className="text-muted-foreground">, {when.format(new Date(c.at))}</span>
              </p>
              <p className="mt-0.5 whitespace-pre-line leading-relaxed">{c.body}</p>
            </li>
          ))}
        </ul>
      ) : null}
      <form
        noValidate
        className="mt-5 grid gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          // The same check the server makes, shown under the comment before anything is sent.
          const checked = commentSchema.safeParse({ body });
          if (!checked.success) {
            setError(checked.error.issues[0]?.message ?? "Write a comment first");
            document.getElementById(id)?.focus();
            return;
          }
          setError(null);
          setBusy(true);
          const result = await addComment(presentationId, section.id, { body }).catch(() => null);
          setBusy(false);
          if (!result?.ok) return setError(result?.formError ?? "That did not send. Check your connection and try again.");
          setBody("");
          toast.success("Comment added");
          onDone();
        }}
      >
        <label htmlFor={id} className="text-sm font-medium">
          Add a Comment
        </label>
        <Textarea id={id} rows={2} maxLength={2000} value={body} onChange={(e) => setBody(e.target.value)} aria-invalid={error ? true : undefined} aria-describedby={`${id}-msg`} className="bg-background" />
        <div className="min-h-5">
          {error ? (
            <p id={`${id}-msg`} role="alert" className="text-sm font-medium text-destructive">
              {error}
            </p>
          ) : null}
        </div>
        <div>
          <Button type="submit" variant="outline" disabled={busy}>
            {busy ? "Sending" : "Send Comment"}
          </Button>
        </div>
      </form>
    </section>
  );
}

// A product picture that falls back to a plain panel if it cannot load, so a broken image never shows mid-meeting.
function ProductPicture({ src, className }: { src: string | null; className?: string }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) return <span className={cn("flex w-full items-center justify-center bg-muted text-sm text-muted-foreground", className)}>No image</span>;
  // eslint-disable-next-line @next/next/no-img-element -- our stored copy, or the supplier's picture until a copy is stored
  return <img src={src} alt="" referrerPolicy="no-referrer" loading="lazy" onError={() => setFailed(true)} className={cn("w-full bg-white object-contain", className)} />;
}

function ItemRow({ item, presentationId, sectionId, canDecide, onDone, onOpen }: { item: ClientItem; presentationId: string; sectionId: string; canDecide: boolean; onDone: () => void; onOpen: () => void }) {
  return (
    <li className="flex flex-col overflow-hidden rounded-2xl bg-card shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
      <button type="button" onClick={onOpen} aria-label={`View details for ${item.name}`} aria-haspopup="dialog" className="group grid text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
        <ProductPicture src={item.imageUrl} className="aspect-[4/3] p-6 transition-transform duration-500 group-hover:scale-[1.02]" />
        <span className="grid gap-2 border-t border-border/70 px-5 pt-5 sm:px-6 sm:pt-6">
          <span className="font-heading text-[1.75rem] leading-tight">{item.name}</span>
          <span className="text-muted-foreground">
            {item.product}
            {item.quantity > 1 ? `, quantity ${item.quantity}` : ""}
          </span>
        </span>
      </button>
      <div className="grid flex-1 content-start gap-2 p-5 pt-2 sm:p-6 sm:pt-2">
        <p className="mt-1 text-lg font-medium">
          {item.totalCents == null ? POA_LABEL : formatMoney(item.totalCents)}
          {item.quantity > 1 && item.priceCents != null ? <span className="font-normal text-muted-foreground"> ({formatMoney(item.priceCents)} each)</span> : null}
        </p>
        <ChangeNote change={item.change} />
        <DecisionLine decision={item.decision} />
        {canDecide ? <DecisionButtons presentationId={presentationId} sectionId={sectionId} slotId={item.slotId} what={item.name} current={item.decision} changed={Boolean(item.change)} seen={{ variantId: item.variantId, priceCents: item.priceCents }} onDone={onDone} /> : null}
      </div>
    </li>
  );
}

// Everything about one item, opened by tapping its card: a big picture, its details, the price and the decision buttons.
function ItemSheet({ item, sectionId, props, onClose, onDone, onZoom }: { item: ClientItem; sectionId: string; props: Props; onClose: () => void; onDone: () => void; onZoom: Zoom }) {
  const close = useRef<HTMLButtonElement>(null);
  const headingId = useId();
  useFocusReturn(close);
  const size = sizeText(item);
  const facts = [
    ["Product", item.product],
    ["Size", size],
    ["Materials", item.materials],
    ["Colour", item.colour],
    ["Quantity", String(item.quantity)],
  ].filter((f): f is [string, string] => Boolean(f[1]));
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center sm:items-center sm:p-6" onTouchStart={(e) => e.stopPropagation()} onTouchEnd={(e) => e.stopPropagation()}>
      <button type="button" tabIndex={-1} aria-hidden className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={onClose} />
      <div role="dialog" aria-modal="true" aria-labelledby={headingId} className="rise relative max-h-[92dvh] w-full overflow-y-auto rounded-t-2xl bg-background pb-[max(1.5rem,env(safe-area-inset-bottom))] shadow-[var(--shadow-lift)] sm:max-w-4xl sm:rounded-2xl">
        <div className="sticky top-0 z-10 flex justify-end bg-gradient-to-b from-background via-background/90 to-transparent px-4 pt-3 sm:px-6">
          <button ref={close} type="button" className="h-11 rounded-md bg-card px-5 text-sm font-medium ring-1 ring-foreground/12" onClick={onClose}>
            Close
          </button>
        </div>
        <div className="grid gap-6 px-5 sm:px-8 lg:grid-cols-[1.1fr_1fr] lg:gap-10">
          {item.imageUrl ? (
            <button type="button" className="overflow-hidden rounded-2xl bg-white ring-1 ring-foreground/[0.06]" aria-label={`View a larger picture of ${item.name}`} onClick={() => onZoom(item.imageUrl!, item.product)}>
              <ProductPicture src={item.imageUrl} className="aspect-square p-6 sm:p-10" />
            </button>
          ) : (
            <ProductPicture src={null} className="aspect-square rounded-2xl" />
          )}
          <div className="grid content-start gap-4">
            <h2 id={headingId} className="text-[2.25rem] leading-[1.05] sm:text-5xl">
              {item.name}
            </h2>
            <dl className="grid gap-x-6 gap-y-2 text-[15px] sm:grid-cols-[auto_1fr]">
              {facts.map(([label, value]) => (
                <div key={label} className="contents">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="max-sm:mb-1">{value}</dd>
                </div>
              ))}
            </dl>
            <p className="text-xl font-medium">
              {item.totalCents == null ? POA_LABEL : formatMoney(item.totalCents)}
              {item.quantity > 1 && item.priceCents != null ? <span className="text-base font-normal text-muted-foreground"> ({formatMoney(item.priceCents)} each)</span> : null}
              <span className="block text-sm font-normal text-muted-foreground">Including GST</span>
            </p>
            <ChangeNote change={item.change} />
            <DecisionLine decision={item.decision} />
            {props.canDecide ? <DecisionButtons presentationId={props.presentationId} sectionId={sectionId} slotId={item.slotId} what={item.name} current={item.decision} changed={Boolean(item.change)} seen={{ variantId: item.variantId, priceCents: item.priceCents }} onDone={onDone} /> : null}
          </div>
        </div>
      </div>
    </div>
  );
}

function ZoomableImage({ src, alt, onZoom, className, label }: { src: string; alt: string; onZoom: Zoom; className?: string; label: string }) {
  return (
    <button type="button" aria-label={label} aria-haspopup="dialog" onClick={() => onZoom(src, alt)} className="block w-full cursor-zoom-in outline-none focus-visible:ring-3 focus-visible:ring-ring/50 sm:rounded-2xl">
      {/* eslint-disable-next-line @next/next/no-img-element -- private file served by our own route */}
      <img src={src} alt={alt} loading="lazy" className={className} />
    </button>
  );
}

function Slide({ section, props, onDone, onZoom, onOpenItem, onWalking }: { section: Section; props: Props; onDone: () => void; onZoom: Zoom; onOpenItem: (slotId: string) => void; onWalking: (open: boolean) => void }) {
  const { presentationId, canDecide } = props;
  return (
    <div>
      <h2 className="max-w-4xl text-[2.75rem] leading-[1.02] sm:text-6xl lg:text-7xl">{section.title}</h2>
      {section.body ? <p className="mt-6 max-w-2xl whitespace-pre-line text-lg leading-relaxed text-foreground/80 sm:text-xl">{section.body}</p> : null}

      {section.kind === "moodboard" ? (
        <>
          {section.summary ? <p className="mt-8 max-w-3xl font-heading text-[1.9rem] leading-snug sm:text-[2.25rem]">{section.summary}</p> : null}
          {section.keywords.length ? <p className="mt-5 text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">{section.keywords.join(" / ")}</p> : null}
          {section.palette.length ? (
            <ul className="mt-8 flex flex-wrap gap-x-4 gap-y-5">
              {section.palette.map((c) => (
                <li key={c.hex + c.name} className="flex w-20 flex-col gap-2 text-xs leading-snug text-foreground/80 sm:w-24">
                  <span aria-hidden className="block aspect-square w-full rounded-2xl shadow-[var(--shadow-soft)] ring-1 ring-foreground/10" style={{ backgroundColor: c.hex }} />
                  {c.name || c.hex}
                </li>
              ))}
            </ul>
          ) : null}
          {section.materials.length ? (
            <p className="mt-6 text-sm">
              <span className="font-semibold">Materials:</span> {section.materials.join(", ")}
            </p>
          ) : null}
          {section.board ? (
            // Scaled to fit: as wide as the screen allows, and never taller than most of it.
            <div className="mt-10" style={{ maxWidth: `calc(82vh * ${BOARD_WIDTH / boardHeight(section.board.doc.aspect)})` }}>
              <BoardView doc={section.board.doc} images={section.board.images} label={`${section.title}, arranged moodboard`} />
            </div>
          ) : section.imageIds.length ? (
            <ul className="mt-10 columns-2 gap-3 sm:gap-4 lg:columns-3">
              {section.imageIds.map((id, i) => (
                <li key={id} className="mb-3 break-inside-avoid sm:mb-4">
                  <ZoomableImage src={`/api/present/${presentationId}/image?image=${id}`} alt="Inspiration image" label={`View inspiration image ${i + 1} larger`} onZoom={onZoom} className="w-full rounded-2xl bg-muted shadow-[var(--shadow-soft)]" />
                </li>
              ))}
            </ul>
          ) : null}
        </>
      ) : null}

      {section.kind === "tour" ? (
        section.tour ? (
          // Dragging looks around the room, so it must not also turn the page.
          <figure className="-mx-5 mt-10 sm:mx-0" onTouchStart={(e) => e.stopPropagation()} onTouchEnd={(e) => e.stopPropagation()}>
            <div className="h-[72vh] min-h-80">
              <TourViewerLoader view={section.tour} height="fill" className="sm:rounded-2xl" />
            </div>
            <figcaption className="mt-3 px-5 text-sm text-muted-foreground sm:px-0">{RENDER_CAPTION}</figcaption>
          </figure>
        ) : (
          <p className="mt-8 text-muted-foreground">The tour of your home is not ready yet.</p>
        )
      ) : null}

      {section.kind === "render" ? (
        section.renderId ? (
          <figure className="-mx-5 mt-10 sm:mx-0">
            {section.hasBefore ? (
              <>
                <BeforeAfter before={`/api/present/${presentationId}/image?before=${section.renderId}`} after={`/api/present/${presentationId}/image?render=${section.renderId}`} alt={`Render of ${section.roomName ?? "the room"}`} />
                <div className="mt-3 px-5 sm:px-0">
                  <button type="button" className={link} aria-haspopup="dialog" onClick={() => onZoom(`/api/present/${presentationId}/image?render=${section.renderId}`, `Render of ${section.roomName ?? "the room"}`)}>
                    View Render Larger
                  </button>
                </div>
              </>
            ) : (
              <ZoomableImage
                src={`/api/present/${presentationId}/image?render=${section.renderId}`}
                alt={`Render of ${section.roomName ?? "the room"}`}
                label={`View render of ${section.roomName ?? "the room"} larger`}
                onZoom={onZoom}
                className="max-h-[78vh] w-full bg-foreground/[0.04] object-contain shadow-[var(--shadow-lift)] sm:rounded-2xl"
              />
            )}
            <figcaption className="mt-3 px-5 text-sm text-muted-foreground sm:px-0">{RENDER_CAPTION}</figcaption>
          </figure>
        ) : (
          <p className="mt-8 text-muted-foreground">This render is no longer available.</p>
        )
      ) : null}

      {section.kind === "walkthrough" ? <WalkTheHome levels={section.levels} finishes={section.finishes} onOpenChange={onWalking} /> : null}

      {section.kind === "items" ? (
        section.items.length ? (
          <>
            <ul className="mt-10 grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
              {section.items.map((item) => (
                <ItemRow key={item.slotId} item={item} presentationId={presentationId} sectionId={section.id} canDecide={canDecide} onDone={onDone} onOpen={() => onOpenItem(item.slotId)} />
              ))}
            </ul>
            <p className="mt-8 rounded-2xl bg-foreground px-6 py-5 text-lg text-background sm:px-8 sm:text-xl">
              <span className="font-semibold">{section.roomName ?? "Room"} total:</span> {formatMoney(section.totalCents)} <span className="text-sm text-background/75">including GST</span>
              {section.items.some((i) => i.totalCents == null) ? <span className="mt-1 block text-sm text-background/75">{poaNote(section.items.filter((i) => i.totalCents == null).length)}</span> : null}
            </p>
            <a href={`/api/present/${presentationId}/schedule-pdf`} download className={cn(link, "mt-5")}>
              Download Schedule (PDF)
            </a>
          </>
        ) : (
          <p className="mt-8 text-muted-foreground">Nothing has been selected for this room yet.</p>
        )
      ) : null}

      {section.kind !== "note" ? (
        <div className="mt-10 grid gap-3">
          <DecisionLine decision={section.decision} />
          {canDecide ? <DecisionButtons presentationId={presentationId} sectionId={section.id} slotId={null} what={section.title} current={section.decision} onDone={onDone} /> : null}
        </div>
      ) : null}
      <Comments presentationId={presentationId} section={section} onDone={onDone} />
    </div>
  );
}

// The last screen: where every decision stands, what is still waiting, and one button to approve the rest.
function Summary({ props, targets, onJump, onDone }: { props: Props; targets: Target[]; onJump: (screen: number) => void; onDone: () => void }) {
  const counts = tally(targets);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const keep = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (asking) keep.current?.focus();
  }, [asking]);

  async function approveAll() {
    setBusy(true);
    const result = await approveEverything(props.presentationId, { seen: counts.waitingList.map((t) => ({ sectionId: t.sectionId, slotId: t.slotId, variantId: t.variantId, priceCents: t.priceCents })) }).catch(() => null);
    setBusy(false);
    setAsking(false);
    if (!result?.ok) return void toast.error(result?.formError ?? "That did not save. Check your connection and try again.");
    const done = result.approved === 1 ? "Approved 1 thing." : `Approved ${result.approved} things.`;
    toast.success(result.skipped ? `${done} ${result.skipped === 1 ? "1 had" : `${result.skipped} had`} just been changed by your designer, so ${result.skipped === 1 ? "it is" : "they are"} still waiting for you.` : `${done} Thank you.`);
    onDone();
  }

  return (
    <div>
      <p className="text-xs font-semibold uppercase tracking-[0.28em] text-brand">Summary</p>
      <h2 className="mt-4 max-w-4xl text-[2.75rem] leading-[1.02] sm:text-6xl lg:text-7xl">Where Things Stand</h2>
      {targets.length ? (
        <>
          <dl className="mt-10 grid max-w-3xl grid-cols-3 gap-px overflow-hidden rounded-2xl bg-border shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
            <Stat label="Approved" value={counts.approved} />
            <Stat label="Changes Asked For" value={counts.declined} />
            <Stat label="Waiting" value={counts.waiting} />
          </dl>

          {counts.waiting ? (
            <section aria-label="Still waiting for a decision" className="mt-12 max-w-3xl">
              <h3 className="text-[1.75rem] leading-tight">Still Waiting</h3>
              <ul className="mt-4 divide-y divide-border/70 overflow-hidden rounded-2xl bg-card shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06]">
                {counts.waitingList.map((t) => (
                  <li key={`${t.sectionId}:${t.slotId ?? ""}`} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 py-3 sm:px-6">
                    <a
                      href={`?s=${t.screen}`}
                      className="inline-flex min-h-11 items-center font-medium underline-offset-4 hover:underline"
                      onClick={(e) => {
                        e.preventDefault();
                        onJump(t.screen - 1);
                      }}
                    >
                      {t.label}
                    </a>
                    {t.changed ? <Pill tone="warn">Changed Since Approval</Pill> : null}
                  </li>
                ))}
              </ul>
              {props.canDecide ? (
                <div className="mt-8 grid gap-3">
                  {asking ? (
                    <div role="group" aria-label="Approve everything shown" className="grid gap-3 rounded-2xl bg-card p-5 ring-1 ring-foreground/[0.08] sm:p-6">
                      <p>
                        This approves {counts.waiting === 1 ? "the 1 thing" : `all ${counts.waiting} things`} listed above, exactly as shown. Anything you asked to change stays as it is.
                      </p>
                      <div className="flex flex-wrap items-center gap-3">
                        <Button type="button" size="lg" disabled={busy} onClick={approveAll}>
                          {busy ? "Approving" : "Confirm Approve Everything"}
                        </Button>
                        <Button ref={keep} type="button" size="lg" variant="outline" disabled={busy} onClick={() => setAsking(false)}>
                          Not Yet
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div>
                      <Button type="button" size="lg" onClick={() => setAsking(true)}>
                        Approve Everything Shown
                      </Button>
                    </div>
                  )}
                  <p className="text-sm text-muted-foreground">Or go back to any screen to approve or ask for changes one at a time.</p>
                </div>
              ) : null}
            </section>
          ) : (
            <p className="mt-10 max-w-2xl text-lg leading-relaxed text-foreground/80">Everything has a decision. Thank you. Your designer has been told, and you can change your mind on any screen.</p>
          )}
        </>
      ) : (
        <p className="mt-10 max-w-2xl text-lg leading-relaxed text-foreground/80">Nothing in this presentation needs a decision. Leave a comment on any screen if you would like to say something.</p>
      )}
    </div>
  );
}

// A grid of every screen, to jump straight to one.
function Contents({ props, index, onJump, onClose }: { props: Props; index: number; onJump: (i: number) => void; onClose: () => void }) {
  const close = useRef<HTMLButtonElement>(null);
  const headingId = useId();
  useFocusReturn(close);
  const thumb = (s: Section): string | null =>
    s.kind === "render" && s.renderId
      ? `/api/present/${props.presentationId}/image?render=${s.renderId}`
      : s.kind === "moodboard" && s.imageIds.length
        ? `/api/present/${props.presentationId}/image?image=${s.imageIds[0]}`
        : s.kind === "items"
          ? (s.items.find((i) => i.imageUrl)?.imageUrl ?? null)
          : s.kind === "tour"
            ? (s.tour?.rooms[0]?.src ?? null)
            : null;
  const screens = [{ title: "Opening", kind: "Welcome", src: null as string | null }, ...props.sections.map((s) => ({ title: s.title, kind: { note: "Note", moodboard: "Style", render: "Render", items: "Furniture", tour: "Photo Tour", walkthrough: "Walk the Home" }[s.kind], src: thumb(s) })), { title: "Summary", kind: "Where things stand", src: null }];
  return (
    <div role="dialog" aria-modal="true" aria-labelledby={headingId} className="fixed inset-0 z-40 overflow-y-auto bg-background/97 backdrop-blur-md" onTouchStart={(e) => e.stopPropagation()} onTouchEnd={(e) => e.stopPropagation()}>
      <div className="sticky top-0 z-10 flex items-center justify-between gap-4 border-b border-foreground/[0.06] bg-background/90 px-5 py-3 backdrop-blur-md sm:px-10">
        <h2 id={headingId} className="font-heading text-[1.6rem] leading-none">
          Contents
        </h2>
        <button ref={close} type="button" className="h-11 rounded-md bg-card px-5 text-sm font-medium ring-1 ring-foreground/12" onClick={onClose}>
          Close
        </button>
      </div>
      <ol className="mx-auto grid max-w-6xl grid-cols-2 gap-4 px-5 py-8 sm:grid-cols-3 sm:gap-5 sm:px-10 lg:grid-cols-4">
        {screens.map((s, i) => (
          <li key={i}>
            <button
              type="button"
              aria-label={`Go to ${s.title}`}
              aria-current={i === index ? "step" : undefined}
              onClick={() => onJump(i)}
              className={cn("group flex h-full w-full flex-col overflow-hidden rounded-2xl bg-card text-left shadow-[var(--shadow-soft)] outline-none transition-shadow focus-visible:ring-3 focus-visible:ring-ring/50", i === index ? "ring-2 ring-foreground" : "ring-1 ring-foreground/[0.06] hover:ring-foreground/25")}
            >
              {s.src ? (
                // eslint-disable-next-line @next/next/no-img-element -- private file served by our own route
                <img src={s.src} alt="" loading="lazy" referrerPolicy="no-referrer" className="aspect-[4/3] w-full bg-muted object-cover" />
              ) : (
                <span aria-hidden className="flex aspect-[4/3] w-full items-end bg-foreground/[0.04] p-4 font-heading text-4xl leading-none text-foreground/30">
                  {i + 1}
                </span>
              )}
              <span className="grid gap-1 p-4">
                <span className="text-xs text-muted-foreground">
                  {i + 1}. {s.kind}
                </span>
                <span className="font-heading text-[1.25rem] leading-tight">{s.title}</span>
              </span>
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}

// The presentation as a set of screens. Swipe, use the arrow keys or the buttons to move between them.
// The screen number is kept in the address (?s=3), so a refresh or a shared address opens the same screen.
export function Deck(props: Props) {
  const router = useRouter();
  const frame = useRef<HTMLDivElement>(null);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const total = props.sections.length + 2;
  const [index, setIndex] = useState(() => Math.max(0, Math.min(total - 1, props.initialScreen ?? 0)));
  const [contents, setContents] = useState(false);
  const [zoom, setZoom] = useState<{ src: string; alt: string } | null>(null);
  const [sheet, setSheet] = useState<{ sectionId: string; slotId: string } | null>(null);
  const [walking, setWalking] = useState(false);
  const overlay = contents || zoom !== null || sheet !== null || walking;
  const refresh = () => router.refresh();

  // Presenting live. The presenter's screen is sent to the server as it changes. A follower's deck jumps to the
  // presenter's screen while following; moving on their own switches to looking around until Follow Again.
  const live = props.live;
  const presenter = live?.role === "presenter";
  const follower = live?.role === "follower";
  const isLive = Boolean(live);
  const [following, setFollowing] = useState(true);
  const [ended, setEnded] = useState(false);
  const [followers, setFollowers] = useState(live?.initialFollowers ?? 0);
  const [showJoin, setShowJoin] = useState(true);
  const [ending, setEnding] = useState(false);
  const remote = useRef<{ screen: number | null; decisionAt: string | null }>({ screen: null, decisionAt: live?.initialDecisionAt ?? null });
  const clamp = (n: number) => Math.max(0, Math.min(total - 1, n));
  const go = (next: number) => {
    if (follower) setFollowing(false);
    setIndex(clamp(next));
  };
  const followingRef = useRef(following);
  useEffect(() => {
    followingRef.current = following;
  });

  useLivePoll(
    live && !ended ? live.sessionId : null,
    (state: LiveState) => {
      if (typeof state.followers === "number") setFollowers(state.followers);
      if (state.lastDecisionAt !== remote.current.decisionAt) {
        remote.current.decisionAt = state.lastDecisionAt;
        if (presenter && state.lastDecision) toast(decisionToast(state.lastDecision));
        refresh();
      }
      if (follower && state.screen !== remote.current.screen) {
        remote.current.screen = state.screen;
        if (followingRef.current) setIndex(clamp(state.screen));
      }
      if (state.endedAt) {
        setEnded(true);
        if (presenter && live?.exitHref) router.push(live.exitHref);
      }
    },
    () => setEnded(true),
  );

  // Send the presenter's screen, after a short pause so flicking through several screens sends only the last.
  useEffect(() => {
    if (!presenter || !live || ended) return;
    const timer = setTimeout(() => void setLiveScreen(live.sessionId, index).catch(() => undefined), 150);
    return () => clearTimeout(timer);
  }, [presenter, live, ended, index]);

  const followAgain = () => {
    setFollowing(true);
    if (remote.current.screen !== null) setIndex(clamp(remote.current.screen));
  };
  const endSession = async () => {
    if (!live) return;
    setEnding(true);
    const result = await endLiveSession(live.sessionId).catch(() => null);
    if (!result?.ok) {
      setEnding(false);
      return void toast.error("The session did not end. Check your connection and try again.");
    }
    setEnded(true);
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    toast.success("Live session ended");
    router.push(live.exitHref ?? "/dashboard");
  };

  useEffect(() => {
    void recordOpen(props.presentationId);
  }, [props.presentationId]);

  // Escape closes whatever is on top. Arrows change screen only when nothing is open over the deck.
  const state = useRef({ overlay, zoom, sheet, contents, follower });
  useEffect(() => {
    state.current = { overlay, zoom, sheet, contents, follower };
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const now = state.current;
      if (event.key === "Escape") {
        if (now.zoom) setZoom(null);
        else if (now.sheet) setSheet(null);
        else if (now.contents) setContents(false);
        return;
      }
      const target = event.target as HTMLElement;
      if (now.overlay || event.defaultPrevented || target.closest("textarea, input, select, [role=slider]")) return;
      const step = event.key === "ArrowRight" || event.key === "PageDown" ? 1 : event.key === "ArrowLeft" || event.key === "PageUp" ? -1 : 0;
      if (!step) return;
      if (now.follower) setFollowing(false);
      setIndex((i) => Math.max(0, Math.min(total - 1, i + step)));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [total]);

  useEffect(() => {
    frame.current?.scrollTo({ top: 0 });
  }, [index]);

  // Keep the place in the address without adding a history entry for every screen. It runs again whenever the
  // router's own search params change, because a refresh puts back the address it last knew, without the screen.
  const searchParams = useSearchParams();
  useEffect(() => {
    // Live, the place comes from the session, so the address is left alone.
    if (isLive) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get("s") !== String(index + 1)) {
      url.searchParams.set("s", String(index + 1));
      window.history.replaceState(window.history.state, "", url);
    }
  }, [index, isLive, searchParams]);

  const section = index === 0 || index === total - 1 ? null : props.sections[index - 1];
  const targets = decisionTargets(props.sections);
  const open = sheet ? props.sections.find((s) => s.id === sheet.sectionId) : null;
  const sheetItem = open?.kind === "items" ? open.items.find((i) => i.slotId === sheet?.slotId) : undefined;
  // The opening screen leads with the first render, or failing that the first moodboard image.
  const cover =
    props.sections.flatMap((s) =>
      s.kind === "render" && s.renderId ? [`/api/present/${props.presentationId}/image?render=${s.renderId}`] : s.kind === "moodboard" && s.imageIds.length ? [`/api/present/${props.presentationId}/image?image=${s.imageIds[0]}`] : [],
    )[0] ?? null;
  const screenTitle = section ? section.title : index === total - 1 ? "Summary" : null;

  return (
    <div
      className="flex min-h-dvh flex-col bg-background"
      onTouchStart={(e) => (touch.current = overlay ? null : { x: e.touches[0].clientX, y: e.touches[0].clientY })}
      onTouchEnd={(e) => {
        if (!touch.current || overlay) return;
        const dx = e.changedTouches[0].clientX - touch.current.x;
        const dy = e.changedTouches[0].clientY - touch.current.y;
        touch.current = null;
        // A clear sideways swipe changes screen. Up and down still scrolls.
        if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.5) go(index + (dx < 0 ? 1 : -1));
      }}
    >
      <header className="sticky top-0 z-20 border-b border-foreground/[0.06] bg-background/85 backdrop-blur-md">
        <div className="flex items-center justify-between gap-4 px-5 py-2 sm:px-10">
          <span className="min-w-0 truncate font-heading text-[1.4rem] leading-none">{props.studioName}</span>
          <div className="flex shrink-0 items-center gap-5 text-sm">
            {props.preview && !presenter ? <span className="rounded-md bg-foreground px-3 py-1 text-xs font-medium text-background">Preview</span> : null}
            <button type="button" className={cn(link, "min-h-11")} aria-haspopup="dialog" aria-expanded={contents} onClick={() => setContents(true)}>
              Contents
            </button>
            <button
              type="button"
              className={cn(link, "min-h-11")}
              onClick={() => {
                if (document.fullscreenElement) void document.exitFullscreen();
                else void document.documentElement.requestFullscreen?.().catch(() => undefined);
              }}
            >
              Full Screen
            </button>
          </div>
        </div>
        {presenter && live ? (
          <PresenterBar live={live} followers={followers} screenText={`Screen ${index + 1} of ${total}`} showJoin={showJoin} onToggleJoin={() => setShowJoin((v) => !v)} onEnd={endSession} ending={ending} />
        ) : null}
        {follower ? <FollowBar following={following} ended={ended} onLookAround={() => setFollowing(false)} onFollow={followAgain} /> : null}
        <div aria-hidden className="h-0.5 bg-foreground/[0.06]">
          <div className="h-full bg-brand transition-[width] duration-500 ease-out" style={{ width: `${((index + 1) / total) * 100}%` }} />
        </div>
      </header>

      <div ref={frame} className="flex-1 overflow-y-auto px-5 py-10 sm:px-10 sm:py-16">
        <main key={index} className="rise mx-auto max-w-6xl" aria-live="polite">
          {section ? (
            <Slide section={section} props={props} onDone={refresh} onZoom={(src, alt) => setZoom({ src, alt })} onOpenItem={(slotId) => setSheet({ sectionId: section.id, slotId })} onWalking={setWalking} />
          ) : index === total - 1 ? (
            <Summary props={props} targets={targets} onJump={go} onDone={refresh} />
          ) : (
            <div className={cn("grid min-h-[60vh] items-center gap-10", cover && "lg:grid-cols-[1fr_1.15fr] lg:gap-16")}>
              {cover ? (
                // eslint-disable-next-line @next/next/no-img-element -- private file served by our own route
                <img src={cover} alt="" className="-mx-5 aspect-[4/3] w-[calc(100%+2.5rem)] max-w-none bg-muted object-cover shadow-[var(--shadow-lift)] sm:mx-0 sm:w-full sm:rounded-2xl lg:order-2 lg:aspect-[4/5] lg:max-h-[72vh]" />
              ) : null}
              <div className="flex flex-col justify-center">
                {props.logoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element -- studio logo
                  <img src={props.logoUrl} alt={props.studioName} className="mb-12 h-8 w-auto self-start" />
                ) : null}
                <p className="text-xs font-semibold uppercase tracking-[0.28em] text-brand">{props.projectName}</p>
                <h1 className="mt-4 text-[3.25rem] leading-[1] sm:text-7xl lg:text-8xl">{props.title}</h1>
                {props.intro ? <p className="mt-8 max-w-xl whitespace-pre-line text-lg leading-relaxed text-foreground/80 sm:text-xl">{props.intro}</p> : null}
                {presenter && live?.code ? (
                  <p className="mt-10 border-t border-foreground/10 pt-6 text-lg text-muted-foreground lg:text-xl">
                    Follow along on your phone at {live.joinHost}/present/live with code <span className="font-semibold tracking-[0.18em] text-foreground">{displayCode(live.code)}</span>
                  </p>
                ) : (
                  <p className="mt-10 border-t border-foreground/10 pt-6 text-muted-foreground">Prepared for {props.viewerName}. Swipe or use Next to begin.</p>
                )}
              </div>
            </div>
          )}
        </main>
      </div>

      <nav aria-label="Presentation screens" className="sticky bottom-0 z-20 flex items-center justify-between gap-4 border-t border-foreground/[0.06] bg-background/85 px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-md sm:px-10">
        <Button type="button" variant="outline" size="lg" disabled={index === 0} onClick={() => go(index - 1)}>
          Back
        </Button>
        <p className="min-w-0 truncate text-center text-sm text-muted-foreground" aria-live="polite">
          {index + 1} of {total}
          {screenTitle ? <span className="hidden sm:inline">, {screenTitle}</span> : null}
        </p>
        <Button type="button" size="lg" disabled={index === total - 1} onClick={() => go(index + 1)}>
          Next
        </Button>
      </nav>

      {contents ? (
        <Contents
          props={props}
          index={index}
          onClose={() => setContents(false)}
          onJump={(i) => {
            setContents(false);
            go(i);
          }}
        />
      ) : null}
      {sheet && sheetItem ? <ItemSheet item={sheetItem} sectionId={sheet.sectionId} props={props} onClose={() => setSheet(null)} onDone={refresh} onZoom={(src, alt) => setZoom({ src, alt })} /> : null}
      {zoom ? <Lightbox src={zoom.src} alt={zoom.alt} onClose={() => setZoom(null)} /> : null}
      {presenter && live && showJoin && !ended ? <JoinCard live={live} followers={followers} onHide={() => setShowJoin(false)} /> : null}
    </div>
  );
}
