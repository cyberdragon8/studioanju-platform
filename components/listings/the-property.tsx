import { FileText, Home, ImageUp, Link2, ScanEye } from "lucide-react";
import Link from "next/link";
import { cache } from "react";
import { ClipNote, RealestateLink } from "@/components/listings/address-lookup";
import { FindOnDomain, PropertyPhotoStrip } from "@/components/listings/property-parts";
import { card } from "@/components/projects/overview";
import { quiet } from "@/components/projects/workspace/ui";
import { can } from "@/lib/auth/permissions";
import type { StudioContext } from "@/lib/auth/session";
import { briefMentionsListing } from "@/lib/listings/brief-mention";
import { loadPropertyCard, propertyIsEmpty, type PropertyCardData } from "@/lib/listings/property";
import { cn } from "@/lib/utils";

// The Property: the home as it is now, on the Brief page and in the Overview's rail. Site photos are for the
// studio's design work, so it shows only to people who can manage projects, and never to clients.

type Project = { id: string; siteAddress: string | null; brief: string | null };

const load = cache((studioId: string, projectId: string, siteAddress: string | null) => loadPropertyCard(studioId, projectId, siteAddress));

async function dataFor(ctx: StudioContext, project: Project) {
  if (!can({ platformRole: ctx.user.platformRole, role: ctx.role }, "projects.manage")) return null;
  // The card never stops the page loading.
  return load(ctx.studio.id, project.id, project.siteAddress).catch(() => null);
}

const link = "text-sm font-medium underline decoration-foreground/25 underline-offset-4 transition-colors hover:decoration-foreground";
const smallLink = "text-[13px] font-medium underline decoration-foreground/25 underline-offset-4 transition-colors hover:decoration-foreground";

function Heading({ id, compact, action }: { id: string; compact: boolean; action?: React.ReactNode }) {
  return (
    <div className={cn("flex min-h-7 items-center justify-between gap-3", compact ? "mb-2" : "mb-3")}>
      <h2 id={id} className={cn("flex items-center gap-2 leading-tight", compact ? "text-[1.05rem]" : "text-[1.15rem]")}>
        <Home aria-hidden className="size-4 text-muted-foreground" strokeWidth={1.7} />
        The Property
      </h2>
      {action}
    </div>
  );
}

function PlanTile({ projectId, plan, compact }: { projectId: string; plan: NonNullable<PropertyCardData["plan"]>; compact: boolean }) {
  const thumb = plan.image ? (
    // eslint-disable-next-line @next/next/no-img-element -- private file served by our own route
    <img src={`/api/plans/${plan.id}/source`} alt="" loading="lazy" decoding="async" className="size-full bg-white object-contain" />
  ) : (
    <span className="flex size-full items-center justify-center text-muted-foreground">
      <FileText aria-hidden className="size-6" strokeWidth={1.4} />
    </span>
  );
  if (compact) {
    return (
      <Link href={`/projects/${projectId}/plans/${plan.id}`} className="flex min-w-0 items-center gap-2.5" data-guide="property.plan">
        <span className="size-11 shrink-0 overflow-hidden rounded-md bg-muted ring-1 ring-foreground/10">{thumb}</span>
        <span className={cn(smallLink, "truncate")}>Floor Plan</span>
      </Link>
    );
  }
  return (
    <Link href={`/projects/${projectId}/plans/${plan.id}`} className="group grid content-start gap-1" data-guide="property.plan">
      <span className="block aspect-[4/3] overflow-hidden rounded-lg bg-muted ring-1 ring-foreground/10 transition-shadow group-hover:ring-foreground/30">{thumb}</span>
      <span className="text-[13px] font-medium underline decoration-foreground/25 underline-offset-4 group-hover:decoration-foreground">Floor Plan</span>
    </Link>
  );
}

/** The three ways to bring the listing in, with the address lookup. */
function EmptyWays({ projectId, data, compact }: { projectId: string; data: PropertyCardData; compact: boolean }) {
  const photos = `/projects/${projectId}/photos`;
  const ways = [
    {
      key: "clip",
      icon: ScanEye,
      title: "Clip From realestate.com.au",
      body: (
        <>
          <RealestateLink address={data.address} className={compact ? "text-[13px]" : undefined} />
          {compact ? null : <ClipNote />}
        </>
      ),
    },
    {
      key: "upload",
      icon: ImageUp,
      title: "Upload Photos and Plans",
      body: (
        <Link href={photos} className={compact ? smallLink : link}>
          Upload the Files
        </Link>
      ),
    },
    {
      key: "domain",
      icon: Link2,
      title: "Paste a Domain Link",
      body: (
        <>
          <Link href={photos} className={compact ? smallLink : link}>
            Paste the Link
          </Link>
          {data.domain && data.address ? <FindOnDomain projectId={projectId} compact={compact} /> : null}
        </>
      ),
    },
  ];
  return (
    <ul className={cn("grid", compact ? "gap-2.5" : "gap-4 sm:grid-cols-3")} data-guide="property.ways">
      {ways.map((w) => (
        <li key={w.key} className={cn("flex min-w-0 gap-2.5", !compact && "rounded-xl bg-background/60 p-3 ring-1 ring-foreground/[0.06]")}>
          <w.icon aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" strokeWidth={1.7} />
          <div className="grid min-w-0 content-start gap-1">
            <p className={cn("font-medium leading-snug", compact ? "text-[13px]" : "text-sm")}>{w.title}</p>
            {w.body}
          </div>
        </li>
      ))}
    </ul>
  );
}

/**
 * The Property card. Full on the Brief page, compact in the Overview's rail. With nothing imported it shows the
 * ways to bring in the listing instead.
 */
export async function ThePropertyCard({ ctx, project, compact = false }: { ctx: StudioContext; project: Project; compact?: boolean }) {
  const data = await dataFor(ctx, project);
  if (!data) return null;
  const headingId = compact ? "property-rail-heading" : "the-property-heading";
  const seeAll = (
    <Link href={`/projects/${project.id}/photos`} className={cn(compact ? smallLink : link, "whitespace-nowrap")}>
      See All Site Photos
    </Link>
  );

  if (propertyIsEmpty(data)) {
    return (
      <section id={compact ? undefined : "the-property"} aria-labelledby={headingId} data-guide="property.card" className={cn(card, "rise scroll-mt-24", compact ? "p-4" : "px-5 py-4")}>
        <Heading id={headingId} compact={compact} />
        <p className={cn(quiet, "mb-3")}>{data.address ? `Bring in the photos and floor plan for ${data.address}.` : "Bring in the home's listing photos and floor plan. Add the site address to search for it."}</p>
        <EmptyWays projectId={project.id} data={data} compact={compact} />
      </section>
    );
  }

  const summary = (
    <div className="min-w-0">
      {data.address ? <p className={cn("font-medium leading-snug", compact ? "truncate text-sm" : "text-[15px]")}>{data.address}</p> : null}
      {data.facts ? <p className={quiet}>{data.facts}</p> : null}
    </div>
  );

  if (compact) {
    return (
      <section aria-labelledby={headingId} data-guide="property.card" className={cn(card, "rise grid gap-3 p-4")}>
        <div>
          <Heading id={headingId} compact />
          {summary}
        </div>
        {data.photos.length ? <PropertyPhotoStrip photos={data.photos} compact /> : null}
        <div className="flex items-center justify-between gap-3">
          {data.plan ? <PlanTile projectId={project.id} plan={data.plan} compact /> : <span />}
          {seeAll}
        </div>
      </section>
    );
  }

  return (
    <section id="the-property" aria-labelledby={headingId} data-guide="property.card" className={cn(card, "rise scroll-mt-24 px-5 py-4")}>
      <Heading id={headingId} compact={false} action={seeAll} />
      <div className="grid gap-3">
        {summary}
        <div className={cn("grid gap-3", data.plan && "sm:grid-cols-[minmax(0,1fr)_7.5rem] sm:items-start")}>
          {data.photos.length ? <PropertyPhotoStrip photos={data.photos} /> : <p className={quiet}>No site photos yet.</p>}
          {data.plan ? <PlanTile projectId={project.id} plan={data.plan} compact={false} /> : null}
        </div>
      </div>
    </section>
  );
}

/**
 * One gentle line on the Brief page when the brief talks about a listing and nothing has been imported yet. It
 * points to the ways to bring it in on The Property below.
 */
export async function BriefListingPrompt({ ctx, project }: { ctx: StudioContext; project: Project }) {
  if (!briefMentionsListing(project.brief)) return null;
  const data = await dataFor(ctx, project);
  if (!data || !propertyIsEmpty(data)) return null;
  return (
    <p role="note" data-guide="brief.listing-prompt" className="rise mb-4 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl bg-card px-4 py-2.5 text-sm ring-1 ring-foreground/[0.08]">
      <span className="text-muted-foreground">The brief mentions a listing.</span>
      <a href="#the-property" className={link}>
        Import the Listing Photos
      </a>
      <RealestateLink address={data.address} />
      <Link href={`/projects/${project.id}/photos`} className={link}>
        Upload or Paste a Link
      </Link>
    </p>
  );
}
