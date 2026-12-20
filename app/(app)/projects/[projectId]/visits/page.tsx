import type { Metadata } from "next";
import { Footprints } from "lucide-react";
import Link from "next/link";
import { SectionHeader } from "@/components/shell/page-header";
import { StartVisitButton } from "@/components/site-visits/visit-review";
import { secondAction } from "@/components/projects/workspace/ui";
import { EmptyState, Panel, Pill, stackBody, stackCaption, stackCell, stackHead, stackRow, stackTable } from "@/components/ui/panel";
import { formatTimestamp } from "@/lib/format";
import { loadProject } from "@/lib/projects/load";
import { listVisits } from "@/lib/site-visits/queries";
import { cn } from "@/lib/utils";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Site Visits" };

const statusText = { capturing: "In Progress", processing: "Being Read", ready: "Draft Ready to Review", applied: "Applied to Project", failed: "Could Not Be Read" };
const tone = { capturing: "ink", processing: "neutral", ready: "brand", applied: "good", failed: "warn" } as const;

export default async function SiteVisitsPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { ctx, project } = await loadProject(params);
  const visits = await listVisits(ctx.studio.id, project.id);
  const base = `/projects/${project.id}`;

  return (
    <>
      <SectionHeader title="Site Visits" intro="Capture measures, notes and checklists on site. They are drafted into the brief and rooms for you to check." route="/projects/[projectId]/visits">
        <Link href={`${base}/photos`} className={secondAction}>
          See All Site Photos
        </Link>
        <StartVisitButton projectId={project.id} />
      </SectionHeader>

      {visits.length ? (
        <Panel title="Past Visits" flush>
          <table aria-label="Site visits" className={stackTable}>
            <thead className={stackHead}>
              <tr>
                <th scope="col">Visit</th>
                <th scope="col">Started</th>
                <th scope="col" className="text-right!">Captured</th>
                <th scope="col">State</th>
              </tr>
            </thead>
            <tbody className={stackBody}>
              {visits.map(({ visit, itemCount }) => (
                <tr key={visit.id} className={cn(stackRow, "max-sm:grid-cols-2")}>
                  <td className={cn(stackCell, "max-sm:col-span-2")}>
                    <Link href={`${base}/visit/${visit.id}`} className="inline-flex min-h-11 items-center font-medium underline-offset-4 hover:underline pointer-fine:min-h-0">
                      {visit.title}
                    </Link>
                    {visit.summary ? <span className="block max-w-xl text-[13px] leading-relaxed text-muted-foreground">{visit.summary}</span> : null}
                  </td>
                  <td data-label="Started" className={cn(stackCaption, "whitespace-nowrap text-muted-foreground sm:align-top!")}>
                    {formatTimestamp(visit.startedAt)}
                  </td>
                  <td data-label="Captured" className={cn(stackCaption, "whitespace-nowrap sm:text-right sm:align-top!")}>
                    {itemCount} {itemCount === 1 ? "item" : "items"}
                  </td>
                  <td data-label="State" className={cn(stackCaption, "max-sm:col-span-2 sm:align-top!")}>
                    <Pill tone={tone[visit.status]}>{statusText[visit.status]}</Pill>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      ) : (
        <EmptyState icon={Footprints} title="No site visits yet">
          Start a visit when you are at the client&apos;s home. Everything you capture is stored privately with this project.
        </EmptyState>
      )}
    </>
  );
}
