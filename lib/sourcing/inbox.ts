import "server-only";
import { overdueFrom, todayIn, type InboxItem } from "@/lib/inbox/group";
import { alertKindLabels } from "./alerts";
import { openAlertsForInbox } from "./alerts-server";
import { overdueSamplesForInbox } from "./queries";
import { daysOverdue } from "./sample-library";
import { formatSupplierPrice } from "@/lib/pricing/poa";
import { safeError } from "@/lib/log/safe-error";

// Sourcing items for the inbox: price and stock alerts still waiting, and samples that are overdue.
// Both are read from records that already exist, like the rest of the inbox. Retail prices only, never trade cost.
export async function sourcingInboxItems(studioId: string, limit: number, now: Date): Promise<InboxItem[]> {
  const today = todayIn(now);
  try {
    const [alerts, samples] = await Promise.all([openAlertsForInbox(studioId, limit), overdueSamplesForInbox(studioId, today, limit)]);
    return [
      ...alerts.map((a): InboxItem => ({
        id: `price_alert:${a.id}`,
        kind: "price_alert",
        title: `${alertKindLabels[a.kind]}: ${a.productName}`,
        detail:
          a.kind === "price"
            ? `Selected for ${a.slotName}. Retail was ${formatSupplierPrice(a.oldRetailCents)}, now ${formatSupplierPrice(a.newRetailCents)}.`
            : `Selected for ${a.slotName}. ${a.kind === "discontinued" ? "The supplier no longer lists it." : "The supplier shows it as out of stock."} Substitutes are suggested.`,
        projectName: a.projectName,
        at: a.at.toISOString(),
        href: `/projects/${a.projectId}/alerts`,
        problem: a.kind !== "price",
      })),
      ...samples.map((s): InboxItem => {
        const days = daysOverdue(s.dueBackOn, today);
        return {
          id: `sample:${s.id}`,
          kind: "sample",
          title: `Sample Overdue: ${s.label ? `${s.label}, ` : ""}${s.name}`,
          detail: `${s.location === "with_client" ? "With the client" : `With ${s.supplierName ?? "the supplier"}`}, ${days === 1 ? "1 day" : `${days} days`} past its due date.`,
          projectName: s.projectName ?? "Sample Library",
          at: overdueFrom(s.dueBackOn!),
          href: s.projectId && s.location === "with_client" ? `/projects/${s.projectId}/samples` : "/finishes/samples/library",
          problem: true,
        };
      }),
    ];
  } catch (error) {
    // The rest of the inbox still loads.
    console.error("Sourcing inbox items failed", safeError(error));
    return [];
  }
}
