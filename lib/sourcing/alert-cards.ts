import "server-only";
import { formatMoney } from "@/lib/pricing/money";
import { alertKindLabels, alertStatusLabels, deltaWords, type AlertKind, type AlertStatus, type BudgetAfter } from "./alerts";
import type { AlertView } from "./alerts-server";
import { toSimilarView, type SimilarView } from "./similar-view";
import { formatSupplierPrice } from "@/lib/pricing/poa";

// An alert as it is shown: every figure already in words. Margin is only put in for people allowed to see costs.
export type AlertCard = {
  id: string;
  kind: AlertKind;
  kindLabel: string;
  status: AlertStatus;
  statusLabel: string;
  when: string;
  projectId: string;
  projectName: string;
  roomName: string;
  slotId: string;
  slotName: string;
  quantity: number;
  productId: string;
  productName: string;
  supplierName: string;
  image: string | null;
  headline: string;
  budgetLines: string[];
  marginLine: string | null;
  stillSelected: boolean;
  substitutes: SimilarView[];
  swappedToName: string | null;
};

const stamp = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "short", year: "numeric", timeZone: "Australia/Brisbane" });

function budgetLine(name: string, b: BudgetAfter | null): string | null {
  if (!b) return null;
  if (b.overByCents > 0) return `${name} is ${b.wasOver ? "still" : "now"} over its ${formatMoney(b.budgetCents)} budget, by ${formatMoney(b.overByCents)}.`;
  return `${name} stays within its ${formatMoney(b.budgetCents)} budget, with ${formatMoney(b.budgetCents - b.spentCents)} left.`;
}

export function toAlertCard(view: AlertView, showCosts: boolean): AlertCard {
  const e = view.effect;
  const product = view.variantName === "Standard" ? view.productName : `${view.productName}, ${view.variantName}`;
  const headline =
    view.kind === "price"
      ? `Retail was ${formatSupplierPrice(view.oldRetailCents)} and is now ${formatSupplierPrice(view.newRetailCents)}.`
      : view.kind === "discontinued"
        ? "The supplier no longer lists this product."
        : "The supplier shows this product as out of stock.";
  const budgetLines =
    view.kind === "price"
      ? [
          e.oldSellCents != null && e.newSellCents != null
            ? e.budgetDeltaCents
              ? `The client price for ${view.quantity === 1 ? "this item" : `all ${view.quantity}`} goes ${deltaWords(e.budgetDeltaCents, formatMoney).toLowerCase()}.`
              : "The client price does not change, since this item has its own client price or the project is priced another way."
            : null,
          e.budgetDeltaCents ? budgetLine(view.roomName, e.room) : null,
          e.budgetDeltaCents ? budgetLine("The project", e.project) : null,
        ].filter((line): line is string => Boolean(line))
      : [];
  return {
    id: view.id,
    kind: view.kind,
    kindLabel: alertKindLabels[view.kind],
    status: view.status,
    statusLabel: alertStatusLabels[view.status],
    when: stamp.format(view.createdAt),
    projectId: view.projectId,
    projectName: view.projectName,
    roomName: view.roomName,
    slotId: view.slotId,
    slotName: view.slotName,
    quantity: view.quantity,
    productId: view.productId,
    productName: product,
    supplierName: view.supplierName,
    image: view.image,
    headline,
    budgetLines,
    // Studio margin before GST. Never sent to anyone who cannot see costs.
    marginLine: showCosts && view.kind === "price" && e.marginDeltaCents != null ? (e.marginDeltaCents ? `Your margin on this line goes ${deltaWords(e.marginDeltaCents, formatMoney).toLowerCase()}, before GST.` : "Your margin on this line does not change.") : null,
    stillSelected: view.stillSelected,
    substitutes: view.substitutes.map(toSimilarView),
    swappedToName: view.swappedToName,
  };
}
