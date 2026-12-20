import { ArrowRight, FileText, Home, ImageDown, ImageUp, Link2 } from "lucide-react";
import Link from "next/link";
import { cache } from "react";
import { ClipNote, RealestateLink } from "@/components/listings/address-lookup";
import { FindOnDomain, PropertyGallery, PropertyPhotoStrip } from "@/components/listings/property-parts";
import { card } from "@/components/projects/overview";
import { CardHeader, countOf } from "@/components/projects/workspace/card-header";
import { quiet, smallAction, smallPrimary } from "@/components/projects/workspace/ui";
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

const smallLink = "text-[13px] font-medium underline decoration-foreground/25 underline-offset-4 transition-colors hover:decoration-foreground";

/** The compact card's heading, in the Overview's rail. */
function Heading({ id }: { id: string }) {
  return (
    <div className="mb-2 flex min-h-7 items-center justify-between gap-3">
      <h2 id={id} className="flex items-center gap-2 text-[1.05rem] leading-tight">
        <Home aria-hidden className="size-4 text-muted-foreground" strokeWidth={1.7} />
        The Property
      </h2>
    </div>
  );
}

function PlanTile({ projectId, plan }: { projectId: string; plan: NonNullable<PropertyCardData["plan"]> }) {
  return (
    <Link href={`/projects/${projectId}/plans/${plan.id}`} className="flex min-w-0 items-center gap-2.5" data-guide="property.plan">
      <span className="size-11 shrink-0 overflow-hidden rounded-md bg-muted ring-1 ring-foreground/10">
        {plan.image ? (
          // eslint-disable-next-line @next/next/no-img-element -- private file served by our own route
          <img src={`/api/plans/${plan.id}/source`} alt="" loading="lazy" decoding="async" className="size-full bg-white object-contain" />
        ) : (
          <span className="flex size-full items-center justify-center text-muted-foreground">
            <FileText aria-hidden className="size-6" strokeWidth={1.4} />
          </span>
        )}
      </span>
      <span className={cn(smallLink, "truncate")}>Floor Plan</span>
    </Link>
  );
}

const wayButton = "inline-flex h-9 w-full items-center justify-center gap-2 whitespace-nowrap rounded-md bg-card px-3.5 text-[13px] font-medium text-foreground ring-1 ring-inset ring-foreground/15 transition-colors hover:bg-muted hover:ring-foreground/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 pointer-coarse:h-10";

/**
 * The ways to bring the listing in, as buttons of equal width stacked in the compact card in the Overview's rail: Find on Domain first when
 * the studio has a Domain key (it searches, then imports once the match is confirmed), Find on realestate.com.au
 * (a search for the address in a new tab, with the note to use Clip This Listing), then Upload Photos and Plans and
 * Paste a Domain Link.
 */
function EmptyWays({ projectId, data }: { projectId: string; data: PropertyCardData }) {
  const photos = `/projects/${projectId}/photos`;
  return (
    <div className="grid gap-2" data-guide="property.ways">
      {data.domain && data.address ? <FindOnDomain projectId={projectId} compact /> : null}
      <RealestateLink address={data.address} button className="w-full" />
      <ClipNote className="-mt-0.5 mb-1" />
      <Link href={photos} className={wayButton}>
        <ImageUp aria-hidden className="size-3.5 text-muted-foreground" strokeWidth={1.8} />
        Upload Photos and Plans
      </Link>
      <Link href={photos} className={wayButton}>
        <Link2 aria-hidden className="size-3.5 text-muted-foreground" strokeWidth={1.8} />
        Paste a Domain Link
      </Link>
    </div>
  );
}

/**
 * The ways to bring the listing in on The Home, as one row of matching small buttons: Import Listing Photos (Find
 * on Domain when the studio has a Domain key, otherwise the import on Site Photos), Open on realestate.com.au (the
 * home's page in a new tab, to clip with the Web Clipper) and Upload or Paste a Link (Site Photos).
 */
function HomeActions({ projectId, data }: { projectId: string; data: PropertyCardData }) {
  const photos = `/projects/${projectId}/photos`;
  return (
    <>
      {data.domain && data.address ? (
        <FindOnDomain projectId={projectId} small />
      ) : (
        <Link href={photos} className={smallPrimary}>
          <ImageDown aria-hidden />
          Import Listing Photos
        </Link>
      )}
      <RealestateLink address={data.address} small />
      <Link href={photos} className={smallAction}>
        <Link2 aria-hidden />
        Upload or Paste a Link
      </Link>
    </>
  );
}

/** The floor plan as the last small tile in The Home's row of photos. */
function PlanThumb({ projectId, plan }: { projectId: string; plan: NonNullable<PropertyCardData["plan"]> }) {
  return (
    <Link href={`/projects/${projectId}/plans/${plan.id}`} className="group relative block overflow-hidden rounded-lg bg-muted ring-1 ring-foreground/10 transition-shadow hover:ring-foreground/30" data-guide="property.plan" title="Floor Plan">
      {plan.image ? (
        // eslint-disable-next-line @next/next/no-img-element -- private file served by our own route
        <img src={`/api/plans/${plan.id}/source`} alt="" loading="lazy" decoding="async" className="aspect-[4/3] w-full bg-white object-contain" />
      ) : (
        <span className="flex aspect-[4/3] w-full items-center justify-center text-muted-foreground">
          <FileText aria-hidden className="size-5" strokeWidth={1.5} />
        </span>
      )}
      <span className="absolute inset-x-0 bottom-0 bg-background/85 px-1.5 py-0.5 text-center text-[11px] font-medium leading-tight">Floor Plan</span>
    </Link>
  );
}

/**
 * The Home: the top band of the Brief page. A large photo of the home (or a placeholder), the address and facts, a
 * row of small photos with the floor plan, and the ways to bring the listing in. With nothing imported it is a
 * compact card with those same buttons, and says so when the brief mentions a listing.
 */
async function TheHomeBand({ ctx, project }: { ctx: StudioContext; project: Project }) {
  const data = await dataFor(ctx, project);
  if (!data) return null;
  const header = (
    <CardHeader
      id="the-property-heading"
      icon={Home}
      title="The Home"
      count={data.totalPhotos ? countOf(data.totalPhotos, "photo") : null}
      className="mb-0"
      action={
        data.totalPhotos ? (
          <Link href={`/projects/${project.id}/photos`} className={smallAction}>
            <ArrowRight aria-hidden />
            All Site Photos
          </Link>
        ) : null
      }
    />
  );
  const actions = <HomeActions projectId={project.id} data={data} />;

  if (propertyIsEmpty(data)) {
    const mentioned = briefMentionsListing(project.brief);
    return (
      <section id="the-property" aria-labelledby="the-property-heading" data-guide="property.card" className={cn(card, "rise scroll-mt-24 p-5")}>
        <div className="grid gap-4 sm:grid-cols-[6.5rem_minmax(0,1fr)] sm:items-center">
          <div aria-hidden className="hidden aspect-square items-center justify-center rounded-xl bg-muted/70 text-muted-foreground ring-1 ring-inset ring-foreground/[0.06] sm:flex">
            <Home className="size-8" strokeWidth={1.3} />
          </div>
          <div className="grid min-w-0 gap-3">
            {header}
            <p className={quiet} data-guide={mentioned ? "brief.listing-prompt" : undefined}>
              {mentioned ? "The brief mentions a listing. " : ""}
              {data.address ? `Bring in the photos and floor plan for ${data.address}.` : "Bring in the home's listing photos and floor plan. Add the site address to search for it."}
            </p>
            <div className="flex flex-wrap items-start gap-2" data-guide="property.ways">
              {actions}
            </div>
            <ClipNote />
          </div>
        </div>
      </section>
    );
  }

  return (
    <section id="the-property" aria-labelledby="the-property-heading" data-guide="property.card" className={cn(card, "rise scroll-mt-24 p-5")}>
      <PropertyGallery
        photos={data.photos}
        header={header}
        details={
          <div className="min-w-0">
            {data.address ? <p className="text-[15px] font-medium leading-snug">{data.address}</p> : null}
            {data.facts ? <p className={cn(quiet, "mt-0.5")}>{data.facts}</p> : <p className={cn(quiet, "mt-0.5")}>No listing facts yet.</p>}
          </div>
        }
        extra={data.plan ? <PlanThumb projectId={project.id} plan={data.plan} /> : undefined}
        actions={<div className="flex flex-wrap items-start gap-2" data-guide="property.ways">{actions}</div>}
      />
    </section>
  );
}

/**
 * The Property card. On the Brief page it is The Home, the wide band at the top; in the Overview's rail it is the
 * compact card. With nothing imported it shows the ways to bring in the listing instead.
 */
export async function ThePropertyCard({ ctx, project, compact = false }: { ctx: StudioContext; project: Project; compact?: boolean }) {
  if (!compact) return <TheHomeBand ctx={ctx} project={project} />;
  const data = await dataFor(ctx, project);
  if (!data) return null;
  const headingId = "property-rail-heading";

  if (propertyIsEmpty(data)) {
    return (
      <section aria-labelledby={headingId} data-guide="property.card" className={cn(card, "rise p-4")}>
        <Heading id={headingId} />
        <p className={cn(quiet, "mb-3")}>{data.address ? `Bring in the photos and floor plan for ${data.address}.` : "Bring in the home's listing photos and floor plan. Add the site address to search for it."}</p>
        <EmptyWays projectId={project.id} data={data} />
      </section>
    );
  }

  return (
    <section aria-labelledby={headingId} data-guide="property.card" className={cn(card, "rise grid gap-3 p-4")}>
      <div>
        <Heading id={headingId} />
        <div className="min-w-0">
          {data.address ? <p className="truncate text-sm font-medium leading-snug">{data.address}</p> : null}
          {data.facts ? <p className={quiet}>{data.facts}</p> : null}
        </div>
      </div>
      {data.photos.length ? <PropertyPhotoStrip photos={data.photos} compact /> : null}
      <div className="flex items-center justify-between gap-3">
        {data.plan ? <PlanTile projectId={project.id} plan={data.plan} /> : <span />}
        <Link href={`/projects/${project.id}/photos`} className={smallAction}>
          <ArrowRight aria-hidden />
          All Site Photos
        </Link>
      </div>
    </section>
  );
}
