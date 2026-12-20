import { parseAuAddress, realestateSearchUrl } from "./address";
import { domainSearchable } from "./domain-search";

// Import Photos and Floor Plan on The Property: which way the one click import goes. Pure, so it runs on the
// server and in the browser, and is covered by unit tests.

/** The feature the Web Clipper names in its ping reply once it can do the one click import. */
export const ONE_CLICK_FEATURE = "one-click-import";

/** The home's own page on realestate.com.au, only when the full address is known. A search page is never used. */
export function oneClickPropertyPage(address: string | null | undefined): string | null {
  const url = realestateSearchUrl(address);
  return url && url.startsWith("https://www.realestate.com.au/property/") ? url : null;
}

export type ClipperSeen = { connected: boolean; features?: string[] } | null | undefined;

/**
 * - domain: Domain's official API finds and imports the listing.
 * - checking: still asking whether the Web Clipper is installed.
 * - clipper: the Web Clipper opens the home's page and sends the photos back.
 * - connect: the Web Clipper is installed but not connected to this studio.
 * - update: an older Web Clipper that cannot do the one click import.
 * - install: no Web Clipper in this browser.
 * - address: the site address is not full enough to open the home's own page.
 * - off: the one click import is not switched on yet (its table has not been made).
 */
export type ImportRoute = "domain" | "checking" | "clipper" | "connect" | "update" | "install" | "address" | "off";

export function importRoute(input: { domain: boolean; clipperReady: boolean; propertyPage: string | null; clipper: ClipperSeen }): ImportRoute {
  if (input.domain) return "domain";
  if (!input.clipperReady) return "off";
  if (!input.propertyPage) return "address";
  if (input.clipper === undefined) return "checking";
  if (input.clipper === null) return "install";
  if (!input.clipper.features?.includes(ONE_CLICK_FEATURE)) return "update";
  if (!input.clipper.connected) return "connect";
  return "clipper";
}

/** "12 photos and 1 floor plan imported". */
export function importedText(photos: number, floorPlans: number): string {
  const p = photos === 1 ? "1 photo" : `${photos} photos`;
  const f = floorPlans === 1 ? "1 floor plan" : `${floorPlans} floor plans`;
  if (!floorPlans) return `${p} imported`;
  if (!photos) return `${f} imported`;
  return `${p} and ${f} imported`;
}

/** What the one click import needs to know about a project's address, for The Property and the import on Site Photos and Plans. */
export type ImportLead = { siteAddress: string | null; domainSearch: boolean; clipperImport: boolean; propertyPage: string | null };

export function leadFrom(siteAddress: string | null | undefined, on: { domain: boolean; clipperImport: boolean }): ImportLead {
  const address = siteAddress?.trim() || null;
  return { siteAddress: address, domainSearch: on.domain && domainSearchable(parseAuAddress(address)), clipperImport: on.clipperImport, propertyPage: oneClickPropertyPage(address) };
}
