"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";
import { applyRebalance, proposeRebalance } from "@/app/(app)/projects/rebalance-actions";
import { FormError, genericFailure } from "@/components/form/field";
import { useMarginGuard } from "@/components/pricing/margin-guard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Panel, Pill } from "@/components/ui/panel";
import { formatMoney, moneyInputValue } from "@/lib/pricing/money";
import type { RebalanceOption, RebalanceProposal, RebalanceSwap } from "@/lib/selection/rebalance";
import { cn } from "@/lib/utils";

type Room = { id: string; name: string; overCents: number; hasItems: boolean };
type Props = { projectId: string; canSeeCosts: boolean; rooms: Room[]; projectOverCents: number; suggestedCents: number; basis: string };
type Decision = { index: number; status: "pending" | "accepted" | "skipped" };

const ROOM_EVENT = "studio:rebalance-room";

/** Hands a room to the Budget Rebalancer and brings the rebalancer into view. */
export const rebalanceRoom = (roomId: string) => window.dispatchEvent(new CustomEvent(ROOM_EVENT, { detail: { roomId } }));

/** A small button on a room that is over its budget. It hands the room to the Budget Rebalancer further up the page. */
export function RebalanceRoomButton({ roomId, roomName }: { roomId: string; roomName: string }) {
  return (
    <button
      type="button"
      aria-label={`Rebalance ${roomName}`}
      className="inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4 pointer-fine:min-h-0"
      onClick={() => window.dispatchEvent(new CustomEvent(ROOM_EVENT, { detail: { roomId } }))}
    >
      Rebalance This Room
    </button>
  );
}

function Picture({ src }: { src: string | null }) {
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element -- our stored copy of the product picture
    <img src={src} alt="" referrerPolicy="no-referrer" loading="lazy" className="aspect-square w-full max-w-40 rounded-xl bg-muted object-cover" />
  ) : (
    <span className="flex aspect-square w-full max-w-40 items-center justify-center rounded-xl bg-muted text-xs text-muted-foreground">No image</span>
  );
}

function Side({ heading, title, supplier, src, price, size, children }: { heading: string; title: string; supplier: string; src: string | null; price: string; size: string | null; children?: React.ReactNode }) {
  return (
    <div className="grid min-w-0 content-start gap-2">
      <p className="eyebrow font-sans">{heading}</p>
      <Picture src={src} />
      <p className="font-medium break-words">{title}</p>
      <p className="text-sm text-muted-foreground">
        {supplier}, {price} each{size ? `, ${size}` : ", size not listed"}
      </p>
      {children}
    </div>
  );
}

/**
 * Budget Rebalancer. The designer sets how much to save, which rooms may change and (if they may see costs) a
 * minimum margin. Swaps come back side by side with the saving and the look match. Each is accepted, skipped
 * or exchanged for another, and nothing changes on the project until Apply Accepted.
 */
export function RebalancePanel({ projectId, canSeeCosts, rooms, projectOverCents, suggestedCents, basis }: Props) {
  const router = useRouter();
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const withItems = rooms.filter((r) => r.hasItems);
  const anyRoomOver = rooms.some((r) => r.overCents > 0);

  const [target, setTarget] = useState(suggestedCents > 0 ? moneyInputValue(suggestedCents) : "");
  const [roomIds, setRoomIds] = useState<string[]>(withItems.map((r) => r.id));
  const [minMargin, setMinMargin] = useState("");
  const [includeApproved, setIncludeApproved] = useState(false);
  const [keepRoomBudgets, setKeepRoomBudgets] = useState(anyRoomOver);
  const [proposal, setProposal] = useState<RebalanceProposal | null>(null);
  const [decisions, setDecisions] = useState<Record<string, Decision>>({});
  const [busy, setBusy] = useState<"propose" | "apply" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});

  const decisionOf = (swap: RebalanceSwap): Decision => decisions[swap.slotId] ?? { index: 0, status: swap.kept ? "accepted" : "pending" };
  const optionOf = (swap: RebalanceSwap): RebalanceOption => swap.options[Math.min(decisionOf(swap).index, swap.options.length - 1)];

  const run = async (settings: { target: string; roomIds: string[]; keepRoomBudgets: boolean }, again: boolean) => {
    setError(null);
    setErrors({});
    if (!settings.roomIds.length) return setError("Choose at least one room that may change.");
    setBusy("propose");
    const current = again && proposal ? proposal.swaps : [];
    const result = await proposeRebalance(projectId, {
      targetSaving: settings.target,
      roomIds: settings.roomIds,
      minMargin: canSeeCosts ? minMargin : "",
      includeApproved,
      keepRoomBudgets: settings.keepRoomBudgets,
      // Asking again keeps what was accepted and leaves skipped items alone.
      keep: current.filter((s) => decisionOf(s).status === "accepted").map((s) => ({ slotId: s.slotId, variantId: optionOf(s).variantId })),
      skipSlotIds: current.filter((s) => decisionOf(s).status === "skipped").map((s) => s.slotId),
    }).catch(() => null);
    setBusy(null);
    if (!result) return setError(genericFailure);
    if (!result.ok) {
      if ("fieldErrors" in result && result.fieldErrors) setErrors(Object.fromEntries(Object.entries(result.fieldErrors).map(([k, v]) => [k, v?.[0]])));
      else if ("formError" in result) setError(result.formError);
      return;
    }
    setProposal(result.proposal);
    setDecisions({});
  };

  // A room's own Rebalance This Room button: put only that room in play, aim for what it is over by, and run.
  const runRef = useRef(run);
  useEffect(() => {
    runRef.current = run;
  });
  useEffect(() => {
    const onRoom = (event: Event) => {
      const roomId = (event as CustomEvent<{ roomId: string }>).detail?.roomId;
      const room = rooms.find((r) => r.id === roomId);
      if (!room) return;
      const amount = moneyInputValue(room.overCents) || target;
      setRoomIds([room.id]);
      setKeepRoomBudgets(false);
      if (room.overCents > 0) setTarget(amount);
      panel.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      if (amount) void runRef.current({ target: amount, roomIds: [room.id], keepRoomBudgets: false }, false);
    };
    window.addEventListener(ROOM_EVENT, onRoom);
    return () => window.removeEventListener(ROOM_EVENT, onRoom);
  }, [rooms, target]);

  const decide = (swap: RebalanceSwap, change: Partial<Decision>) => setDecisions((d) => ({ ...d, [swap.slotId]: { ...decisionOf(swap), ...change } }));

  const accepted = proposal ? proposal.swaps.filter((s) => decisionOf(s).status === "accepted") : [];
  const skipped = proposal ? proposal.swaps.filter((s) => decisionOf(s).status === "skipped") : [];
  const acceptedSaving = accepted.reduce((sum, s) => sum + optionOf(s).savingCents, 0);
  const share = proposal && proposal.targetCents > 0 ? Math.min(100, Math.round((acceptedSaving / proposal.targetCents) * 100)) : 0;

  const guard = useMarginGuard();
  const apply = async () => {
    setError(null);
    setBusy("apply");
    const result = await guard.run((ack) => applyRebalance(projectId, { swaps: accepted.map((s) => ({ slotId: s.slotId, variantId: optionOf(s).variantId })) }, ack)).catch(() => null);
    setBusy(null);
    if (!result) return setError(genericFailure);
    if (!result.ok) return setError(result.formError);
    toast.success(result.changed === 1 ? "1 swap applied" : `${result.changed} swaps applied`);
    if (result.skipped.length) toast.message(`Left as they were, because they changed since the swaps were suggested: ${result.skipped.join(", ")}.`);
    setProposal(null);
    setDecisions({});
    router.refresh();
  };

  const over = projectOverCents > 0 ? `Selections are ${formatMoney(projectOverCents)} over the project budget. ` : anyRoomOver ? "At least one room is over its own budget. " : "";

  return (
    <div ref={panel} id="rebalance" className="scroll-mt-[calc(var(--tabs-top,0px)+var(--tabs-h,0px)+1rem)]">
      {guard.dialog}
      <Panel as="div" title="Budget Rebalancer" description={`${over}Swap selected products for cheaper ones that keep the look. Locked choices are never changed, and nothing changes until you apply the swaps you accept.`}>
        <div className="grid gap-5">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div className="grid gap-1.5">
              <Label htmlFor={`${id}-target`}>Target Saving (AUD)</Label>
              <Input id={`${id}-target`} inputMode="decimal" value={target} placeholder="1500" aria-invalid={errors.targetSaving ? true : undefined} aria-describedby={`${id}-target-note`} onChange={(e) => setTarget(e.target.value)} />
              <p id={`${id}-target-note`} role={errors.targetSaving ? "alert" : undefined} className={cn("text-[13px]", errors.targetSaving ? "font-medium text-destructive" : "text-muted-foreground")}>
                {errors.targetSaving ?? `How much to take off what is selected, ${basis}.`}
              </p>
            </div>
            {canSeeCosts ? (
              <div className="grid gap-1.5">
                <Label htmlFor={`${id}-margin`}>Minimum Margin to Protect (%)</Label>
                <Input id={`${id}-margin`} inputMode="decimal" value={minMargin} placeholder="No minimum" aria-invalid={errors.minMargin ? true : undefined} aria-describedby={`${id}-margin-note`} onChange={(e) => setMinMargin(e.target.value)} />
                <p id={`${id}-margin-note`} role={errors.minMargin ? "alert" : undefined} className={cn("text-[13px]", errors.minMargin ? "font-medium text-destructive" : "text-muted-foreground")}>
                  {errors.minMargin ?? "Only suggest products that earn at least this share of their price."}
                </p>
              </div>
            ) : null}
          </div>

          {withItems.length > 1 ? (
            <fieldset className="grid gap-2">
              <legend className="mb-1 text-sm font-medium">Rooms in Play</legend>
              <div className="flex flex-wrap gap-x-5 gap-y-1">
                {withItems.map((room) => (
                  <label key={room.id} className="flex min-h-11 cursor-pointer items-center gap-2 text-sm pointer-fine:min-h-8">
                    <input type="checkbox" className="size-4 accent-[var(--foreground)]" checked={roomIds.includes(room.id)} onChange={(e) => setRoomIds((ids) => (e.target.checked ? [...ids, room.id] : ids.filter((x) => x !== room.id)))} />
                    {room.name}
                    {room.overCents > 0 ? <span className="text-destructive">{formatMoney(room.overCents)} over</span> : null}
                  </label>
                ))}
              </div>
            </fieldset>
          ) : null}

          <div className="grid gap-1">
            {anyRoomOver ? (
              <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm pointer-fine:min-h-8">
                <input type="checkbox" className="size-4 accent-[var(--foreground)]" checked={keepRoomBudgets} onChange={(e) => setKeepRoomBudgets(e.target.checked)} />
                Bring Each Room Within Its Own Budget
              </label>
            ) : null}
            <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm pointer-fine:min-h-8">
              <input type="checkbox" className="size-4 accent-[var(--foreground)]" checked={includeApproved} onChange={(e) => setIncludeApproved(e.target.checked)} />
              Include Items Approved by Client
            </label>
            <p className="text-[13px] text-muted-foreground">Items the client has approved are left alone unless you tick this. Changing one may need a Variation.</p>
          </div>

          <FormError message={error} />
          <Button type="button" className="justify-self-start pointer-coarse:h-11" variant={proposal ? "outline" : "default"} disabled={busy !== null} onClick={() => run({ target, roomIds, keepRoomBudgets }, false)}>
            {busy === "propose" ? "Finding Swaps" : "Rebalance the Budget"}
          </Button>
        </div>

        {proposal ? (
          <section aria-label="Proposed swaps" className="mt-8 grid gap-5 border-t border-border/70 pt-6">
            {proposal.swaps.length === 0 ? (
              <p role="status" className="font-medium">
                No cheaper product that keeps the look was found with these settings. Add more options to the items, widen the rooms in play{proposal.approvedHeld ? ", include approved items" : ""} or lower the minimum margin.
              </p>
            ) : (
              <>
                <div role="status" className="grid gap-2 rounded-2xl bg-background/70 p-4 ring-1 ring-foreground/[0.06] sm:p-5">
                  <p className="font-medium">
                    Accepted {formatMoney(acceptedSaving)} of the {formatMoney(proposal.targetCents)} target
                  </p>
                  <span aria-hidden className="block h-1.5 w-full overflow-hidden rounded-full bg-muted">
                    <span className={cn("block h-full rounded-full", acceptedSaving >= proposal.targetCents ? "bg-[var(--success)]" : "bg-foreground")} style={{ width: `${share}%` }} />
                  </span>
                  <p className="text-sm text-muted-foreground">
                    {proposal.reachesTarget
                      ? `${proposal.swaps.length === 1 ? "1 swap saves" : `${proposal.swaps.length} swaps save`} ${formatMoney(proposal.savingCents)} in all, ${basis}.`
                      : `The most these settings can save is ${formatMoney(proposal.savingCents)}, ${basis}. Widen the rooms in play${proposal.approvedHeld ? ", include approved items" : ""} or lower the minimum margin to find more.`}
                    {proposal.approvedHeld ? ` ${proposal.approvedHeld} ${proposal.approvedHeld === 1 ? "item" : "items"} approved by the client ${proposal.approvedHeld === 1 ? "was" : "were"} left alone.` : ""}
                    {proposal.lockedHeld ? ` ${proposal.lockedHeld} locked ${proposal.lockedHeld === 1 ? "item was" : "items were"} left alone.` : ""}
                  </p>
                </div>

                <ul aria-label="Swaps" className="grid gap-4">
                  {proposal.swaps.map((swap) => {
                    const decision = decisionOf(swap);
                    const option = optionOf(swap);
                    return (
                      <li key={swap.slotId} aria-label={`${swap.slotName}, ${swap.roomName}`} className={cn("grid gap-4 rounded-2xl bg-background/70 p-4 ring-1 ring-foreground/[0.06] sm:p-5", decision.status === "skipped" && "opacity-60")}>
                        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                          <p className="font-medium">
                            {swap.slotName}, {swap.roomName}
                            {swap.quantity > 1 ? <span className="ml-2 text-sm font-normal text-muted-foreground">Quantity {swap.quantity}</span> : null}
                          </p>
                          <span className="flex flex-wrap items-center gap-2">
                            {swap.approved ? <Pill tone="warn">Approved by Client, a change may need a Variation</Pill> : null}
                            {decision.status === "accepted" ? <Pill tone="good">Accepted</Pill> : decision.status === "skipped" ? <Pill tone="neutral">Skipped</Pill> : null}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-4 sm:gap-6">
                          <Side heading="Current" title={swap.current.title} supplier={swap.current.supplierName} src={swap.current.imageUrl} price={formatMoney(swap.current.sellCents)} size={swap.current.size} />
                          <Side heading="Proposed" title={option.title} supplier={option.supplierName} src={option.imageUrl} price={formatMoney(option.sellCents)} size={option.size}>
                            <p className="text-sm">
                              <span className="font-medium">Saves {formatMoney(option.savingCents)}</span>
                              <span className="text-muted-foreground">, look match {option.look}%</span>
                            </p>
                            {canSeeCosts && option.marginCents != null && swap.current.marginCents != null ? (
                              <p className="text-sm text-muted-foreground">
                                Margin {formatMoney(swap.current.marginCents)} becomes {formatMoney(option.marginCents)} before GST
                              </p>
                            ) : null}
                            <p className="text-sm leading-relaxed">{option.reason}</p>
                          </Side>
                        </div>
                        <div className="flex flex-wrap items-center gap-3">
                          {decision.status === "accepted" ? (
                            <Button type="button" variant="outline" className="pointer-coarse:h-11" onClick={() => decide(swap, { status: "pending" })}>
                              Undo Accept
                            </Button>
                          ) : (
                            <Button type="button" className="pointer-coarse:h-11" aria-label={`Accept the swap for ${swap.slotName}`} onClick={() => decide(swap, { status: "accepted" })}>
                              Accept
                            </Button>
                          )}
                          {decision.status === "skipped" ? (
                            <Button type="button" variant="outline" className="pointer-coarse:h-11" onClick={() => decide(swap, { status: "pending" })}>
                              Undo Skip
                            </Button>
                          ) : (
                            <Button type="button" variant="outline" className="pointer-coarse:h-11" aria-label={`Skip the swap for ${swap.slotName}`} onClick={() => decide(swap, { status: "skipped" })}>
                              Skip
                            </Button>
                          )}
                          {swap.options.length > 1 ? (
                            <Button
                              type="button"
                              variant="ghost"
                              className="pointer-coarse:h-11"
                              aria-label={`Show another product for ${swap.slotName}`}
                              disabled={decision.status === "skipped"}
                              onClick={() => decide(swap, { index: (decision.index + 1) % swap.options.length, status: "pending" })}
                            >
                              Show Another
                            </Button>
                          ) : null}
                          {swap.options.length > 1 ? (
                            <span className="text-sm text-muted-foreground">
                              Option {decision.index + 1} of {swap.options.length}
                            </span>
                          ) : null}
                        </div>
                      </li>
                    );
                  })}
                </ul>

                <div className="flex flex-wrap items-center gap-4">
                  <Button type="button" className="pointer-coarse:h-11" disabled={busy !== null || accepted.length === 0} onClick={apply}>
                    {busy === "apply" ? "Applying" : "Apply Accepted"}
                  </Button>
                  {skipped.length || (accepted.length && acceptedSaving < proposal.targetCents) ? (
                    <Button type="button" variant="outline" className="pointer-coarse:h-11" disabled={busy !== null} onClick={() => run({ target, roomIds, keepRoomBudgets }, true)}>
                      Find Other Swaps
                    </Button>
                  ) : null}
                  <button
                    type="button"
                    className="inline-flex min-h-11 items-center text-sm underline underline-offset-4 pointer-fine:min-h-0"
                    onClick={() => {
                      setProposal(null);
                      setDecisions({});
                    }}
                  >
                    Keep My Selections
                  </button>
                </div>
              </>
            )}
          </section>
        ) : null}
      </Panel>
    </div>
  );
}
