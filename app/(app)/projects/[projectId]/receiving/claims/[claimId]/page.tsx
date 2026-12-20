import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ClaimEmailForm, ClaimStatusForm } from "@/components/deliveries/receiving-forms";
import { SectionHeader } from "@/components/shell/page-header";
import { Panel, Pill } from "@/components/ui/panel";
import { getClaim } from "@/lib/deliveries/queries";
import { claimHolds, claimStatuses, claimStatusLabel, conditionLabel, type ClaimStatus } from "@/lib/deliveries/receiving";
import { formatDateTime, formatTimestamp } from "@/lib/format";
import { loadProject } from "@/lib/projects/load";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Claim" };

export default async function ClaimPage({ params }: PageProps<"/projects/[projectId]/receiving/claims/[claimId]">) {
  const { ctx, project } = await loadProject(params);
  const { claimId } = await params;
  const found = z.uuid().safeParse(claimId).success ? await getClaim(ctx.studio.id, claimId) : null;
  if (!found || found.claim.projectId !== project.id) notFound();
  const { claim, line, request, supplier, photos } = found;
  const holding = claimHolds(claim.status);
  const sentText = claim.emailedAt ? formatDateTime(claim.emailedAt) : null;

  return (
    <>
      <SectionHeader
        back={{ href: `/projects/${project.id}/receiving`, label: "Back to Receiving" }}
        title={`${conditionLabel(claim.kind)}: ${line.productName}`}
        intro={`${supplier.name}${request.poNumber ? `, order ${request.poNumber}` : ""}. Quantity ${claim.quantity}. Opened ${formatTimestamp(claim.createdAt)}.`}
        route="/projects/[projectId]/receiving/claims/[claimId]"
      >
        <Pill tone={holding ? "warn" : "neutral"}>{claimStatusLabel(claim.status)}</Pill>
      </SectionHeader>

      <p className={`rise mb-4 max-w-3xl rounded-xl border-l-4 bg-card px-4 py-3 text-sm shadow-[var(--shadow-soft)] ring-1 ring-foreground/[0.06] ${holding ? "border-destructive" : "border-foreground/20"}`}>
        {holding ? (
          <>
            <span className="font-semibold">This item is held as not delivered.</span> When the replacement arrives, tick it off on the Receiving page and set this claim to Closed. If the supplier gives a credit instead, set it to Credited.
          </>
        ) : claim.status === "credited" ? (
          <>
            <span className="font-semibold">The supplier credited this.</span> The quantity claimed is no longer expected to arrive.
          </>
        ) : (
          <>
            <span className="font-semibold">This claim is closed.</span> The item is no longer held.
          </>
        )}
      </p>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] lg:items-start">
        <div className="grid min-w-0 gap-4">
        <Panel className="rise" title="What Is Wrong" description="Change the status as the supplier responds.">
          <ClaimStatusForm key={`${claim.status}-${claim.updatedAt.getTime()}`} claimId={claim.id} initial={{ status: (claimStatuses as readonly string[]).includes(claim.status) ? (claim.status as ClaimStatus) : "open", description: claim.description }} />
        </Panel>

        <Panel title="Photos" description={photos.length ? "Taken when the goods were received." : undefined}>
          {photos.length ? (
            <ul aria-label="Claim photos" className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {photos.map((photo, i) => (
                <li key={photo.id}>
                  <a href={`/api/receiving/photos/${photo.id}`} target="_blank" rel="noreferrer noopener" className="block aspect-square overflow-hidden rounded-xl ring-1 ring-foreground/10">
                    {/* eslint-disable-next-line @next/next/no-img-element -- served privately to the studio that owns it */}
                    <img src={`/api/receiving/photos/${photo.id}`} alt={`Photo ${i + 1} of ${line.productName} as received`} loading="lazy" className="size-full object-cover" />
                  </a>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">No photos were added when this was received.</p>
          )}
        </Panel>
        </div>

        <Panel className="min-w-0" title="Email to the Supplier" description={sentText ? `Sent ${sentText}. It is kept with the order's messages.` : "Drafted for you. Read it, change anything you like, then send it. Nothing has been sent yet."}>
          <ClaimEmailForm key={`${claim.emailedAt?.getTime() ?? 0}-${claim.updatedAt.getTime()}`} claimId={claim.id} initial={{ toEmail: claim.emailTo ?? "", subject: claim.emailSubject, body: claim.emailBody }} sentText={sentText} finished={!holding} photoCount={photos.length} />
        </Panel>
      </div>
    </>
  );
}
