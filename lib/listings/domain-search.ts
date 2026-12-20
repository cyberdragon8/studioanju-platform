// Searching Domain's official listings API by a project's address, and picking the listing for that home from
// what it sends back (POST https://api.domain.com.au/v1/listings/residential/_search). Pure, so tests can check it.

import { streetKey, type AuAddress } from "./address";

export type DomainMatch = { id: string; address: string; photoUrl: string | null; bedrooms: number | null; bathrooms: number | null; carSpaces: number | null; listingType: string | null };

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : typeof v === "number" ? String(v) : null);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v) : null);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** An address can be searched once its suburb and state are known, and it can be matched once its number is. */
export const domainSearchable = (a: AuAddress | null): a is AuAddress & { suburb: string; state: string; number: string; streetName: string } => Boolean(a?.suburb && a.state && a.number && a.streetName);

/** The search body for one suburb. Listings for sale first, then sold ones, as the client has often just bought. */
export function domainSearchBody(a: AuAddress & { suburb: string; state: string }, listingType: "Sale" | "Sold") {
  return {
    listingType,
    pageSize: 100,
    locations: [{ state: a.state, suburb: a.suburb, postCode: a.postcode ?? undefined, includeSurroundingSuburbs: false }],
  };
}

const sameNumber = (a: string | null, b: string | null) => Boolean(a && b && a.toLowerCase().replace(/\s/g, "") === b.toLowerCase().replace(/\s/g, ""));

/**
 * The listing in a search result that is this home: the same street number and street, and the same unit when the
 * address has one. Null when none match, so the designer is never shown someone else's home.
 */
export function pickDomainMatch(raw: unknown, a: AuAddress): DomainMatch | null {
  const want = streetKey(a.streetName);
  let best: { score: number; match: DomainMatch } | null = null;
  for (const entry of Array.isArray(raw) ? raw : []) {
    const e = obj(entry);
    if (e.type !== undefined && e.type !== "PropertyListing") continue;
    const l = obj(e.listing);
    const d = obj(l.propertyDetails);
    const id = str(l.id);
    if (!id || !/^\d{5,12}$/.test(id)) continue;
    if (!sameNumber(str(d.streetNumber), a.number) || streetKey(str(d.street)) !== want) continue;
    const unit = str(d.unitNumber);
    let score = 2;
    if (a.unit) {
      if (!sameNumber(unit, a.unit)) continue;
      score++;
    } else if (unit) {
      score--;
    }
    if (a.postcode && str(d.postcode) === a.postcode) score++;
    const media = (Array.isArray(l.media) ? l.media : []).map(obj);
    const photo = media.find((m) => /image|photo/i.test(str(m.category) ?? "") && /^https:\/\//.test(str(m.url) ?? ""));
    const match: DomainMatch = {
      id,
      address: str(d.displayableAddress) ?? a.label,
      photoUrl: photo ? str(photo.url) : null,
      bedrooms: num(d.bedrooms),
      bathrooms: num(d.bathrooms),
      carSpaces: num(d.carspaces),
      listingType: str(l.listingType),
    };
    if (!best || score > best.score) best = { score, match };
  }
  return best?.match ?? null;
}
