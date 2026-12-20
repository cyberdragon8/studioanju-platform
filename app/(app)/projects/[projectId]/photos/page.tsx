import type { Metadata } from "next";
import { ListingImport, ListingPhotoNote } from "@/components/listings/listing-import";
import { SitePhotoCard } from "@/components/listings/site-photo-card";
import { SectionHeader } from "@/components/shell/page-header";
import { emptyLine, quiet } from "@/components/projects/workspace/ui";
import { EmptyState, Panel } from "@/components/ui/panel";
import { domainApiEnabled } from "@/lib/listings/domain-api";
import { listingsReady } from "@/lib/listings/ready";
import { listListings, listSitePhotos } from "@/lib/listings/store";
import { listingFacts } from "@/lib/listings/tags";
import { loadProject } from "@/lib/projects/load";
import { listRooms } from "@/lib/projects/queries";

// Every screen here needs the signed-in session, so it renders on the server per request.
export const instant = false;

export const metadata: Metadata = { title: "Site Photos" };

export default async function SitePhotosPage({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: Promise<{ listing?: string }> }) {
  const { ctx, project } = await loadProject(params);
  const header = <SectionHeader title="Site Photos" intro="Photos of the client's home as it is now, sorted by room, from a property listing or your own files." route="/projects/[projectId]/photos" />;

  if (!(await listingsReady())) {
    return (
      <>
        {header}
        <EmptyState title="Site Photos Is Not Switched On Yet">Site Photos is being set up for your studio. It will appear here once it is ready.</EmptyState>
      </>
    );
  }

  const [rooms, photos, listings] = await Promise.all([listRooms(ctx.studio.id, project.id), listSitePhotos(ctx.studio.id, project.id), listListings(ctx.studio.id, project.id)]);
  const requested = (await searchParams).listing;
  // A listing sent from the Web Clipper opens straight in the picker. Otherwise the newest one still waiting does,
  // so files sent earlier are never forgotten.
  const waiting = listings.find((l) => l.id === requested && l.status === "staged") ?? listings.find((l) => l.status === "staged" && l.items.length > 0);
  const staged = waiting ? { id: waiting.id, address: waiting.address, facts: listingFacts(waiting), items: waiting.items } : null;
  const roomList = rooms.map((r) => ({ id: r.id, name: r.name }));
  const imported = listings.filter((l) => l.status === "imported" && (l.address || l.url));

  const groups = [
    { key: "exterior", title: "Outside", list: photos.filter((p) => p.tag === "exterior") },
    ...rooms.map((r) => ({ key: r.id, title: r.name, list: photos.filter((p) => p.tag === "interior" && p.roomId === r.id) })),
    { key: "none", title: "Inside, No Room Yet", list: photos.filter((p) => p.tag === "interior" && !p.roomId) },
  ].filter((g) => g.list.length);

  return (
    <>
      {header}
      <Panel title={staged ? "Sort the Listing" : "Import a Property Listing"} className="rise" data-guide="photos.import">
        <ListingImport key={staged?.id ?? "new"} projectId={project.id} rooms={roomList} staged={staged} domain={domainApiEnabled()} />
      </Panel>

      <section aria-label="Site photos" data-guide="photos.grid" className="rise mt-8">
        {groups.length ? (
          groups.map((g) => (
            <div key={g.key} className="mb-8">
              <h2 className="mb-3 text-xl leading-tight">
                {g.title} <span className="font-sans text-sm text-muted-foreground">({g.list.length})</span>
              </h2>
              <ul className="grid grid-cols-1 gap-x-3 gap-y-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {g.list.map((p) => (
                  <SitePhotoCard key={p.id} projectId={project.id} rooms={roomList} photo={{ id: p.id, tag: p.tag, roomId: p.roomId, caption: p.caption, inInspiration: Boolean(p.inspirationItemId), fromListing: p.source === "listing" }} />
                ))}
              </ul>
            </div>
          ))
        ) : (
          <p className={emptyLine}>No site photos yet. Import a listing or upload the photos the client sent.</p>
        )}
        {photos.length ? <ListingPhotoNote className="mt-2" /> : null}
      </section>

      {imported.length ? (
        <Panel title="Listings" className="rise mt-8">
          <ul className="grid gap-3">
            {imported.map((l) => (
              <li key={l.id}>
                <p className="font-medium">{l.address ?? "Listing"}</p>
                <p className={quiet}>
                  {[listingFacts(l), l.summary ? `${l.summary.photos} photos, ${l.summary.floorPlans} floor plans` : null].filter(Boolean).join(". ")}
                  {l.url ? (
                    <>
                      {" "}
                      <a href={l.url} target="_blank" rel="noreferrer" className="underline underline-offset-4">
                        Open Listing
                      </a>
                    </>
                  ) : null}
                </p>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}
    </>
  );
}
