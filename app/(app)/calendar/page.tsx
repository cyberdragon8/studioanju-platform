import type { Metadata } from "next";
import Link from "next/link";
import { CalendarView, readCalendarQuery } from "@/components/deliveries/calendar-view";
import { EventForm, FeedLink } from "@/components/deliveries/delivery-forms";
import { PageHeader } from "@/components/shell/page-header";
import { Panel, PanelList, PanelRow, Pill } from "@/components/ui/panel";
import { requirePermission } from "@/lib/auth/session";
import { daysLate } from "@/lib/deliveries/calendar";
import { calendarData, getFeedToken, studioPeople } from "@/lib/deliveries/queries";
import { formatDate } from "@/lib/format";
import { appOrigin } from "@/lib/presentations/notify";
import { emptyEvent } from "@/lib/validation/deliveries";
import { todayInBrisbane } from "@/lib/xero/drafts";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/shell/page-skeleton";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Calendar" };

// Deliveries, install days, trade bookings and supplier dates across every project in the studio.
async function CalendarPage({ searchParams }: PageProps<"/calendar">) {
  const [ctx, params] = await Promise.all([requirePermission("projects.manage"), searchParams]);
  const today = todayInBrisbane();
  const query = readCalendarQuery(params, today);
  const [data, people, token, origin] = await Promise.all([calendarData(ctx.studio.id, today, undefined, { tasks: true }), studioPeople(ctx.studio.id), getFeedToken(ctx.studio.id, ctx.user.id), appOrigin()]);
  const late = data.lines.filter((l) => l.late && (!query.project || l.projectId === query.project));

  return (
    <>
      <PageHeader title="Calendar" intro="Deliveries, install days, trade bookings, the dates suppliers have given and tasks that are due, across every project." route="/calendar">
        <Link href="/arriving" className="inline-flex h-11 items-center rounded-md bg-foreground px-5 font-medium text-background transition-opacity hover:opacity-90 pointer-fine:h-10">
          What Is Arriving
        </Link>
      </PageHeader>

      {late.length ? (
        <Panel className="rise mb-8" title="Running Late" description="The supplier's date has passed and these have not been received." flush>
          <PanelList label="Late items">
            {late.map((l) => (
              <PanelRow key={l.lineId} className="items-baseline">
                <span className="min-w-0">
                  <Link href={`/projects/${l.projectId}/receiving`} className="font-medium underline-offset-4 hover:underline">
                    {l.productName}
                  </Link>
                  <span className="block text-sm text-muted-foreground">
                    {l.projectName}, {l.supplierName}
                    {l.poNumber ? `, order ${l.poNumber}` : ""}
                  </span>
                </span>
                <span className="flex flex-wrap items-center gap-2 text-sm">
                  <Pill tone="warn">{daysLate(l.expectedDeliveryDate!, today) === 1 ? "1 Day Late" : `${daysLate(l.expectedDeliveryDate!, today)} Days Late`}</Pill>
                  <span className="text-muted-foreground">Expected {formatDate(l.expectedDeliveryDate)}</span>
                </span>
              </PanelRow>
            ))}
          </PanelList>
        </Panel>
      ) : null}

      <div className="rise" data-guide="calendar.view">
        <CalendarView basePath="/calendar" query={query} entries={data.entries} today={today} projects={data.projects} showProject />
      </div>

      <Panel className="mt-10" title="Add an Event" description="A delivery, an install day, a trade booking, site access or anything else with a date.">
        {data.projects.length ? <EventForm projects={data.projects} people={people} initial={{ ...emptyEvent, eventDate: today }} doneHref="/calendar" /> : <p className="text-muted-foreground">Add a project first. Events belong to a project.</p>}
      </Panel>

      <Panel className="mt-6" title="Subscribe From Your Own Calendar" description="Add the studio calendar to Google Calendar, Outlook or Apple Calendar with a private link. Anyone with the link can see these dates, so keep it to yourself. It never includes prices.">
        <FeedLink url={token ? `${origin}/api/calendar/feed/${token}` : null} />
      </Panel>
    </>
  );
}

// The screen's shape shows at once, in the side menu's frame, while its data loads.
export default function Page(props: Parameters<typeof CalendarPage>[0]) {
  return (
    <Suspense fallback={<PageSkeleton body="calendar" />}>
      <CalendarPage {...props} />
    </Suspense>
  );
}
