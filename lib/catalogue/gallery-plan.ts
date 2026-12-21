import { extraPictures } from "@/lib/scraping/gallery";

// The rules for keeping a product's gallery in step with its supplier, with no database in sight, so the tests can
// check them. The work is in gallery.ts (the list) and gallery-copy.ts (the stored copies).

export type GallerySync = {
  /** The extra pictures to keep, in the supplier's order, main picture left out. */
  list: string[];
  /** True when the list is new or differs from the one kept, in its pictures or their order. */
  changed: boolean;
  /** Pictures that were in the kept list and are no longer given: their gallery rows and unused stored copies go. */
  removed: string[];
};

/** What to keep for one product, from the list kept now (null when none is kept yet) and what the supplier gives now. */
export function planGallerySync(kept: string[] | null, hero: string | null | undefined, imageUrls: string[]): GallerySync {
  const list = extraPictures(hero, imageUrls);
  const now = new Set(list);
  const before = kept ?? [];
  const changed = kept === null || before.length !== list.length || before.some((u, i) => u !== list[i]);
  return { list, changed, removed: before.filter((u) => !now.has(u)) };
}

/**
 * Where each picture sits in the gallery: the main picture is 0, so the first extra picture is 1. Gallery rows
 * whose place has moved are given their new place.
 */
export const galleryPosition = (list: string[], url: string): number => list.indexOf(url) + 1;

/** The pictures of a list still to copy: those with no gallery row yet. */
export const picturesToCopy = (list: string[], held: Iterable<string>): string[] => {
  const have = new Set(held);
  return list.filter((u) => !have.has(u));
};

/**
 * Of the stored files a removed picture used, the ones nothing else uses any more and that can be deleted. `stillUsed`
 * holds every file another gallery row or product still points at.
 */
export const unusedFiles = (files: (string | null | undefined)[], stillUsed: Iterable<string>): string[] => {
  const used = new Set(stillUsed);
  return [...new Set(files.filter((f): f is string => Boolean(f)))].filter((f) => !used.has(f));
};
