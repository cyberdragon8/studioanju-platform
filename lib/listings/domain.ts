// Reading a listing returned by Domain's official listings API (GET https://api.domain.com.au/v1/listings/{id}).
// Pure, so tests can check it against a made-up response. Fields not present are left empty.

export type ListingFile = { url: string; caption: string | null; floorPlan: boolean };
export type ParsedListing = { externalId: string | null; address: string | null; bedrooms: number | null; bathrooms: number | null; carSpaces: number | null; landSizeM2: number | null; files: ListingFile[] };

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v) : typeof v === "string" && /^\d+(\.\d+)?$/.test(v.trim()) ? Math.round(Number(v)) : null);
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

const MAX_FILES = 60;

export function parseDomainListing(raw: unknown): ParsedListing {
  const l = obj(raw);
  const parts = obj(l.addressParts);
  const details = obj(l.propertyDetails);
  const files: ListingFile[] = [];
  const seen = new Set<string>();
  for (const entry of Array.isArray(l.media) ? l.media : []) {
    const m = obj(entry);
    const url = str(m.url);
    if (!url || !/^https:\/\//.test(url) || seen.has(url)) continue;
    const kind = `${str(m.category) ?? ""} ${str(m.type) ?? ""}`.toLowerCase();
    // Videos and virtual tours are left out. Photos and floor plans are kept.
    const floorPlan = /floor ?plan/.test(kind);
    if (!floorPlan && !/image|photo/.test(kind)) continue;
    seen.add(url);
    files.push({ url, caption: str(m.caption) ?? str(m.description), floorPlan });
    if (files.length >= MAX_FILES) break;
  }
  const land = num(l.landAreaSqm) ?? num(details.landArea) ?? num(l.landArea);
  return {
    externalId: l.id != null ? String(l.id).slice(0, 40) : null,
    address: str(parts.displayAddress) ?? str(details.displayableAddress) ?? null,
    bedrooms: num(l.bedrooms) ?? num(details.bedrooms),
    bathrooms: num(l.bathrooms) ?? num(details.bathrooms),
    carSpaces: num(l.carspaces) ?? num(details.carspaces),
    landSizeM2: land,
    // Floor plans after the photos, the order the picker shows them.
    files: [...files.filter((f) => !f.floorPlan), ...files.filter((f) => f.floorPlan)],
  };
}
