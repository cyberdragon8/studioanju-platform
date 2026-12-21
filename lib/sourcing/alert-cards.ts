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
  /** For a price change: the new and old retail price, and how far it moved as a whole percentage. */
  price: { now: string; was: string; percent: number | null; down: boolean } | null;
  /** The effect of the change, one short figure each: client price, room and project budget, and margin. */
  facts: AlertFact[];
  stillSelected: boolean;
  substitutes: SimilarView[];
  swappedToName: string | null;
};

export type AlertFact = { label: string; value: string; note: string | null; tone: "good" | "bad" | null };

const stamp = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "short", year: "numeric", timeZone: "Australia/Brisbane" });

function budgetFact(label: string, b: BudgetAfter | null): AlertFact | null {
  if (!b) return null;
  if (b.overByCents > 0) return { label, value: `Over by ${formatMoney(b.overByCents)}`, note: `${b.wasOver ? "Still over" : "Now over"} its ${formatMoney(b.budgetCents)}`, tone: "bad" };
  return { label, value: `${formatMoney(b.budgetCents - b.spentCents)} Left`, note: `Of ${formatMoney(b.budgetCents)}`, tone: null };
}

const moved = (cents: number, upIsGood: boolean): AlertFact["tone"] => (cents > 0) === upIsGood ? "good" : "bad";

export function toAlertCard(view: AlertView, showCosts: boolean): AlertCard {
  const e = view.effect;
  const product = view.variantName === "Standard" ? view.productName : `${view.productName}, ${view.variantName}`;
  const headline =
    view.kind === "price"
      ? `Retail was ${formatSupplierPrice(view.oldRetailCents)} and is now ${formatSupplierPrice(view.newRetailCents)}.`
      : view.kind === "discontinued"
        ? "The supplier no longer lists this product."
        : "The supplier shows this product as out of stock.";
  const isPrice = view.kind === "price";
  const price =
    isPrice && view.newRetailCents != null && view.oldRetailCents != null
      ? {
          now: formatSupplierPrice(view.newRetailCents),
          was: formatSupplierPrice(view.oldRetailCents),
          percent: view.oldRetailCents > 0 ? Math.round((Math.abs(view.newRetailCents - view.oldRetailCents) / view.oldRetailCents) * 100) : null,
          down: view.newRetailCents < view.oldRetailCents,
        }
      : null;
  const facts: AlertFact[] = [];
  if (isPrice && e.oldSellCents != null && e.newSellCents != null) {
    const label = view.quantity === 1 ? "Client Price" : `Client Price, All ${view.quantity}`;
    facts.push(e.budgetDeltaCents ? { label, value: deltaWords(e.budgetDeltaCents, formatMoney), note: view.quantity === 1 ? `Now ${formatMoney(e.newSellCents)}` : `Now ${formatMoney(e.newSellCents)} Each`, tone: moved(e.budgetDeltaCents, false) } : { label, value: "No Change", note: "Set its own way", tone: null });
  }
  if (isPrice && e.budgetDeltaCents) {
    const room = budgetFact(`${view.roomName} Budget`, e.room);
    const project = budgetFact("Project Budget", e.project);
    if (room) facts.push(room);
    if (project) facts.push(project);
  }
  // Studio margin before GST. Never sent to anyone who cannot see costs.
  if (showCosts && isPrice && e.marginDeltaCents != null) {
    facts.push(e.marginDeltaCents ? { label: "Your Margin", value: deltaWords(e.marginDeltaCents, formatMoney), note: "Before GST", tone: moved(e.marginDeltaCents, true) } : { label: "Your Margin", value: "No Change", note: "Before GST", tone: null });
  }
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
    price,
    facts,
    stillSelected: view.stillSelected,
    substitutes: view.substitutes.map(toSimilarView),
    swappedToName: view.swappedToName,
  };
}
