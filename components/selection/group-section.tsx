"use client";

import { BadgeCheck, Check, CircleDashed, Clock, Lock, MoreHorizontal, Plus, Truck, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { saveRoomQuantities } from "@/app/(app)/projects/[projectId]/schedule/actions";
import { addSuggestedSlots, chooseOption, setSlotQuantity, suggestRoomSlots } from "@/app/(app)/projects/selection-actions";
import { FormError, genericFailure } from "@/components/form/field";
import { HelpTip } from "@/components/help-tip";
import { budgetUse } from "@/components/projects/budget-bar";
import { SaveTemplate } from "@/components/sourcing/save-template";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { formatDate } from "@/lib/format";
import { scheduleOrderBy } from "@/lib/planning/rules";
import { formatMoney, formatPercent } from "@/lib/pricing/money";
import { ACTIONS_WIDTH, fieldKeyOfColumn, tableMinWidth, type ColumnDef } from "@/lib/selection/columns";
import { formatFieldValue } from "@/lib/selection/custom-fields";
import { setRoomQuantity } from "@/lib/selection/locations";
import { asScheduleType, categoryLabel, scheduleTypeLabels } from "@/lib/selection/schedule-types";
import type { Group, Layout } from "@/lib/selection/views";
import { chosenOption, itemStatus, lineFigures, parseQuantity, spentAgainstBudget, statusLabels, sumLines, type ItemStatus, type Line } from "@/lib/selection/view-model";
import { cn } from "@/lib/utils";
import { IconButton, quietLink, textAction, Thumb } from "./bits";
import { ItemForm } from "./item-form";
import { rebalanceRoom } from "./rebalance-panel";
import { useSchedule } from "./schedule-context";

const statusIcons: Record<ItemStatus, typeof Check> = { not_chosen: CircleDashed, chosen: Check, locked: Lock, approved: BadgeCheck, ordered: Truck };
const menuItem = "min-h-9 px-2.5 pointer-coarse:min-h-11";
const leadText = (days: number | null | undefined) => (days == null ? "" : days % 7 === 0 && days >= 14 ? `${days / 7} weeks` : days === 1 ? "1 day" : `${days} days`);

export function StatusText({ status, className }: { status: ItemStatus; className?: string }) {
  const Icon = statusIcons[status];
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-[13px] whitespace-nowrap", status === "not_chosen" ? "text-muted-foreground" : "text-foreground/85", className)}>
      <Icon aria-hidden className="size-3.5 shrink-0" strokeWidth={1.8} />
      {statusLabels[status]}
    </span>
  );
}

/** The text action that changes with where an item is up to: find products, choose one, or change the choice. */
export function lineAction(line: Pick<Line, "item" | "home" | "room">) {
  const { item } = line;
  // A line for a room the item is only used in says so, so each action on the page has its own name.
  const where = line.home ? "" : ` in ${line.room.name}`;
  if (chosenOption(item)) return { text: "Change", label: `Change the product for ${item.name}${where}`, find: false };
  if (item.options.length) return { text: "Choose", label: `Choose a product for ${item.name}${where}`, find: false };
  return { text: "Find Products", label: `Find products for ${item.name}${where}`, find: true };
}

/** How many of an item, changed in place. Enter or leaving the box saves it, Escape puts it back. */
function QtyInput({ line, byRoom }: { line: Line; byRoom: boolean }) {
  const { projectId, change } = useSchedule();
  const { item } = line;
  const [draft, setDraft] = useState(String(line.quantity));
  const commit = () => {
    // A room can be set to none when the item is also in other rooms. That takes it out of this room.
    const none = draft.trim() === "0" && (!line.home || item.placements.length > 0);
    const typed = none ? 0 : parseQuantity(draft);
    if (typed == null) {
      setDraft(String(line.quantity));
      return void toast.error("Enter a quantity between 1 and 200");
    }
    setDraft(String(typed));
    if (typed === line.quantity) return;
    if (!item.placements.length && line.home) return change({ kind: "quantity", itemId: item.id, quantity: typed }, () => setSlotQuantity(projectId, item.id, typed));
    if (!byRoom) return;
    const result = setRoomQuantity(item.roomId, item.quantity, item.placements, line.room.id, typed);
    if (!result.ok) {
      setDraft(String(line.quantity));
      return void toast.error(result.error);
    }
    const entries = [{ roomId: item.roomId, quantity: result.total - result.placements.reduce((n, p) => n + p.quantity, 0) }, ...result.placements];
    change({ kind: "quantity", itemId: item.id, quantity: result.total, placements: result.placements }, () => saveRoomQuantities(projectId, item.id, entries));
  };
  return (
    <input
      type="text"
      inputMode="numeric"
      autoComplete="off"
      aria-label={line.home ? `Quantity of ${item.name}` : `Quantity of ${item.name} in ${line.room.name}`}
      value={draft}
      maxLength={3}
      onChange={(e) => setDraft(e.target.value)}
      onFocus={(e) => e.target.select()}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") setDraft(String(line.quantity));
      }}
      className="h-8 w-11 rounded-md border border-transparent bg-transparent text-center text-sm outline-none transition-colors hover:border-input focus:border-ring focus:bg-card focus:ring-3 focus:ring-ring/40 pointer-coarse:h-11 pointer-coarse:w-12 pointer-coarse:border-input"
    />
  );
}

// Where each column sits when the table is too narrow and every item becomes a two line row.
const narrowPlace: Record<string, string> = {
  image: "@max-[50rem]:col-start-1 @max-[50rem]:row-start-1 @max-[50rem]:self-start",
  item: "@max-[50rem]:col-span-3 @max-[50rem]:col-start-2 @max-[50rem]:row-start-1",
  price: "@max-[50rem]:col-start-5 @max-[50rem]:row-start-1 @max-[50rem]:self-start",
  options: "@max-[50rem]:col-span-2 @max-[50rem]:col-start-1 @max-[50rem]:row-start-2",
  qty: "@max-[50rem]:col-start-3 @max-[50rem]:row-start-2",
};

function ItemRow({ line, columns, layout, byRoom }: { line: Line; columns: ColumnDef[]; layout: Layout; byRoom: boolean }) {
  const { projectId, fields, view, change, openItem } = useSchedule();
  const { item } = line;
  const f = lineFigures(item, line.quantity);
  const status = itemStatus(item);
  const chosen = f.chosen;
  // The last day to order it and still have it for installation. Worked out here so a new choice shows at once.
  const orderBy = scheduleOrderBy({ chosen: Boolean(chosen), ordered: item.ordered, leadTimeDays: chosen?.leadTimeDays ?? null, shiftDays: item.orderByShift, planning: view.planning });
  const count = item.options.length;
  const action = lineAction(line);
  const dense = layout === "list";
  const hasCode = columns.some((c) => c.key === "code");
  const hasImage = columns.some((c) => c.key === "image");
  const hasOptions = columns.some((c) => c.key === "options");
  const hasPrice = columns.some((c) => c.key === "price");
  const multi = item.placements.length > 0;
  const money = (cents: number | null) => (cents == null ? null : formatMoney(cents));
  // Columns that have no place of their own on a narrow screen are listed under the item instead.
  const tucked = columns.filter((c) => !narrowPlace[c.key] && !["code", "status", "notes"].includes(c.key));

  const plain = (key: string): string => {
    const fieldKey = fieldKeyOfColumn(key);
    if (fieldKey) {
      const field = fields.find((x) => x.key === fieldKey);
      return field ? formatFieldValue(field, item.custom[fieldKey]) : "";
    }
    switch (key) {
      case "code":
        return item.docCode ?? "";
      case "room":
        return view.rooms.find((r) => r.id === item.roomId)?.name ?? "";
      case "supplier":
        return chosen?.supplierName ?? "";
      case "brand":
        return chosen?.brand ?? "";
      case "sku":
        return chosen?.sku ?? "";
      case "category":
        return categoryLabel(item.category) ?? "";
      case "type":
        return scheduleTypeLabels[asScheduleType(item.scheduleType)];
      case "revision":
        return item.revision ?? "";
      case "lead":
        return leadText(chosen?.leadTimeDays);
      case "orderBy":
        return orderBy.text;
      case "notes":
        return item.notes;
      case "each":
        return money(f.eachCents) ?? "";
      case "costEach":
        return money(f.costEachCents) ?? "";
      case "cost":
        return money(f.costCents) ?? "";
      case "margin":
        return money(f.marginCents) ?? "";
      case "marginRate":
        return f.marginBps == null ? "" : formatPercent(f.marginBps);
      case "budgetShare":
        return f.totalCents != null && line.room.budgetCents ? formatPercent(Math.round((f.totalCents * 10000) / line.room.budgetCents)) : "";
      default:
        return "";
    }
  };

  const render = (key: string) => {
    switch (key) {
      case "image":
        return <Thumb src={chosen?.imageUrl ?? null} />;
      case "item":
        return (
          <div className="min-w-0">
            <p className="truncate">
              {item.docCode && !hasCode ? <span className="mr-1.5 text-xs text-muted-foreground">{item.docCode}</span> : null}
              <span className="font-medium">{item.name}</span>
              {dense && chosen ? <span className="text-[13px] text-muted-foreground @max-[50rem]:hidden">, {chosen.title}</span> : null}
            </p>
            {chosen ? (
              <p className={cn("line-clamp-2 text-[13px] leading-snug text-muted-foreground", dense && "@[50rem]:hidden")}>{[chosen.title, chosen.supplierName, chosen.brand && chosen.brand !== chosen.supplierName ? chosen.brand : null, chosen.locked ? "locked" : null].filter(Boolean).join(", ")}</p>
            ) : dense ? null : (
              <p className="text-[13px] text-muted-foreground">{count ? "Nothing chosen yet" : "No products yet"}</p>
            )}
            {!line.home ? (
              <p className="mt-0.5 text-xs text-muted-foreground">Also used here. Belongs to {view.rooms.find((r) => r.id === item.roomId)?.name ?? "another room"}.</p>
            ) : multi && byRoom ? (
              <p className="mt-0.5 text-xs text-muted-foreground">
                {line.quantity} here, {item.quantity} across {item.placements.length + 1} rooms
              </p>
            ) : multi ? (
              <p className="mt-0.5 text-xs text-muted-foreground">Across {item.placements.length + 1} rooms</p>
            ) : null}
            {item.components.length && line.home ? <p className="mt-0.5 text-xs text-muted-foreground">Made from {item.components.length === 1 ? "1 component" : `${item.components.length} components`}</p> : null}
            {status === "locked" || status === "approved" || status === "ordered" ? <StatusText status={status} className="mt-0.5 text-xs @[50rem]:hidden" /> : null}
            {tucked.length ? (
              <p className="mt-0.5 text-xs text-muted-foreground @[50rem]:hidden">
                {tucked
                  .map((c) => [c.label, plain(c.key)] as const)
                  .filter(([, value]) => value)
                  .map(([label, value]) => `${label} ${value}`)
                  .join(", ")}
              </p>
            ) : null}
            {!hasPrice && f.totalCents != null ? <p className="mt-0.5 text-xs @[50rem]:hidden">{formatMoney(f.totalCents)}</p> : null}
            {chosen?.warning ? <p className="mt-0.5 text-xs font-medium text-destructive">{chosen.warning}</p> : null}
            {chosen?.late && !dense ? (
              <p className="mt-0.5 flex items-start gap-1 text-xs text-muted-foreground">
                <Clock aria-hidden className="mt-px size-3 shrink-0" />
                <span>Arrives after the target date. {chosen.late}</span>
              </p>
            ) : null}
            {chosen?.fit ? (
              <p className={cn("mt-0.5 flex items-start gap-1 text-xs", chosen.fit.status === "will_not_fit" ? "text-destructive" : "text-muted-foreground")}>
                <TriangleAlert aria-hidden className="mt-px size-3 shrink-0" />
                <span>
                  {chosen.fit.text}{" "}
                  <Link href={`/projects/${projectId}/fit`} className="underline underline-offset-2">
                    Fit Check
                  </Link>
                </span>
              </p>
            ) : null}
          </div>
        );
      case "options":
        return (
          <button type="button" aria-label={`${count} ${count === 1 ? "Option" : "Options"}${line.home ? "" : ` for ${item.name} in ${line.room.name}`}`} className={cn(textAction, "justify-center font-normal text-muted-foreground hover:text-foreground @[50rem]:min-w-8 @[50rem]:px-1")} onClick={() => openItem(item.id)}>
            <span className={cn(count ? "font-medium text-foreground" : "")}>{count}</span>
            <span className="@[50rem]:hidden">{count === 1 ? "Option" : "Options"}</span>
          </button>
        );
      case "qty":
        return (
          <span className="inline-flex items-center gap-1">
            <span aria-hidden className="text-xs text-muted-foreground @[50rem]:hidden">
              Qty
            </span>
            {multi && !byRoom ? (
              <button type="button" className={cn(textAction, "justify-center px-2 font-normal")} aria-label={`${item.quantity} of ${item.name} across ${item.placements.length + 1} rooms`} onClick={() => openItem(item.id, { tab: "rooms" })}>
                {item.quantity}
              </button>
            ) : (
              <QtyInput key={line.quantity} line={line} byRoom={byRoom} />
            )}
          </span>
        );
      case "price":
        return f.totalCents == null ? (
          <span className="text-muted-foreground">{chosen ? "No price" : ""}</span>
        ) : (
          <>
            <span className="block font-medium">{formatMoney(f.totalCents)}</span>
            {line.quantity > 1 && !dense ? <span className="block text-xs text-muted-foreground">{formatMoney(f.eachCents)} each</span> : null}
          </>
        );
      case "cost":
        return f.costCents == null ? null : (
          <>
            <span className="block">{formatMoney(f.costCents)}</span>
            {line.quantity > 1 && !dense && !columns.some((c) => c.key === "costEach") ? <span className="block text-xs text-muted-foreground">{formatMoney(f.costEachCents)} each</span> : null}
          </>
        );
      case "margin":
        return f.marginCents == null ? null : (
          <>
            <span className="block">{formatMoney(f.marginCents)}</span>
            {f.marginBps != null && !dense && !columns.some((c) => c.key === "marginRate") ? <span className="block text-xs text-muted-foreground">{formatPercent(f.marginBps)}</span> : null}
          </>
        );
      case "orderBy":
        return orderBy.text ? (
          <span data-guide="planning.order-by" title={orderBy.date ? `Order by ${formatDate(orderBy.date)} to arrive by installation` : undefined} className={cn("block text-[13px]", orderBy.state === "passed" || orderBy.state === "soon" ? "font-medium text-foreground" : "text-foreground/75")}>
            {orderBy.text}
          </span>
        ) : null;
      case "status":
        return <StatusText status={status} />;
      default: {
        const value = plain(key);
        const fieldKey = fieldKeyOfColumn(key);
        const field = fieldKey ? fields.find((x) => x.key === fieldKey) : null;
        if (field?.kind === "link" && value)
          return (
            <a href={value} target="_blank" rel="noreferrer" className="block truncate underline underline-offset-2">
              Open Link
            </a>
          );
        return <span className={cn("block text-[13px]", key === "notes" ? "line-clamp-2" : "truncate")}>{value}</span>;
      }
    }
  };

  return (
    <tr
      className={cn(
        "border-t border-border/60 transition-colors hover:bg-foreground/[0.02] @max-[50rem]:grid @max-[50rem]:items-center @max-[50rem]:gap-x-3 @max-[50rem]:gap-y-1 @max-[50rem]:px-4 @max-[50rem]:py-3 sm:@max-[50rem]:px-5",
        hasImage ? "@max-[50rem]:grid-cols-[2.75rem_auto_auto_minmax(0,1fr)_auto]" : "@max-[50rem]:grid-cols-[0px_auto_auto_minmax(0,1fr)_auto]",
      )}
    >
      {columns.map((c, i) => (
        <td
          key={c.key}
          className={cn(
            "px-2 align-middle @max-[50rem]:block @max-[50rem]:p-0",
            dense ? "py-1" : "py-2",
            i === 0 && "@[50rem]:pl-5",
            c.align === "right" && "text-right",
            c.align === "center" && "@[50rem]:text-center",
            narrowPlace[c.key] ?? "@max-[50rem]:hidden",
            c.key === "item" && !hasImage && "@max-[50rem]:col-start-1 @max-[50rem]:col-span-4",
            c.key === "qty" && !hasOptions && "@max-[50rem]:col-start-1 @max-[50rem]:col-span-2",
          )}
        >
          {render(c.key)}
        </td>
      ))}
      <td className={cn("pl-0 text-right align-middle @[50rem]:pr-2.5 @max-[50rem]:col-span-2 @max-[50rem]:col-start-4 @max-[50rem]:row-start-2 @max-[50rem]:block @max-[50rem]:p-0", dense ? "py-0.5" : "py-2")}>
        <span className="inline-flex items-center justify-end gap-0.5">
          <button type="button" className={cn(textAction, "px-1.5 whitespace-nowrap")} aria-label={action.label} onClick={() => openItem(item.id, { find: action.find })}>
            {action.text}
          </button>
          <DropdownMenu>
            <DropdownMenuTrigger render={<IconButton label={`More actions for ${item.name}${line.home ? "" : ` in ${line.room.name}`}`} />}>
              <MoreHorizontal aria-hidden />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuItem className={menuItem} onClick={() => openItem(item.id, { tab: "details" })}>
                Edit Item
              </DropdownMenuItem>
              {chosen ? (
                <DropdownMenuItem className={menuItem} onClick={() => change({ kind: "choose", itemId: item.id, optionId: chosen.id, locked: !chosen.locked }, () => chooseOption(projectId, item.id, chosen.id, !chosen.locked), chosen.locked ? "Unlocked" : "Locked")}>
                  {chosen.locked ? "Unlock" : "Lock This Choice"}
                </DropdownMenuItem>
              ) : null}
              {count ? (
                <DropdownMenuItem className={menuItem} onClick={() => openItem(item.id, { find: true })}>
                  Find More Products
                </DropdownMenuItem>
              ) : null}
              {view.rooms.length > 1 ? (
                <DropdownMenuItem className={menuItem} onClick={() => openItem(item.id, { tab: "rooms" })}>
                  Use in Other Rooms
                </DropdownMenuItem>
              ) : null}
              <DropdownMenuSeparator />
              <DropdownMenuItem className={menuItem} variant="destructive" onClick={() => openItem(item.id, { remove: true })}>
                Remove Item
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </span>
      </td>
    </tr>
  );
}

function LinesTable({ lines, columns, layout, byRoom }: { lines: Line[]; columns: ColumnDef[]; layout: Layout; byRoom: boolean }) {
  const minWidth = tableMinWidth(columns);
  const { canSeeCosts } = useSchedule();
  const sums = sumLines(lines);
  const total = (key: string) => (key === "price" ? sums.sellCents : key === "cost" ? sums.costCents : key === "margin" ? sums.marginCents : null);
  const firstMoney = columns.findIndex((c) => c.money);
  return (
    // A table with many columns scrolls sideways inside its own box, never the page.
    <div className="relative @[50rem]:overflow-x-auto" data-scroll-x>
      <table className="w-full table-fixed text-sm @max-[50rem]:block @[50rem]:min-w-(--table-min)" style={{ ["--table-min" as string]: `${minWidth}rem` }}>
        <colgroup className="@max-[50rem]:hidden">
          {columns.map((c) => (
            <col key={c.key} style={{ width: c.width ? `${c.width}rem` : undefined }} />
          ))}
          <col style={{ width: `${ACTIONS_WIDTH}rem` }} />
        </colgroup>
        <thead className="@max-[50rem]:sr-only">
          <tr className="text-[11px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">
            {columns.map((c, i) => (
              <th key={c.key} scope="col" data-guide={c.key === "orderBy" ? "planning.order-by-column" : undefined} className={cn("px-2 pt-2.5 pb-1.5 font-semibold", i === 0 && "pl-5", c.align === "right" ? "text-right" : c.align === "center" ? "text-center" : "text-left")}>
                {c.hideLabel ? <span className="sr-only">{c.label}</span> : c.label}
              </th>
            ))}
            <th scope="col" className="px-2">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody className="@max-[50rem]:block">
          {lines.map((line) => (
            <ItemRow key={line.key} line={line} columns={columns} layout={layout} byRoom={byRoom} />
          ))}
        </tbody>
        {layout === "financial" && firstMoney > 0 && sums.units ? (
          <tfoot className="@max-[50rem]:hidden">
            <tr className="border-t border-border font-medium">
              <td colSpan={firstMoney} className="py-2 pr-2 pl-5 text-[13px]">
                Total
              </td>
              {columns.slice(firstMoney).map((c) => (
                <td key={c.key} className="px-2 py-2 text-right">
                  {c.key === "marginRate" && canSeeCosts && sums.sellExGstCents > 0 ? formatPercent(Math.round((sums.marginCents * 10000) / sums.sellExGstCents)) : total(c.key) == null ? "" : formatMoney(total(c.key))}
                </td>
              ))}
              <td />
            </tr>
          </tfoot>
        ) : null}
      </table>
    </div>
  );
}

/** Items as large pictures, for looking over a room. Items with nothing chosen yet are listed in one line underneath. */
function LinesCards({ lines }: { lines: Line[] }) {
  const { openItem } = useSchedule();
  const chosen = lines.filter((l) => chosenOption(l.item));
  const waiting = lines.filter((l) => !chosenOption(l.item));
  return (
    <div className="grid gap-4 px-4 py-4 sm:px-5">
      {chosen.length ? (
        <ul className="grid grid-cols-2 gap-x-4 gap-y-5 @[36rem]:grid-cols-3 @[50rem]:grid-cols-4">
          {chosen.map((line) => {
            const f = lineFigures(line.item, line.quantity);
            const option = f.chosen!;
            return (
              <li key={line.key} className="min-w-0">
                <button type="button" aria-label={`Open ${line.item.name}`} className="group block w-full rounded-xl text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50" onClick={() => openItem(line.item.id)}>
                  {option.imageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element -- supplier's own product image
                    <img src={option.imageUrl} alt="" referrerPolicy="no-referrer" loading="lazy" className="aspect-square w-full rounded-xl bg-muted object-cover transition-opacity group-hover:opacity-90" />
                  ) : (
                    <span className="flex aspect-square w-full items-center justify-center rounded-xl bg-muted/70 text-xs text-muted-foreground">No picture</span>
                  )}
                  <span className="mt-2 block truncate text-sm">
                    {line.item.docCode ? <span className="mr-1.5 text-xs text-muted-foreground">{line.item.docCode}</span> : null}
                    <span className="font-medium">{line.item.name}</span>
                  </span>
                  <span className="block truncate text-[13px] text-muted-foreground">{option.title}</span>
                  <span className="block truncate text-[13px] text-muted-foreground">{option.supplierName}</span>
                  <span className="mt-1 flex flex-wrap items-baseline justify-between gap-x-2 text-sm">
                    <span>{f.totalCents == null ? "No price" : line.quantity > 1 ? `${line.quantity} at ${formatMoney(f.eachCents)}` : formatMoney(f.totalCents)}</span>
                    <StatusText status={itemStatus(line.item)} className="text-xs" />
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
      {waiting.length ? (
        <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
          <span>Still to choose:</span>
          {waiting.map((line) => {
            const action = lineAction(line);
            return (
              <button key={line.key} type="button" className={textAction} aria-label={action.label} onClick={() => openItem(line.item.id, { find: action.find })}>
                {line.item.name}
              </button>
            );
          })}
        </p>
      ) : null}
    </div>
  );
}

type Idea = { name: string; quantity: number; searchTerms: string; on: boolean };

/**
 * One group of the schedule. Grouped by room it carries the room's totals against budget and the room's own actions.
 * Grouped any other way it shows the group's name and what it adds up to.
 */
export function GroupSection({ group, columns, layout, narrowed }: { group: Group; columns: ColumnDef[]; layout: Layout; /** A schedule or filter is hiding some items, so an empty group is not really empty. */ narrowed: boolean }) {
  const { projectId, canSeeCosts, view, refresh } = useSchedule();
  const room = group.room;
  const [adding, setAdding] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const [ideas, setIdeas] = useState<Idea[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [template, setTemplate] = useState(false);

  const sums = sumLines(group.lines);
  const spent = spentAgainstBudget(sums, view.gstInclusive);
  const use = budgetUse(spent, room?.budgetCents ?? null);
  const late = group.lines.filter((l) => l.item.options.some((o) => o.selected && o.late)).length;
  const empty = group.lines.length === 0;
  const pdf = (copy: string) => `/api/projects/${projectId}/schedule-pdf?copy=${copy}&room=${room?.id}`;

  async function suggest() {
    if (!room) return;
    setError(null);
    setSuggesting(true);
    const result = await suggestRoomSlots(projectId, room.id).catch(() => null);
    setSuggesting(false);
    if (!result) return setError(genericFailure);
    if (!result.ok) return setError(result.formError);
    if (!result.suggestions.length) return setError("No further items to suggest for this room.");
    setIdeas(result.suggestions.map((s) => ({ ...s, on: true })));
  }

  async function addIdeas() {
    if (!room) return;
    const chosen = (ideas ?? []).filter((i) => i.on).map(({ name, quantity, searchTerms }) => ({ name, quantity, searchTerms }));
    if (!chosen.length) return setError("Tick at least one item to add.");
    const result = await addSuggestedSlots(projectId, room.id, chosen).catch(() => null);
    if (!result?.ok) return setError(result?.formError ?? genericFailure);
    toast.success(result.added === 1 ? "1 item added" : `${result.added} items added`);
    setIdeas(null);
    refresh();
  }

  return (
    <section id={`room-${group.key}`} aria-label={group.label} className="scroll-mt-[calc(var(--tabs-top,0px)+var(--tabs-h,0px)+var(--schedule-bar,7rem)+0.75rem)] border-t border-border first:border-t-0">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-1 bg-foreground/[0.025] py-2.5 pr-2 pl-4 sm:pl-5">
        <h2 className="min-w-0 truncate font-heading text-[1.3rem] leading-tight">{group.label}</h2>
        {room && empty && !adding && !ideas ? (
          <p className="flex flex-wrap items-center gap-x-3 text-sm text-muted-foreground">
            <span>{narrowed ? "Nothing here on this schedule." : "Nothing listed yet."}</span>
            <button type="button" className={textAction} aria-label={`Add an item to ${room.name}`} onClick={() => setAdding(true)}>
              Add an Item
            </button>
            {narrowed ? null : (
              <button type="button" className={textAction} aria-label={`Suggest items for ${room.name}`} disabled={suggesting} onClick={suggest}>
                {suggesting ? "Suggesting" : "Suggest Items for This Room"}
              </button>
            )}
          </p>
        ) : null}
        <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-x-4 gap-y-1">
          {late ? (
            <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
              <Clock aria-hidden className="size-3.5" />
              {late === 1 ? "1 item arrives after the target date" : `${late} items arrive after the target date`}
            </span>
          ) : null}
          {canSeeCosts && sums.units ? <span className="text-xs whitespace-nowrap text-muted-foreground max-sm:hidden">Margin {formatMoney(sums.marginCents)}</span> : null}
          {room ? (
            empty && room.budgetCents == null ? null : (
              <span className="grid min-w-0 gap-1">
                <span className={cn("truncate text-[13px]", use.over ? "font-medium text-destructive" : "text-muted-foreground")}>{empty ? `Budget ${formatMoney(room.budgetCents)}` : use.text}</span>
                {!empty && use.share != null ? (
                  <span aria-hidden className="block h-[3px] w-full min-w-36 overflow-hidden rounded-full bg-foreground/10">
                    <span className={cn("block h-full rounded-full transition-[width] duration-300", use.over ? "bg-destructive" : "bg-foreground/70")} style={{ width: `${use.share}%` }} />
                  </span>
                ) : null}
              </span>
            )
          ) : (
            <span className="text-[13px] whitespace-nowrap text-muted-foreground">
              {group.lines.length === 1 ? "1 item" : `${group.lines.length} items`}, {formatMoney(spent)} selected
            </span>
          )}
          {room ? (
            <span className="inline-flex items-center gap-0.5">
              {empty ? null : (
                <button type="button" className={cn(textAction, "px-1.5 whitespace-nowrap")} aria-label={`Add an item to ${room.name}`} onClick={() => setAdding(true)}>
                  <Plus aria-hidden className="size-3.5" />
                  Add an Item
                </button>
              )}
              <DropdownMenu>
                <DropdownMenuTrigger render={<IconButton label={`${room.name} actions`} />}>
                  <MoreHorizontal aria-hidden />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-60">
                  <DropdownMenuItem className={menuItem} onClick={() => setAdding(true)}>
                    Add an Item
                  </DropdownMenuItem>
                  <DropdownMenuItem className={menuItem} disabled={suggesting} onClick={suggest}>
                    Suggest Items for This Room
                  </DropdownMenuItem>
                  {use.over ? (
                    <DropdownMenuItem className={menuItem} onClick={() => rebalanceRoom(room.id)}>
                      Rebalance This Room
                    </DropdownMenuItem>
                  ) : null}
                  {room.items.length ? (
                    <DropdownMenuItem className={menuItem} onClick={() => setTemplate(true)}>
                      Save as a Template
                    </DropdownMenuItem>
                  ) : null}
                  <DropdownMenuItem className={menuItem} render={<Link href={`/projects/${projectId}/fit`} />}>
                    Fit Check
                  </DropdownMenuItem>
                  {sums.chosen ? (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuGroup>
                        <DropdownMenuLabel className="px-2.5">Download {room.name} Schedule</DropdownMenuLabel>
                        <DropdownMenuItem className={menuItem} render={<a href={pdf("client")} download />}>
                          Client Copy
                        </DropdownMenuItem>
                        {canSeeCosts ? (
                          <DropdownMenuItem className={menuItem} render={<a href={pdf("studio")} download />}>
                            Studio Copy
                          </DropdownMenuItem>
                        ) : null}
                        <DropdownMenuItem className={menuItem} render={<a href={pdf("trade")} download />}>
                          Trade Copy
                        </DropdownMenuItem>
                      </DropdownMenuGroup>
                    </>
                  ) : null}
                </DropdownMenuContent>
              </DropdownMenu>
            </span>
          ) : null}
        </div>
      </header>

      {empty ? null : layout === "cards" ? (
        <LinesCards lines={group.lines} />
      ) : (
        <LinesTable lines={group.lines} columns={columns} layout={layout} byRoom={Boolean(room)} />
      )}

      {room && (adding || ideas || error) ? (
        <div className="grid gap-4 border-t border-border/60 px-4 py-4 sm:px-5">
          {ideas ? (
            <fieldset className="grid gap-3">
              <legend className="mb-2 flex items-center gap-2 text-sm font-semibold">
                Suggested for {room.name} <HelpTip tip="schedule.suggest" />
              </legend>
              <ul className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
                {ideas.map((idea, i) => (
                  <li key={idea.name}>
                    <label className="flex min-h-9 items-center gap-3 text-sm pointer-coarse:min-h-11">
                      <input type="checkbox" className="size-4 accent-[var(--foreground)]" checked={idea.on} onChange={() => setIdeas((list) => list!.map((x, j) => (j === i ? { ...x, on: !x.on } : x)))} />
                      <span>
                        {idea.name}
                        {idea.quantity > 1 ? `, quantity ${idea.quantity}` : ""}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
              <div className="flex flex-wrap items-center gap-4">
                <Button type="button" onClick={addIdeas}>
                  Add Ticked Items
                </Button>
                <button type="button" className={quietLink} onClick={() => setIdeas(null)}>
                  Cancel
                </button>
              </div>
            </fieldset>
          ) : null}
          <FormError message={error} />
          {adding ? <ItemForm roomId={room.id} item={null} onDone={() => setAdding(false)} /> : null}
        </div>
      ) : null}

      {room && template ? <SaveTemplate source={{ kind: "room", projectId, roomId: room.id }} suggestedName={room.name} label={`Save ${room.name} as a Template`} control={{ open: template, onOpenChange: setTemplate }} /> : null}
    </section>
  );
}
