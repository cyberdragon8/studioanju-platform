import { formatDate } from "@/lib/format";
import { moneyInputValue } from "@/lib/pricing/money";
import type { FitNote } from "@/lib/sourcing/fit-notes";
import { isApprovedSelection } from "@/lib/variations/totals";
import { arrivalCheck } from "./lead-time";
import type { ScheduleOption, ScheduleRoom } from "./queries";
import type { ItemView, OptionView, SchedulePlanning, ScheduleView } from "./view-model";

// Turns a loaded schedule into what the Selections page shows. Trade cost and margin are removed here, on the
// server, for people who may not see costs, so they never reach the browser.

export type ViewInputs = {
  project: { id: string; budgetCents: number | null; gstInclusive: boolean; targetMarginBps: number; targetDate: string | null };
  rooms: ScheduleRoom[];
  canSeeCosts: boolean;
  today: string;
  decisions: Map<string, { decision: string; variantId: string | null }>;
  ordered: Set<string>;
  fitFor: (roomId: string, option: ScheduleOption) => FitNote | null;
  planning?: SchedulePlanning;
};

export const optionTitle = (o: { productName: string; variantName: string }) => (o.variantName === "Standard" ? o.productName : `${o.productName}, ${o.variantName}`);

export function buildScheduleView(input: ViewInputs): ScheduleView {
  const { project, canSeeCosts, today } = input;
  // Ordered today, would this arrive after the project's target date? Null when it is in time or not known.
  const lateText = (o: ScheduleOption) => {
    const arrival = arrivalCheck({ leadTimeDays: o.leadTimeDays, targetDate: project.targetDate, today });
    return arrival?.late ? `Estimated arrival ${formatDate(arrival.arrives)}, after the ${formatDate(project.targetDate)} target date` : null;
  };
  const option = (o: ScheduleOption, roomId: string): OptionView => ({
    id: o.id,
    productId: o.productId,
    variantId: o.variantId,
    title: optionTitle(o),
    brand: o.brand,
    category: o.category,
    supplierName: o.supplierName,
    supplierId: o.supplierId,
    sku: o.sku,
    leadTimeDays: o.leadTimeDays,
    imageUrl: o.imageUrl,
    sellCents: o.figures.sellCents,
    costCents: canSeeCosts ? o.figures.costCents : null,
    marginCents: canSeeCosts ? o.figures.marginExGstCents : null,
    priced: o.figures.sellCents != null && o.figures.costCents != null && o.figures.marginExGstCents != null,
    fitScore: o.fitScore,
    reason: o.reason,
    selected: o.selected,
    locked: o.locked,
    warning: o.discontinued ? "The supplier no longer lists this product." : !o.available ? "The supplier shows this as out of stock." : o.figures.sellCents == null ? "This product has no price yet." : null,
    late: lateText(o),
    fit: input.fitFor(roomId, o),
  });
  return {
    projectId: project.id,
    budgetCents: project.budgetCents,
    gstInclusive: project.gstInclusive,
    targetMarginBps: project.targetMarginBps,
    planning: input.planning,
    rooms: input.rooms.map((room) => ({
      id: room.id,
      name: room.name,
      budgetCents: room.budgetCents,
      items: room.slots.map((slot): ItemView => {
        const chosen = slot.options.find((o) => o.selected);
        return {
          id: slot.id,
          roomId: room.id,
          name: slot.name,
          quantity: slot.quantity,
          searchTerms: slot.searchTerms ?? "",
          notes: slot.notes ?? "",
          clientPrice: canSeeCosts ? moneyInputValue(slot.sellOverrideCents) : "",
          approved: isApprovedSelection(input.decisions.get(slot.id), chosen?.variantId ?? null),
          ordered: Boolean(chosen) && input.ordered.has(slot.id),
          // Best style fit first. The order does not change when one is selected, so nothing jumps under the pointer.
          options: [...slot.options].sort((a, b) => b.fitScore - a.fitScore).map((o) => option(o, room.id)),
          scheduleType: slot.scheduleType,
          category: slot.category,
          docCode: slot.docCode,
          revision: slot.revision,
          custom: slot.customValues,
          placements: slot.placements,
          components: slot.components.map((c) => ({ id: c.id, name: c.name, kind: c.kind, variantId: c.variantId, productName: c.productName, supplierName: canSeeCosts ? c.supplierName : null, quantityMilli: c.quantityMilli, unit: c.unit, unitCostCents: canSeeCosts ? c.unitCostCents : null, typedCost: canSeeCosts ? moneyInputValue(c.typedCostCents) : "" })),
          makingCost: canSeeCosts ? moneyInputValue(slot.makingCostCents) : "",
          buildUpCents: canSeeCosts ? slot.buildUpCents : null,
          orderByShift: slot.orderByShiftDays ?? 0,
        };
      }),
    })),
  };
}
