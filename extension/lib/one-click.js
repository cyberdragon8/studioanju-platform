// The one click import from The Property in Studio Anju. Pure functions with no browser APIs, so the platform's
// unit tests cover the same file.
//
// Studio Anju hands the Web Clipper a one time ticket and the home's realestate.com.au page. The Web Clipper opens
// that page in a new tab in the designer's own browser. Once the page has loaded by itself, it reads the photos and
// floor plan already on the page, downloads them in this browser and sends them back with the ticket. It never
// clicks or scrolls anything, and the ticket never goes to realestate.com.au.

import { isListingPage, listingSiteOf, MAX_LISTING_FILES } from "./listing.js";

/** What the one click import may read and download from, asked for once on the Allow page. */
export const IMPORT_ORIGINS = ["https://www.realestate.com.au/*", "https://*.reastatic.net/*"];
export const ONE_CLICK_FEATURE = "one-click-import";
export const IMPORT_MINUTES = 15;

const TICKET = /^sai_[A-Za-z0-9_-]{43}$/;
export const looksLikeTicket = (value) => typeof value === "string" && TICKET.test(value);

/** The pages Studio Anju may ask the Web Clipper to open: a home's page or a listing, on realestate.com.au only. */
export function isImportStart(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" || u.hostname !== "www.realestate.com.au") return false;
    return /^\/property\/[a-z0-9-]+\/?$/i.test(u.pathname) || isListingPage(url);
  } catch {
    return false;
  }
}

/** Photos are only read from a single listing, never from a home's summary page or a search, which show other homes. */
export const isImportPage = (url) => listingSiteOf(url) === "realestate" && isListingPage(url);

/** The files to send, photos first, then floor plans, up to the listing limit. */
export const importFiles = (listing) => [...listing.photos.map((p) => ({ ...p, kind: "photo" })), ...listing.floorPlans.map((p) => ({ ...p, kind: "floor_plan" }))].slice(0, MAX_LISTING_FILES);

/** What the extension sends to start a one click import. The platform checks the same shape. */
export function oneClickRequest(listing, ticket, files) {
  return {
    ticket,
    url: listing.url,
    address: (listing.address ?? "").slice(0, 300),
    bedrooms: listing.bedrooms ?? null,
    bathrooms: listing.bathrooms ?? null,
    carSpaces: listing.carSpaces ?? null,
    landSizeM2: listing.landSizeM2 ?? null,
    files,
  };
}

/** Where one file goes, with the address it was downloaded from so the platform can check it is the listing's own. */
export const oneClickFilePath = (listingId, file) => `/api/clipper/listing/${listingId}/file?kind=${file.kind}&caption=${encodeURIComponent((file.caption ?? "").slice(0, 200))}&from=${encodeURIComponent(file.url)}`;

/** "12 photos and 1 floor plan". */
export function sentText(photos, floorPlans) {
  const p = photos === 1 ? "1 photo" : `${photos} photos`;
  const f = floorPlans === 1 ? "1 floor plan" : `${floorPlans} floor plans`;
  return floorPlans ? (photos ? `${p} and ${f}` : f) : p;
}
