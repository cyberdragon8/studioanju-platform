"use client";

import { Check, Clock, Lock, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useId, useState } from "react";
import { chooseOption, deleteSlot, removeOption } from "@/app/(app)/projects/selection-actions";
import { Button } from "@/components/ui/button";
import { ConfirmInline } from "@/components/ui/confirm-inline";
import { VariationPrompt } from "@/components/variations/variation-forms";
import { formatMoney, formatPercent } from "@/lib/pricing/money";
import { itemStatus, marginRate, statusLabels, type ItemView, type OptionView, type RoomView } from "@/lib/selection/view-model";
import { cn } from "@/lib/utils";
import { quietLink } from "./bits";
import { Drawer } from "./drawer";
import { ComponentsPanel } from "./components-panel";
import { ItemForm, OptionSearch } from "./item-form";
import { RoomsPanel } from "./rooms-panel";
import { useSchedule, type DrawerTab } from "./schedule-context";

type Held = { toOptionId: string | null; proceedLabel: string; run: () => void };

const leadText = (days: number | null) => (days == null ? null : `about ${days} days`);

function OptionCard({ item, option, guard }: { item: ItemView; option: OptionView; guard: (toOptionId: string | null, proceedLabel: string, run: () => void) => void }) {
  const { projectId, canSeeCosts, change } = useSchedule();
  const o = option;
  const rate = marginRate(o.marginCents, o.sellCents);
  const choose = (optionId: string | null, locked: boolean, done: string) => change({ kind: "choose", itemId: item.id, optionId, locked }, () => chooseOption(projectId, item.id, optionId, locked), done);
  const remove = () => change({ kind: "removeOption", itemId: item.id, optionId: o.id }, () => removeOption(projectId, item.id, o.id));

  return (
    <li className={cn("flex flex-col overflow-hidden rounded-xl bg-card", o.selected ? "ring-2 ring-foreground" : "ring-1 ring-foreground/[0.08]")}>
      {o.imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- our stored copy of the product picture
        <img src={o.imageUrl} alt="" referrerPolicy="no-referrer" loading="lazy" className="aspect-[4/3] w-full bg-muted object-cover" />
      ) : (
        <span className="flex aspect-[4/3] w-full items-center justify-center bg-muted text-xs text-muted-foreground">No image</span>
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-1 p-4">
        <p className="leading-snug">
          <a href={`/catalogue/${o.productId}`} className="font-medium underline-offset-4 hover:underline">
            {o.title}
          </a>
        </p>
        <p className="text-[13px] text-muted-foreground">{[o.supplierName, o.brand, o.sku ? `code ${o.sku}` : null, leadText(o.leadTimeDays)].filter(Boolean).join(", ")}</p>
        <p className="mt-1 text-sm">
          {o.sellCents == null ? <span className="font-medium">Price on Application</span> : <span className="font-medium">{formatMoney(o.sellCents)} each</span>}
          {canSeeCosts && o.costCents != null ? <span className="text-muted-foreground">, costs you {formatMoney(o.costCents)}</span> : null}
          {canSeeCosts && o.marginCents != null ? <span className="text-muted-foreground">, margin {formatMoney(o.marginCents)}{rate == null ? "" : ` (${formatPercent(rate)})`}</span> : null}
        </p>
        <p className="text-[13px] text-muted-foreground">Style fit {o.fitScore} of 100</p>
        {o.reason ? <p className="text-[13px] leading-snug text-muted-foreground">{o.reason}</p> : null}
        {o.warning ? (
          <p className="flex items-start gap-1.5 text-[13px] font-medium text-destructive">
            <TriangleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0" />
            {o.warning}
          </p>
        ) : null}
        {o.late ? (
          <p className="flex items-start gap-1.5 text-[13px] text-muted-foreground">
            <Clock aria-hidden className="mt-0.5 size-3.5 shrink-0" />
            <span>
              <span className="font-medium text-foreground">Arrives after the target date.</span> {o.late}
            </span>
          </p>
        ) : null}
        {o.fit ? (
          <p className={cn("flex items-start gap-1.5 text-[13px]", o.fit.status === "will_not_fit" ? "text-destructive" : "text-muted-foreground")}>
            <TriangleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0" />
            <span>
              <span className="font-medium">{o.fit.label}.</span> {o.fit.text}
            </span>
          </p>
        ) : null}

        <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-1 pt-3">
          {o.selected ? (
            <>
              <span className="inline-flex items-center gap-1.5 text-sm font-medium">
                {o.locked ? <Lock aria-hidden className="size-3.5" /> : <Check aria-hidden className="size-3.5" />}
                {o.locked ? "Selected and Locked" : "Selected"}
              </span>
              <button type="button" className={quietLink} onClick={() => choose(o.id, !o.locked, o.locked ? "Unlocked" : "Locked")}>
                {o.locked ? "Unlock" : "Lock This Choice"}
              </button>
              <button type="button" className={quietLink} onClick={() => guard(null, "Clear Without a Variation", () => choose(null, false, "Selection cleared"))}>
                Clear Selection
              </button>
            </>
          ) : (
            <Button type="button" size="sm" className="pointer-coarse:h-11" aria-label={`Select ${o.title}`} onClick={() => guard(o.id, "Change Without a Variation", () => choose(o.id, false, "Selected"))}>
              Select
            </Button>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-muted-foreground">
          <a href={`/catalogue/similar?product=${o.productId}&project=${projectId}&slot=${item.id}`} className={quietLink} aria-label={`Find similar to ${o.title}`}>
            Find Similar
          </a>
          <ConfirmInline
            label="Remove Option"
            ariaLabel={`Remove option ${o.title}`}
            confirmLabel="Confirm Remove"
            message={o.selected ? `${o.title} is the selected choice. Removing it leaves ${item.name} with nothing selected, and clients will no longer see it.` : `${o.title} comes off the options for ${item.name}.`}
            onConfirm={() => (o.selected ? guard(null, "Remove Without a Variation", remove) : remove())}
          />
        </div>
      </div>
    </li>
  );
}

const tabLabels: Record<DrawerTab, string> = { options: "Options", details: "Details", rooms: "Rooms", components: "Components" };

/**
 * Everything about one item, in a drawer beside the schedule so the table stays put. Options are the products being
 * considered, as picture cards, with ways to find more. Details holds its code, schedule and specification. Rooms
 * holds how many are in each room, and Components what it is made from.
 */
export function OptionsDrawer({ room, item, finding, notice, tab, removing, onTab, onFind, onClose }: { room: RoomView | null; item: ItemView | null; finding: boolean; notice: string | null; tab: DrawerTab; /** Opened to remove the item, so it asks for confirmation straight away. */ removing: boolean; onTab: (tab: DrawerTab) => void; onFind: () => void; onClose: () => void }) {
  const { projectId, canSeeCosts, change, view } = useSchedule();
  // A change to an approved item that is waiting on the designer's answer: raise a variation, or go ahead.
  const [held, setHeld] = useState<Held | null>(null);
  const [confirming, setConfirming] = useState(removing);
  const tabsId = useId();
  if (!item || !room) return <Drawer open={false} onClose={onClose} title="Options">{null}</Drawer>;

  // Runs a change straight away, unless the client approved what is selected. Then it asks first.
  const guard = (toOptionId: string | null, proceedLabel: string, run: () => void) => (item.approved ? setHeld({ toOptionId, proceedLabel, run }) : run());
  const close = () => {
    setHeld(null);
    setConfirming(false);
    onClose();
  };
  const tabs: DrawerTab[] = ["options", "details", ...(view.rooms.length > 1 ? (["rooms"] as const) : []), ...(canSeeCosts ? (["components"] as const) : [])];
  const count: Partial<Record<DrawerTab, number>> = { options: item.options.length, rooms: item.placements.length ? item.placements.length + 1 : 0, components: item.components.length };

  return (
    <Drawer
      open
      onClose={close}
      eyebrow={room.name}
      title={item.name}
      description={
        <span>
          {[item.docCode, statusLabels[itemStatus(item)], `quantity ${item.quantity}`].filter(Boolean).join(", ")}
          {item.notes ? `. ${item.notes}` : ""}
        </span>
      }
      footer={
        tab === "details" ? null : (
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
            <button type="button" className={quietLink} onClick={() => onTab("details")}>
              Edit Item
            </button>
            {confirming ? (
              <>
                <button
                  type="button"
                  className={cn(quietLink, "font-medium text-destructive")}
                  onClick={() => {
                    setConfirming(false);
                    guard(null, "Remove Without a Variation", () => {
                      change({ kind: "removeItem", itemId: item.id }, () => deleteSlot(projectId, item.id), "Item removed");
                      close();
                    });
                  }}
                >
                  Confirm Remove
                </button>
                <button type="button" className={quietLink} onClick={() => setConfirming(false)}>
                  Keep
                </button>
              </>
            ) : (
              <button type="button" className={quietLink} onClick={() => setConfirming(true)}>
                Remove Item
              </button>
            )}
          </div>
        )
      }
    >
      <div role="tablist" aria-label="Parts of this item" className="-mt-1 mb-5 flex gap-5 border-b border-border/70">
        {tabs.map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            id={`${tabsId}-${t}`}
            aria-selected={tab === t}
            onClick={() => onTab(t)}
            className={cn("-mb-px inline-flex h-10 items-center gap-1.5 border-b-2 text-sm outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 pointer-coarse:h-11", tab === t ? "border-foreground font-semibold text-foreground" : "border-transparent font-medium text-muted-foreground hover:text-foreground")}
          >
            {tabLabels[t]}
            {count[t] ? <span className="text-xs font-normal text-muted-foreground">{count[t]}</span> : null}
          </button>
        ))}
      </div>

      <div role="tabpanel" aria-labelledby={`${tabsId}-${tab}`}>
        {held ? (
          <div className="mb-5">
            <VariationPrompt
              projectId={projectId}
              slotId={item.id}
              itemName={item.name}
              toOptionId={held.toOptionId}
              proceedLabel={held.proceedLabel}
              onCancel={() => setHeld(null)}
              onProceed={() => {
                held.run();
                setHeld(null);
              }}
            />
          </div>
        ) : null}
        {tab === "details" ? (
          <ItemForm key={item.id} roomId={room.id} item={item} onDone={() => onTab("options")} />
        ) : tab === "rooms" ? (
          <RoomsPanel key={`${item.id}:${item.quantity}:${item.placements.map((p) => `${p.roomId}=${p.quantity}`).join(",")}`} item={item} />
        ) : tab === "components" ? (
          <ComponentsPanel item={item} />
        ) : (
          <div className="grid gap-6">
            {notice ? (
              <p role="status" className="rounded-lg border-l-2 border-brand bg-card px-4 py-3 text-sm">
                {notice}
              </p>
            ) : null}

            {item.options.length ? (
              <ul aria-label={`Options for ${item.name}`} className="grid gap-4 sm:grid-cols-2">
                {item.options.map((o) => (
                  <OptionCard key={o.id} item={item} option={o} guard={guard} />
                ))}
              </ul>
            ) : finding ? null : (
              <p className="text-sm leading-relaxed text-muted-foreground">No products are being considered for this item yet. Find products that suit the room, or add one yourself below.</p>
            )}
            {finding ? (
              <p role="status" className="text-sm text-muted-foreground">
                Finding products in your catalogue that suit this room. This can take a few seconds.
              </p>
            ) : null}

            <section aria-label="Add products" className="grid gap-4 border-t border-border/70 pt-5">
              <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
                <div className="min-w-0">
                  <h3 className="font-sans text-sm font-semibold">Add Products</h3>
                  <p className="text-[13px] text-muted-foreground">Shortlist products from your catalogue that match the item and the room&apos;s style.</p>
                </div>
                <Button type="button" variant="outline" className="pointer-coarse:h-11" disabled={finding} onClick={onFind}>
                  {finding ? "Finding" : item.options.length ? "Find More Products" : "Find Products"}
                </Button>
              </div>
              <OptionSearch projectId={projectId} slotId={item.id} />
              {room ? (
                <p className="text-sm text-muted-foreground">
                  Want to look through everything?{" "}
                  <Link href={`/catalogue?project=${projectId}&room=${room.id}&slot=${item.id}`} data-guide="schedule.browse-catalogue" className="font-medium text-foreground underline underline-offset-4" aria-label={`Browse the catalogue for ${item.name}`}>
                    Browse the Catalogue
                  </Link>
                </p>
              ) : null}
              <p className="text-sm text-muted-foreground">
                Found it on a supplier&apos;s website?{" "}
                <Link href={`/catalogue/add-from-link?project=${projectId}&slot=${item.id}`} className="font-medium text-foreground underline underline-offset-4" aria-label={`Add a product from a link for ${item.name}`}>
                  Add From a Link
                </Link>
              </p>
            </section>
          </div>
        )}
      </div>
    </Drawer>
  );
}
