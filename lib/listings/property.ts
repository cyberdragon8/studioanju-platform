import "server-only";
import { and, asc, desc, eq, isNotNull } from "drizzle-orm";
import { db } from "@/lib/db";
import { floorPlans, projectPhotos, propertyListings } from "@/lib/db/schema";
import { domainApiEnabled } from "./domain-api";
import { importTicketsReady } from "./import-tickets";
import { leadFrom, type ImportLead } from "./one-click";
import { listingsReady } from "./ready";
import { listingFacts } from "./tags";

// What The Property card on the Brief and the Overview shows: a few site photos, outside first, the floor plan,
// and the facts and address from the latest imported listing. Null while Site Photos is not switched on.

export const PROPERTY_PHOTOS = 8;

export type PropertyCardData = {
  photos: { id: string; label: string }[];
  totalPhotos: number;
  plan: { id: string; name: string; image: boolean } | null;
  facts: string;
  address: string | null;
  domain: boolean;
  /** Import Photos and Floor Plan goes through Domain's official API: the studio has a key and the address is full. */
  domainSearch: boolean;
  /** The home's own realestate.com.au page for the one click import, when the site address is full. */
  propertyPage: string | null;
  /** The one click import through the Web Clipper is switched on (its table has been made). */
  clipperImport: boolean;
  siteAddress: string | null;
};

export async function loadPropertyCard(studioId: string, projectId: string, siteAddress: string | null): Promise<PropertyCardData | null> {
  if (!(await listingsReady())) return null;
  const [photos, listings, plans, clipperImport] = await Promise.all([
    db
      .select({ id: projectPhotos.id, tag: projectPhotos.tag, caption: projectPhotos.caption })
      .from(projectPhotos)
      .where(and(eq(projectPhotos.studioId, studioId), eq(projectPhotos.projectId, projectId)))
      .orderBy(asc(projectPhotos.sortOrder), asc(projectPhotos.createdAt)),
    db
      .select({ address: propertyListings.address, bedrooms: propertyListings.bedrooms, bathrooms: propertyListings.bathrooms, carSpaces: propertyListings.carSpaces, landSizeM2: propertyListings.landSizeM2, summary: propertyListings.summary })
      .from(propertyListings)
      .where(and(eq(propertyListings.studioId, studioId), eq(propertyListings.projectId, projectId), eq(propertyListings.status, "imported")))
      .orderBy(desc(propertyListings.importedAt), desc(propertyListings.createdAt))
      .limit(1),
    db
      .select({ id: floorPlans.id, name: floorPlans.name, contentType: floorPlans.sourceContentType })
      .from(floorPlans)
      .where(and(eq(floorPlans.studioId, studioId), eq(floorPlans.projectId, projectId), isNotNull(floorPlans.sourcePathname)))
      .orderBy(desc(floorPlans.createdAt))
      .limit(20),
    importTicketsReady(),
  ]);
  const listing = listings[0] ?? null;
  // The listing's own floor plan when it brought one, otherwise the latest uploaded plan.
  const fromListing = listing?.summary?.planIds.map((id) => plans.find((p) => p.id === id)).find(Boolean);
  const plan = fromListing ?? plans[0] ?? null;
  const ordered = [...photos.filter((p) => p.tag === "exterior"), ...photos.filter((p) => p.tag !== "exterior")];
  return {
    photos: ordered.slice(0, PROPERTY_PHOTOS).map((p, i) => ({ id: p.id, label: p.caption ?? (p.tag === "exterior" ? `Outside, photo ${i + 1}` : `Inside, photo ${i + 1}`) })),
    totalPhotos: photos.length,
    plan: plan ? { id: plan.id, name: plan.name, image: Boolean(plan.contentType?.startsWith("image/")) } : null,
    facts: listing ? listingFacts(listing) : "",
    address: listing?.address ?? siteAddress?.trim() ?? null,
    domain: domainApiEnabled(),
    ...leadFrom(siteAddress, { domain: domainApiEnabled(), clipperImport }),
  };
}

/** The project's address and the ways the one click import can go, for the import on Site Photos and Plans. */
export async function importLeadFor(siteAddress: string | null): Promise<ImportLead> {
  return leadFrom(siteAddress, { domain: domainApiEnabled(), clipperImport: await importTicketsReady() });
}

/** Nothing imported yet: no site photos and no listing. The card then shows the ways to bring them in. */
export const propertyIsEmpty = (d: PropertyCardData) => d.totalPhotos === 0 && !d.facts;
