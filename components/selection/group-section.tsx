"use client";

import { ArrowLeftRight, BadgeCheck, Check, ChevronRight, CircleDashed, Clock, ListChecks, Lock, Minus, MoreHorizontal, Plus, Search, Truck, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useState, type CSSProperties, type ReactNode } from "react";
import { toast } from "sonner";
import { saveRoomQuantities } from "@/app/(app)/projects/[projectId]/schedule/actions";
import { addSuggestedSlots, chooseOption, setSlotQuantity, suggestRoomSlots } from "@/app/(app)/projects/selection-actions";
import { FormError, genericFailure } from "@/components/form/field";
import { HelpTip } from "@/components/help-tip";
import { budgetUse } from "@/components/projects/budget-bar";
import { quietAction, smallAction } from "@/components/projects/workspace/ui";
import { SaveTemplate } from "@/components/sourcing/save-template";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { formatDate } from "@/lib/format";
import { scheduleOrderBy } from "@/lib/planning/rules";
import { formatMoney, formatPercent } from "@/lib/pricing/money";
import { columnDefs, fieldKeyOfColumn, type ColumnDef } from "@/lib/selection/columns";
import { formatFieldValue } from "@/lib/selection/custom-fields";
import { budgetMeter, isEmptyCell, moneyCell, percentCell } from "@/lib/selection/grid-columns";
import { setRoomQuantity } from "@/lib/selection/locations";
import { asScheduleType, categoryLabel, scheduleTypeLabels } from "@/lib/selection/schedule-types";
import { lineRisks, type Group, type Layout } from "@/lib/selection/views";
import { chosenOption, itemStatus, lineFigures, parseQuantity, spentAgainstBudget, statusLabels, sumLines, type ItemStatus, type ItemView, type Line } from "@/lib/selection/view-model";
import { cn } from "@/lib/utils";
import { IconButton, NoFigure, quietLink, smallButton, textAction, Thumb } from "./bits";
import { ItemForm } from "./item-form";
import { rebalanceRoom } from "./rebalance-panel";
import { meterFill, meterText } from "./room-nav";
import { useSchedule } from "./schedule-context";
import { POA_LABEL } from "@/lib/pricing/poa";

const statusIcons: Record<ItemStatus, typeof Check> = { not_chosen: CircleDashed, chosen: Check, locked: Lock, approved: BadgeCheck, ordered: Truck };
// Colour carries where an item is up to, always beside its words and icon. Approved is good news, ordered is on its way.
const statusTones: Record<ItemStatus, string> = { not_chosen: "text-muted-foreground", chosen: "text-foreground/85", locked: "text-foreground/85", approved: "text-[var(--success)]", ordered: "text-slate" };
const menuItem = "min-h-9 px-2.5 pointer-coarse:min-h-11";
const leadText = (days: number | null | undefined) => (days == null ? "" : days % 7 === 0 && days >= 14 ? `${days / 7} weeks` : days === 1 ? "1 day" : `${days} days`);
// Where the bars that stay at the top end, so a room's own heading can stick just under them.
const stickTop = "top-[calc(var(--tabs-top,0px)+var(--tabs-h,0px)+1px+var(--schedule-bar,0px)+var(--schedule-head,0px))]";
const shortDate = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "short", timeZone: "UTC" });
const dayMonth = (date: string) => shortDate.format(new Date(`${date}T00:00:00Z`));

/** The columns shown across each row, and those moved under the item's name for want of room. */
export type ScheduleGrid = { shown: ColumnDef[]; tucked: ColumnDef[] };

export function StatusText({ status, className }: { status: ItemStatus; className?: string }) {
  const Icon = statusIcons[status];
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-[13px] font-medium whitespace-nowrap", statusTones[status], status === "not_chosen" && "font-normal", className)}>
      <Icon aria-hidden className="size-3.5 shrink-0" strokeWidth={1.9} />
      {statusLabels[status]}
    </span>
  );
}

/** The action that changes with where an item is up to: find products, choose one, or change the choice. */
export function lineAction(line: Pick<Line, "item" | "home" | "room">) {
  const { item } = line;
  // A line for a room the item is only used in says so, so each action on the page has its own name.
  const where = line.home ? "" : ` in ${line.room.name}`;
  if (chosenOption(item)) return { text: "Change", label: `Change the product for ${item.name}${where}`, find: false, Icon: ArrowLeftRight };
  if (item.options.length) return { text: "Choose", label: `Choose a product for ${item.name}${where}`, find: false, Icon: ListChecks };
  return { text: "Find", label: `Find products for ${item.name}${where}`, find: true, Icon: Search };
}

/** What a picture tile shows when there is no photo: the kind of item, read from its name first. */
const iconSource = (item: ItemView) => ({ name: item.name, category: item.category, scheduleType: item.scheduleType, productCategory: chosenOption(item)?.category ?? item.options[0]?.category ?? null });

/**
 * How many of an item, changed in place: type a number, or use the small minus and plus that show when the row is
 * pointed at. Enter or leaving the box saves it, Escape puts it back.
 */
function QtyStepper({ line, byRoom }: { line: Line; byRoom: boolean }) {
  const { projectId, change } = useSchedule();
  const { item } = line;
  const [draft, setDraft] = useState(String(line.quantity));
  // A room can be set to none when the item is also in other rooms. That takes it out of this room.
  const canBeNone = !line.home || item.placements.length > 0;
  const save = (typed: number | null) => {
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
  const commit = () => save(draft.trim() === "0" && canBeNone ? 0 : parseQuantity(draft));
  const label = line.home ? `Quantity of ${item.name}` : `Quantity of ${item.name} in ${line.room.name}`;
  const step =
    "inline-flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground outline-none transition-[opacity,color,background-color] hover:bg-foreground/[0.06] hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-0 lg:opacity-0 lg:group-hover/row:opacity-100 lg:group-focus-within/row:opacity-100 pointer-coarse:size-9 pointer-coarse:opacity-100 [&_svg]:size-3";
  return (
    <span className="inline-flex items-center">
      <button type="button" className={step} aria-label={`One fewer, ${label}`} disabled={line.quantity <= (canBeNone ? 0 : 1)} onClick={() => save(line.quantity - 1)}>
        <Minus aria-hidden />
      </button>
      <input
        type="text"
        inputMode="numeric"
        autoComplete="off"
        aria-label={label}
        value={draft}
        maxLength={3}
        onChange={(e) => setDraft(e.target.value)}
        onFocus={(e) => e.target.select()}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") setDraft(String(line.quantity));
        }}
        className="h-7 w-8 rounded-md border border-transparent bg-transparent text-center text-sm tabular-nums outline-none transition-colors group-hover/row:border-input hover:border-input focus:border-ring focus:bg-card focus:ring-3 focus:ring-ring/40 pointer-coarse:h-9 pointer-coarse:w-10 pointer-coarse:border-input"
      />
      <button type="button" className={step} aria-label={`One more, ${label}`} disabled={line.quantity >= 200} onClick={() => save(line.quantity + 1)}>
        <Plus aria-hidden />
      </button>
    </span>
  );
}

// Where each column sits below the lg width, when every item becomes a small card: the picture to the left, the name
// and price across the top, and the quantity, status and actions underneath. Other columns go under the name.
const stackPlace: Record<string, string> = {
  image: "max-lg:col-start-1 max-lg:row-span-2 max-lg:row-start-1 max-lg:self-start",
  item: "max-lg:col-span-2 max-lg:col-start-2 max-lg:row-start-1",
  price: "max-lg:col-start-4 max-lg:row-start-1 max-lg:self-start",
  qty: "max-lg:col-start-2 max-lg:row-start-2",
  status: "max-lg:col-start-3 max-lg:row-start-2",
};

/** Columns' names and values as words, for the line under an item's name. Empty values are left out. */
const tuckedText = (columns: ColumnDef[], plain: (key: string) => string) =>
  columns
    .map((c) => [c.label, plain(c.key)] as const)
    .filter(([, value]) => !isEmptyCell(value))
    .map(([label, value]) => `${label} ${value}`)
    .join(", ");

function ItemRow({ line, grid, layout, byRoom }: { line: Line; grid: ScheduleGrid; layout: Layout; byRoom: boolean }) {
  const { projectId, fields, view, change, openItem, canSeeCosts } = useSchedule();
  const { item } = line;
  const { shown, tucked } = grid;
  const f = lineFigures(item, line.quantity);
  const status = itemStatus(item);
  const chosen = f.chosen;
  // The last day to order it and still have it for installation. Worked out here so a new choice shows at once.
  const orderBy = scheduleOrderBy({ chosen: Boolean(chosen), ordered: item.ordered, leadTimeDays: chosen?.leadTimeDays ?? null, shiftDays: item.orderByShift, planning: view.planning });
  const count = item.options.length;
  const action = lineAction(line);
  const dense = layout === "list";
  const has = (key: string) => shown.some((c) => c.key === key);
  const hasImage = has("image");
  const multi = item.placements.length > 0;
  // Below lg, columns with no place of their own on the card are listed under the item instead.
  const stackTucked = [...shown, ...tucked].filter((c) => !stackPlace[c.key] && !["code", "notes", "options"].includes(c.key));
  const optionsLabel = `${count} ${count === 1 ? "Option" : "Options"}${line.home ? "" : ` for ${item.name} in ${line.room.name}`}, compare them`;
  const optionsText = `${count} ${count === 1 ? "option" : "options"}`;
  const atRisk = orderBy.state === "passed" || orderBy.state === "soon";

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
      case "qty":
        return String(line.quantity);
      case "price":
        return moneyCell(f.totalCents);
      case "status":
        return statusLabels[status];
      case "options":
        return count ? String(count) : "";
      case "each":
        return moneyCell(f.eachCents);
      case "costEach":
        return moneyCell(f.costEachCents);
      case "cost":
        return moneyCell(f.costCents);
      case "margin":
        return moneyCell(f.marginCents);
      case "marginRate":
        return percentCell(f.marginBps);
      case "budgetShare":
        return f.totalCents != null && line.room.budgetCents ? formatPercent(Math.round((f.totalCents * 10000) / line.room.budgetCents)) : "";
      default:
        return "";
    }
  };

  // How many options the item has, as a small link under its name to compare them. A view with the Options column
  // across the row shows the number there instead on a wide screen.
  const optionsLink = count ? (
    <button type="button" aria-label={optionsLabel} className={cn("shrink-0 rounded-sm text-[13px] text-foreground/75 underline-offset-2 outline-none hover:text-foreground hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 pointer-coarse:min-h-9", has("options") && "lg:hidden")} onClick={() => openItem(item.id)}>
      {optionsText}
    </button>
  ) : (
    <span className={cn("shrink-0 text-[13px] text-muted-foreground/80", has("options") && "lg:hidden")}>No options yet</span>
  );
  const wideTucked = tuckedText(tucked, plain);
  const narrowTucked = tuckedText(stackTucked, plain);

  const money = (cents: number | null, tone: string, sub?: ReactNode) =>
    cents == null ? (
      <NoFigure />
    ) : (
      <>
        <span className={cn("block", tone)}>{formatMoney(cents)}</span>
        {sub}
      </>
    );

  const render = (key: string) => {
    switch (key) {
      case "image":
        return <Thumb src={chosen?.imageUrl ?? null} item={iconSource(item)} className="max-lg:size-11" />;
      case "item":
        return (
          <div className="min-w-0">
            <p className="truncate leading-snug">
              {item.docCode && !has("code") ? <span className="mr-1.5 text-xs text-muted-foreground tabular-nums">{item.docCode}</span> : null}
              <span className="font-medium">{item.name}</span>
              {dense && chosen ? <span className="text-[13px] text-muted-foreground">, {chosen.title}</span> : null}
            </p>
            <p className="flex min-w-0 items-baseline gap-1.5 text-[13px] leading-snug text-muted-foreground">
              {chosen && !dense ? (
                <>
                  <span className="min-w-0 truncate">{[chosen.title, chosen.supplierName, chosen.brand && chosen.brand !== chosen.supplierName ? chosen.brand : null, chosen.locked ? "locked" : null].filter(Boolean).join(", ")}</span>
                  <span aria-hidden className={cn("text-muted-foreground/60", has("options") && "lg:hidden")}>
                    ·
                  </span>
                  {optionsLink}
                </>
              ) : (
                optionsLink
              )}
            </p>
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
            {wideTucked ? <p className="mt-0.5 truncate text-xs text-muted-foreground max-lg:hidden">{wideTucked}</p> : null}
            {narrowTucked ? <p className="mt-0.5 text-xs text-muted-foreground lg:hidden">{narrowTucked}</p> : null}
            {chosen?.warning ? <p className="mt-0.5 text-xs font-medium text-destructive">{chosen.warning}</p> : null}
            {chosen?.late && !dense ? (
              <p className="mt-0.5 flex items-start gap-1 text-xs text-clay">
                <Clock aria-hidden className="mt-px size-3 shrink-0" />
                <span>Arrives after the target date. {chosen.late}</span>
              </p>
            ) : null}
            {chosen?.fit ? (
              <p className={cn("mt-0.5 flex items-start gap-1 text-xs", chosen.fit.status === "will_not_fit" ? "text-destructive" : "text-clay")}>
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
        return count ? (
          <button type="button" aria-label={optionsLabel} className={cn(textAction, "justify-center px-1 tabular-nums")} onClick={() => openItem(item.id)}>
            {count}
          </button>
        ) : (
          <NoFigure />
        );
      case "qty":
        return (
          <span className="inline-flex items-center gap-1">
            <span aria-hidden className="text-xs text-muted-foreground lg:hidden">
              Qty
            </span>
            {multi && !byRoom ? (
              <button type="button" className={cn(textAction, "justify-center px-2 font-normal tabular-nums")} aria-label={`${item.quantity} of ${item.name} across ${item.placements.length + 1} rooms`} onClick={() => openItem(item.id, { tab: "rooms" })}>
                {item.quantity}
              </button>
            ) : (
              <QtyStepper key={line.quantity} line={line} byRoom={byRoom} />
            )}
          </span>
        );
      case "price":
        return f.totalCents == null && chosen ? (
          <>
            <span className="block text-[13px] text-muted-foreground">{POA_LABEL}</span>
            {canSeeCosts && chosen.supplierId ? (
              <Link href={`/projects/${projectId}/orders#supplier-${chosen.supplierId}`} className="block text-xs underline underline-offset-2">
                Ask Supplier
              </Link>
            ) : null}
          </>
        ) : (
          money(f.totalCents, "font-medium", line.quantity > 1 && !dense ? <span className="block text-xs text-muted-foreground">{formatMoney(f.eachCents)} each</span> : null)
        );
      case "cost":
        return money(f.costCents, "text-foreground/85", line.quantity > 1 && !dense && !has("costEach") ? <span className="block text-xs text-muted-foreground">{formatMoney(f.costEachCents)} each</span> : null);
      case "margin":
        return money(f.marginCents, "text-foreground/85", f.marginBps != null && !dense && !has("marginRate") ? <span className="block text-xs text-muted-foreground">{formatPercent(f.marginBps)}</span> : null);
      case "orderBy":
        if (orderBy.state === "ordered") return <span className="text-[13px] text-slate">Ordered</span>;
        if (!orderBy.date) return <NoFigure />;
        return (
          <span
            data-guide="planning.order-by"
            title={`Order by ${formatDate(orderBy.date)} to arrive by installation`}
            className={cn("inline-flex h-6 items-center rounded-md px-2 text-[12px] font-medium whitespace-nowrap ring-1 ring-inset", atRisk ? "bg-clay/10 text-clay ring-clay/25" : "bg-foreground/[0.035] text-foreground/75 ring-foreground/10")}
          >
            {orderBy.state === "passed" ? `Was ${dayMonth(orderBy.date)}` : orderBy.text === "Today" ? "Today" : dayMonth(orderBy.date)}
            {atRisk ? <span className="sr-only">, at risk</span> : null}
          </span>
        );
      case "status":
        return <StatusText status={status} />;
      default: {
        const value = plain(key);
        const fieldKey = fieldKeyOfColumn(key);
        const field = fieldKey ? fields.find((x) => x.key === fieldKey) : null;
        if (isEmptyCell(value)) return <NoFigure />;
        if (field?.kind === "link")
          return (
            <a href={value} target="_blank" rel="noreferrer noopener" className="block truncate underline underline-offset-2">
              Open Link
            </a>
          );
        return <span className={cn("block text-[13px]", columnDefs[key]?.align === "right" && "tabular-nums", key === "notes" ? "line-clamp-2" : "truncate")}>{value}</span>;
      }
    }
  };

  return (
    <div
      role="row"
      className={cn(
        "group/row grid items-center gap-x-3 border-t border-border/60 px-4 transition-colors first:border-t-0 hover:bg-foreground/[0.025] focus-within:bg-foreground/[0.025] lg:grid-cols-(--schedule-cols)",
        dense ? "lg:py-1.5" : "lg:py-2.5",
        "max-lg:gap-y-1.5 max-lg:py-3.5 sm:max-lg:px-5",
        hasImage ? "max-lg:grid-cols-[2.75rem_auto_minmax(0,1fr)_auto]" : "max-lg:grid-cols-[0px_auto_minmax(0,1fr)_auto]",
      )}
    >
      {shown.map((c) => (
        <div
          key={c.key}
          role={c.key === "item" ? "rowheader" : "cell"}
          className={cn("min-w-0", c.align === "right" && "text-right tabular-nums", c.align === "center" && "lg:text-center", stackPlace[c.key] ?? "max-lg:hidden", c.key === "item" && !hasImage && "max-lg:col-span-3 max-lg:col-start-1")}
        >
          {render(c.key)}
        </div>
      ))}
      <div role="cell" className="flex items-center justify-end gap-1 max-lg:col-start-4 max-lg:row-start-2">
        <button type="button" className={cn(smallAction, "px-2.5")} aria-label={action.label} onClick={() => openItem(item.id, { find: action.find })}>
          <action.Icon aria-hidden />
          {action.text}
        </button>
        <DropdownMenu>
          <DropdownMenuTrigger render={<IconButton label={`More actions for ${item.name}${line.home ? "" : ` in ${line.room.name}`}`} className="size-7" />}>
            <MoreHorizontal aria-hidden />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuItem className={menuItem} onClick={() => openItem(item.id, { tab: "details" })}>
              Edit Item
            </DropdownMenuItem>
            {count ? (
              <DropdownMenuItem className={menuItem} onClick={() => openItem(item.id)}>
                Compare Options
              </DropdownMenuItem>
            ) : null}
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
      </div>
    </div>
  );
}

const alignClass = (c: ColumnDef) => (c.align === "right" ? "text-right" : c.align === "center" ? "text-center" : "text-left");

/**
 * The one row of column names at the top of the schedule, which stays in view under the figures while every room
 * scrolls past. It shares the grid of every row, so the columns line up exactly. Each room's own rows carry the
 * same names for screen readers.
 */
export function ScheduleHead({ grid }: { grid: ScheduleGrid }) {
  const { shown } = grid;
  // The picture has no name of its own, so the Item heading starts over it.
  const merged = shown[0]?.key === "image" && shown[1]?.key === "item";
  return (
    <div aria-hidden className="sticky top-[calc(var(--tabs-top,0px)+var(--tabs-h,0px)+1px+var(--schedule-bar,0px))] z-[4] grid h-9 grid-cols-(--schedule-cols) items-center gap-x-3 border-b border-border bg-card px-4 text-xs font-medium text-muted-foreground max-lg:hidden">
      {shown.map((c, i) =>
        merged && i === 1 ? null : (
          <span key={c.key} data-guide={c.key === "orderBy" ? "planning.order-by-column" : undefined} className={cn("min-w-0 truncate whitespace-nowrap", alignClass(c))} style={merged && i === 0 ? { gridColumn: "span 2" } : undefined}>
            {merged && i === 0 ? "Item" : c.hideLabel ? null : c.label}
          </span>
        ),
      )}
      <span />
    </div>
  );
}

function LinesGrid({ lines, grid, layout, byRoom, label }: { lines: Line[]; grid: ScheduleGrid; layout: Layout; byRoom: boolean; label: string }) {
  const { canSeeCosts } = useSchedule();
  const { shown } = grid;
  const sums = sumLines(lines);
  const total = (key: string) => (key === "price" ? sums.sellCents : key === "cost" ? sums.costCents : key === "margin" ? sums.marginCents : null);
  const firstMoney = shown.findIndex((c) => c.money);
  return (
    <div role="table" aria-label={label}>
      <div role="row" className="sr-only">
        {shown.map((c) => (
          <span key={c.key} role="columnheader">
            {c.label}
          </span>
        ))}
        <span role="columnheader">Actions</span>
      </div>
      {lines.map((line) => (
        <ItemRow key={line.key} line={line} grid={grid} layout={layout} byRoom={byRoom} />
      ))}
      {layout === "financial" && firstMoney > 0 && sums.units ? (
        <div role="row" className="grid grid-cols-(--schedule-cols) items-center gap-x-3 border-t border-border bg-foreground/[0.02] px-4 py-2.5 font-semibold max-lg:hidden">
          <span role="cell" className="text-[13px]" style={{ gridColumn: `span ${firstMoney}` } as CSSProperties}>
            Room Total
          </span>
          {shown.slice(firstMoney).map((c) => (
            <span role="cell" key={c.key} className="text-right text-sm tabular-nums">
              {c.key === "marginRate" && canSeeCosts && sums.sellExGstCents > 0 ? formatPercent(Math.round((sums.marginCents * 10000) / sums.sellExGstCents)) : total(c.key) == null ? "" : formatMoney(total(c.key))}
            </span>
          ))}
          <span role="cell" />
        </div>
      ) : null}
    </div>
  );
}

/** Items as large pictures, for looking over a room. Items still to choose show their kind and the next step. */
function LinesCards({ lines }: { lines: Line[] }) {
  const { openItem } = useSchedule();
  return (
    <ul className="grid grid-cols-2 gap-x-4 gap-y-6 px-4 py-5 sm:px-5 @[36rem]:grid-cols-3 @[50rem]:grid-cols-4 @[72rem]:grid-cols-5">
      {lines.map((line) => {
        const f = lineFigures(line.item, line.quantity);
        const option = f.chosen;
        const status = itemStatus(line.item);
        const action = lineAction(line);
        const count = line.item.options.length;
        return (
          <li key={line.key} className="min-w-0">
            <button
              type="button"
              aria-label={option ? `Open ${line.item.name}` : action.label}
              className="group block w-full rounded-xl text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
              onClick={() => openItem(line.item.id, option ? undefined : { find: action.find })}
            >
              <span className="relative block overflow-hidden rounded-xl bg-muted ring-1 ring-foreground/[0.06]">
                {option?.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element -- our stored copy of the product picture
                  <img src={option.imageUrl} alt="" referrerPolicy="no-referrer" loading="lazy" className="aspect-square w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]" />
                ) : (
                  <Thumb src={null} item={iconSource(line.item)} className="aspect-square size-auto w-full rounded-none bg-foreground/[0.03] ring-0 [&_svg]:size-10" />
                )}
                {option ? null : (
                  <span className={cn(smallButton, "absolute right-2 bottom-2 left-2 opacity-95 shadow-sm")}>
                    <action.Icon aria-hidden />
                    {action.find ? "Find Products" : action.text}
                  </span>
                )}
              </span>
              <span className="mt-2.5 block truncate text-sm">
                {line.item.docCode ? <span className="mr-1.5 text-xs text-muted-foreground tabular-nums">{line.item.docCode}</span> : null}
                <span className="font-medium">{line.item.name}</span>
              </span>
              <span className="block truncate text-[13px] text-muted-foreground">{option ? [option.title, option.supplierName].filter(Boolean).join(", ") : count ? `${count} ${count === 1 ? "option" : "options"}, none chosen` : "No options yet"}</span>
              <span className="mt-1.5 flex items-center justify-between gap-2 text-sm">
                <StatusText status={status} className="text-xs" />
                <span className="font-medium tabular-nums">{f.totalCents == null ? option ? <span className="text-[13px] font-normal text-muted-foreground">{POA_LABEL}</span> : <NoFigure /> : line.quantity > 1 ? `${line.quantity} × ${formatMoney(f.eachCents)}` : formatMoney(f.totalCents)}</span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

type Idea = { name: string; quantity: number; searchTerms: string; on: boolean };

/**
 * One group of the schedule. Grouped by room it carries the room's totals against budget and the room's own actions.
 * Grouped any other way it shows the group's name and what it adds up to. The heading folds the group shut, leaving
 * one line with what is chosen, the spend against budget and how many items need a second look.
 */
export function GroupSection({
  group,
  grid,
  layout,
  narrowed,
  collapsed,
  onToggle,
  onExpand,
}: {
  group: Group;
  grid: ScheduleGrid;
  layout: Layout;
  /** A schedule or filter is hiding some items, so an empty group is not really empty. */
  narrowed: boolean;
  collapsed: boolean;
  onToggle: () => void;
  onExpand: () => void;
}) {
  const { projectId, canSeeCosts, view, refresh, addRequest } = useSchedule();
  const room = group.room;
  const [adding, setAdding] = useState(false);
  // An ask from the bar above the schedule to add an item here, until the form is closed again.
  const asked = room && addRequest?.roomId === room.id ? addRequest.n : 0;
  const [answered, setAnswered] = useState(0);
  const [suggesting, setSuggesting] = useState(false);
  const [ideas, setIdeas] = useState<Idea[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [template, setTemplate] = useState(false);
  const open = adding || asked > answered;
  const openAdd = () => {
    onExpand();
    setAdding(true);
  };
  const closeAdd = () => {
    setAdding(false);
    setAnswered(asked);
  };

  const sums = sumLines(group.lines);
  const spent = spentAgainstBudget(sums, view.gstInclusive);
  const use = budgetUse(spent, room?.budgetCents ?? null);
  const meter = budgetMeter(spent, room?.budgetCents ?? null);
  const warnings = group.lines.filter((l) => lineRisks(l, view.planning).length > 0).length;
  const empty = group.lines.length === 0;
  const pdf = (copy: string) => `/api/projects/${projectId}/schedule-pdf?copy=${copy}&room=${room?.id}`;
  const bodyId = `room-body-${group.key}`;

  async function suggest() {
    if (!room) return;
    setError(null);
    setSuggesting(true);
    const result = await suggestRoomSlots(projectId, room.id).catch(() => null);
    setSuggesting(false);
    if (!result) return setError(genericFailure);
    if (!result.ok) return setError(result.formError);
    if (!result.suggestions.length) return setError("No further items to suggest for this room.");
    onExpand();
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
    <section
      id={`room-${group.key}`}
      aria-label={group.label}
      data-collapsed={collapsed ? "true" : undefined}
      className="scroll-mt-[calc(var(--tabs-top,0px)+var(--tabs-h,0px)+var(--schedule-bar,0px)+var(--schedule-head,0px))] border-t border-border first-of-type:border-t-0"
    >
      <header className={cn("sticky z-[3] flex flex-wrap items-center gap-x-4 gap-y-1.5 bg-[color-mix(in_oklab,var(--card),var(--foreground)_3%)] py-2 pr-3 pl-2 sm:pl-3", !collapsed && "border-b border-border/70", stickTop)}>
        <div className="flex min-w-0 items-center gap-x-3">
          <h2 className="min-w-0 font-sans text-[15px] font-semibold leading-tight tracking-normal">
            <button
              type="button"
              aria-expanded={!collapsed}
              aria-controls={bodyId}
              onClick={onToggle}
              className="group/toggle inline-flex min-h-9 max-w-full min-w-0 items-center gap-1.5 rounded-md py-0.5 pr-1.5 pl-1 text-left outline-none transition-colors hover:bg-foreground/[0.04] focus-visible:ring-3 focus-visible:ring-ring/50 pointer-coarse:min-h-11"
            >
              <ChevronRight aria-hidden className={cn("size-4 shrink-0 text-muted-foreground transition-transform duration-200 group-hover/toggle:text-foreground motion-reduce:transition-none", !collapsed && "rotate-90")} strokeWidth={2} />
              <span className="min-w-0 truncate">{group.label}</span>
            </button>
          </h2>
          {empty ? null : (
            <span className={cn("shrink-0 text-xs tabular-nums", sums.chosen === sums.items ? "text-[var(--success)]" : "text-muted-foreground")}>
              {sums.chosen} of {sums.items} chosen
            </span>
          )}
        </div>
        <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-x-4 gap-y-1">
          {warnings ? (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-clay">
              <TriangleAlert aria-hidden className="size-3.5" />
              {warnings === 1 ? "1 to check" : `${warnings} to check`}
              <span className="sr-only">: late, close to its order by day, or with a warning</span>
            </span>
          ) : null}
          {canSeeCosts && sums.units ? <span className="text-xs whitespace-nowrap text-muted-foreground tabular-nums max-sm:hidden">Margin {formatMoney(sums.marginCents)}</span> : null}
          {room ? (
            room.budgetCents == null ? (
              empty ? null : <span className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">{formatMoney(spent)} selected</span>
            ) : (
              <span className="grid w-44 min-w-0 gap-1 max-sm:w-36" title={use.text}>
                <span aria-hidden className="flex items-baseline justify-between gap-2 text-xs tabular-nums">
                  <span className={cn("truncate", meter.over ? "font-medium text-clay" : "text-muted-foreground")}>
                    {formatMoney(spent)} of {formatMoney(room.budgetCents)}
                  </span>
                  {meter.percent != null && meter.tone ? <span className={cn("shrink-0 font-medium", meterText[meter.tone])}>{meter.percent}%</span> : null}
                </span>
                <span aria-hidden className="block h-1 w-full overflow-hidden rounded-full bg-foreground/10">
                  {meter.share != null && meter.tone ? <span className={cn("block h-full rounded-full transition-[width] duration-300", meterFill[meter.tone])} style={{ width: `${meter.share}%` }} /> : null}
                </span>
                <span className="sr-only">{use.text}</span>
              </span>
            )
          ) : (
            <span className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">
              {group.lines.length === 1 ? "1 item" : `${group.lines.length} items`}, {formatMoney(spent)} selected
            </span>
          )}
          {room ? (
            <span className="inline-flex items-center gap-1">
              <button type="button" data-guide="schedule.add" className={quietAction} aria-label={`Add an item to ${room.name}`} onClick={openAdd}>
                <Plus aria-hidden />
                Add Item
              </button>
              <DropdownMenu>
                <DropdownMenuTrigger render={<IconButton label={`${room.name} actions`} />}>
                  <MoreHorizontal aria-hidden />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-60">
                  <DropdownMenuItem className={menuItem} onClick={openAdd}>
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

      <div id={bodyId} hidden={collapsed}>
        {collapsed ? null : empty ? (
          room && !open && !ideas ? (
            <p className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3.5 pr-4 pl-4 text-sm text-muted-foreground sm:pl-5">
              <span>{narrowed ? "Nothing here on this schedule." : "No items yet."}</span>
              <button type="button" className={cn(textAction, "font-normal text-foreground/85")} onClick={openAdd}>
                Add an Item
              </button>
              {narrowed ? null : (
                <>
                  <button type="button" className={cn(textAction, "font-normal text-foreground/85")} aria-label={`Suggest items for ${room.name}`} disabled={suggesting} onClick={suggest}>
                    {suggesting ? "Suggesting" : "Suggest Items"}
                  </button>
                  <Link href="/catalogue/templates" className={cn(textAction, "font-normal text-foreground/85")}>
                    Apply a Room Template
                  </Link>
                </>
              )}
            </p>
          ) : null
        ) : layout === "cards" ? (
          <LinesCards lines={group.lines} />
        ) : (
          <LinesGrid lines={group.lines} grid={grid} layout={layout} byRoom={Boolean(room)} label={group.label} />
        )}
      </div>

      {room && (open || ideas || error) ? (
        <div id={`room-add-${room.id}`} className="grid scroll-mt-[calc(var(--tabs-top,0px)+var(--tabs-h,0px)+var(--schedule-bar,0px)+var(--schedule-head,0px)+4rem)] gap-4 border-t border-border/60 bg-foreground/[0.015] px-4 py-4 sm:px-5">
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
          {open ? <ItemForm roomId={room.id} item={null} onDone={closeAdd} /> : null}
        </div>
      ) : null}

      {room && template ? <SaveTemplate source={{ kind: "room", projectId, roomId: room.id }} suggestedName={room.name} label={`Save ${room.name} as a Template`} control={{ open: template, onOpenChange: setTemplate }} /> : null}
    </section>
  );
}
