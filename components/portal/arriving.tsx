import { Panel, Pill } from "@/components/ui/panel";
import { dayLabel } from "@/lib/deliveries/calendar";
import { clientArrivals, type ClientItem } from "@/lib/deliveries/portal";
import { listEvents, loadReceiving } from "@/lib/deliveries/queries";
import { formatDate } from "@/lib/format";
import { todayInBrisbane } from "@/lib/xero/drafts";
import { safeError } from "@/lib/log/safe-error";

const itemText: Record<ClientItem["state"], (date: string | null) => string> = {
  arrived: () => "Arrived",
  booked: (date) => `Delivery booked for ${formatDate(date)}`,
  expected: (date) => `Expected ${formatDate(date)}`,
  delayed: () => "Delayed. We are chasing a new date",
  on_order: () => "On order. Date to come",
};

/**
 * What a client sees about deliveries on their home page: delivery and install days, and each ordered piece with
 * when it is expected. Dates and names only. Never a price, a supplier, a claim or a studio note.
 * The project must already be one the signed-in client was invited to, as the client home page checks.
 */
export async function ClientArriving({ studioId, projectId }: { studioId: string; projectId: string }) {
  const today = todayInBrisbane();
  // A problem reading deliveries never stops the client's home page from showing.
  const loaded = await Promise.all([loadReceiving(studioId, today, projectId), listEvents(studioId, { projectId })]).catch((error) => {
    console.error("Client arrivals failed", safeError(error));
    return null;
  });
  if (!loaded) return null;
  const arrivals = clientArrivals({ events: loaded[1], lines: loaded[0], today });
  if (!arrivals.dates.length && !arrivals.items.length) return null;
  return (
    <section aria-label="What is arriving and when" className="mt-6">
      <Panel as="div" title="What Is Arriving and When" description={arrivals.total ? `${arrivals.arrived} of ${arrivals.total} ${arrivals.total === 1 ? "piece has" : "pieces have"} arrived. Dates can move, and we will keep this up to date.` : "Dates can move, and we will keep this up to date."} flush>
        {arrivals.dates.length ? (
          <ul aria-label="Delivery and install days" className="divide-y divide-border/70">
            {arrivals.dates.map((d) => (
              <li key={d.key} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-6 py-4 sm:px-8">
                <span className="min-w-0">
                  <span className="block font-medium">{d.title}</span>
                  <span className="block text-sm text-muted-foreground">
                    {dayLabel(d.date)}, {d.window}
                  </span>
                </span>
                <Pill tone={d.label === "Install Day" ? "sage" : "clay"}>{d.label}</Pill>
              </li>
            ))}
          </ul>
        ) : null}
        {arrivals.items.length ? (
          <ul aria-label="Your pieces" className={`divide-y divide-border/70 ${arrivals.dates.length ? "border-t border-border/70" : ""}`}>
            {arrivals.items.map((item) => (
              <li key={item.key} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 px-6 py-3.5 sm:px-8">
                <span className="min-w-0">
                  <span className="font-medium">{item.productName}</span>
                  <span className="text-muted-foreground">
                    , {item.roomName}
                    {item.quantity > 1 ? `, quantity ${item.quantity}` : ""}
                  </span>
                </span>
                <span className={item.state === "arrived" ? "text-sm font-medium text-[var(--success)]" : "text-sm text-muted-foreground"}>{itemText[item.state](item.date)}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </Panel>
    </section>
  );
}
