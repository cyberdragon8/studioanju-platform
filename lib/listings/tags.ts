// Tags on listing files and what importing a choice of them does. Pure, so tests can check it.

import type { ListingItemTag, StagedListingItem } from "@/lib/db/schema/listings";
import { roomKindOf, suggestRoom, type ProjectRoom } from "./rooms";

export const tagNames: Record<ListingItemTag, string> = { exterior: "Exterior", interior: "Interior", floor_plan: "Floor Plan" };
export const listingTags: ListingItemTag[] = ["exterior", "interior", "floor_plan"];

export const MAX_LISTING_FILES = 60;
export const MAX_LISTING_FILE_BYTES = 25 * 1024 * 1024;

/** Words in a file name, caption or picture address that mark it as a floor plan. */
const FLOOR_PLAN = /floor[\s_-]?plan|site[\s_-]?plan/i;
const OUTSIDE = /\b(exterior|facade|façade|front|street|frontage|aerial|drone|backyard|back yard|yard|garden|pool|alfresco|deck|patio|balcony|courtyard)\b/i;

/** The tag a file starts with, from what is known before anyone looks at the picture. */
export function initialTag(file: { contentType: string; name?: string | null; caption?: string | null; floorPlan?: boolean }): ListingItemTag {
  if (file.floorPlan || file.contentType === "application/pdf") return "floor_plan";
  const words = `${file.name ?? ""} ${file.caption ?? ""}`;
  if (FLOOR_PLAN.test(words)) return "floor_plan";
  if (OUTSIDE.test(words)) return "exterior";
  return "interior";
}

/** Turns what was seen in a picture into its tag and room. A floor plan or a PDF keeps its tag whatever is seen. */
export function applySuggestion(item: StagedListingItem, seen: { tag: ListingItemTag; roomLabel: string | null }, rooms: ProjectRoom[]): StagedListingItem {
  if (item.tag === "floor_plan" && item.contentType === "application/pdf") return { ...item, suggested: true };
  const tag = seen.tag;
  const label = tag === "interior" ? (seen.roomLabel ?? item.caption) : null;
  return { ...item, tag, suggested: true, roomLabel: label ? label.slice(0, 80) : null, roomId: tag === "interior" ? suggestRoom(label, rooms) : null };
}

/** Before anything is looked at: a room from the caption alone, such as a listing photo captioned "Kitchen". */
export function roomFromCaption(item: StagedListingItem, rooms: ProjectRoom[]): StagedListingItem {
  if (item.tag !== "interior" || item.roomId || !item.caption || !roomKindOf(item.caption)) return item;
  return { ...item, roomLabel: item.caption.slice(0, 80), roomId: suggestRoom(item.caption, rooms) };
}

export type ListingChoice = { key: string; tag: ListingItemTag; roomId: string | null; inspiration: boolean };

export type ImportPlan = {
  photos: { item: StagedListingItem; tag: "exterior" | "interior"; roomId: string | null; inspiration: boolean }[];
  floorPlans: { item: StagedListingItem; name: string }[];
  discard: StagedListingItem[];
};

/**
 * What importing the designer's choice does: chosen photos become site photos, chosen floor plans go to Floor
 * Plans, the rest are thrown away. A room is only kept for an interior photo, and only a room of this project.
 * A PDF can only be a floor plan. Only photos can be used as inspiration.
 */
export function planImport(items: StagedListingItem[], choices: ListingChoice[], roomIds: Set<string>): ImportPlan {
  const chosen = new Map(choices.map((c) => [c.key, c]));
  const plan: ImportPlan = { photos: [], floorPlans: [], discard: [] };
  for (const item of items) {
    const choice = chosen.get(item.key);
    if (!choice) {
      plan.discard.push(item);
      continue;
    }
    const tag: ListingItemTag = item.contentType === "application/pdf" ? "floor_plan" : choice.tag;
    if (tag === "floor_plan") {
      plan.floorPlans.push({ item, name: "" });
      continue;
    }
    const roomId = tag === "interior" && choice.roomId && roomIds.has(choice.roomId) ? choice.roomId : null;
    plan.photos.push({ item, tag, roomId, inspiration: Boolean(choice.inspiration) });
  }
  const many = plan.floorPlans.length > 1;
  plan.floorPlans = plan.floorPlans.map((f, i) => ({ ...f, name: many ? `Floor Plan ${i + 1}` : "Floor Plan" }));
  return plan;
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The line shown after an import, such as "24 photos added to Site Photos, 1 floor plan sent to Plans". */
export function importSummaryText(summary: { photos: number; floorPlans: number; inspiration?: number }): string {
  const parts: string[] = [];
  if (summary.photos) parts.push(`${count(summary.photos, "photo", "photos")} added to Site Photos`);
  if (summary.floorPlans) parts.push(`${count(summary.floorPlans, "floor plan", "floor plans")} sent to Plans`);
  if (summary.inspiration) parts.push(`${count(summary.inspiration, "photo", "photos")} also saved to Inspiration`);
  return parts.length ? parts.join(", ") : "Nothing was imported";
}

/** Facts about the home, as one short line such as "4 bed, 2 bath, 2 car, 650 m² land". */
export function listingFacts(l: { bedrooms?: number | null; bathrooms?: number | null; carSpaces?: number | null; landSizeM2?: number | null }): string {
  const parts: string[] = [];
  if (l.bedrooms) parts.push(`${l.bedrooms} bed`);
  if (l.bathrooms) parts.push(`${l.bathrooms} bath`);
  if (l.carSpaces) parts.push(`${l.carSpaces} car`);
  if (l.landSizeM2) parts.push(`${l.landSizeM2.toLocaleString("en-AU")} m² land`);
  return parts.join(", ");
}

/** The address of a listing on one of the two big Australian sites, or null for any other address. */
export function listingSite(url: string): "realestate" | "domain" | null {
  try {
    const host = new URL(url).hostname.toLowerCase();
    if (host === "realestate.com.au" || host.endsWith(".realestate.com.au")) return "realestate";
    if (host === "domain.com.au" || host.endsWith(".domain.com.au")) return "domain";
  } catch {
    // Not an address.
  }
  return null;
}

/** Domain's listing id from a listing address, such as 2019876543 from .../12-example-street-suburb-nsw-2000-2019876543. */
export function domainListingId(url: string): string | null {
  if (listingSite(url) !== "domain") return null;
  try {
    const path = new URL(url).pathname.replace(/\/+$/, "");
    const match = path.match(/-(\d{7,12})$/) ?? path.match(/\/(\d{7,12})$/);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

/**
 * What to do with a pasted listing link. realestate.com.au and, without an API key, domain.com.au are never
 * fetched: the designer is pointed to the Web Clipper or an upload instead.
 */
export function listingLinkAdvice(url: string, domainEnabled: boolean): "fetch" | "clipper_realestate" | "clipper_domain" | "not_a_listing" {
  const site = listingSite(url.trim());
  if (site === "realestate") return "clipper_realestate";
  if (site === "domain") return domainEnabled && domainListingId(url.trim()) ? "fetch" : domainEnabled ? "not_a_listing" : "clipper_domain";
  return "not_a_listing";
}
