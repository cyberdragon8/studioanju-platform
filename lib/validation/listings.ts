import { z } from "zod";
import { listingSite } from "@/lib/listings/tags";

// What the Web Clipper sends when the designer clips a listing they are viewing. Shared by the clipper API and the
// tests that check the extension sends exactly this. The photos follow one at a time, fetched in the designer's
// own browser.

const count = z.number().int().min(0).max(50).nullable().default(null);

export const listingClipSchema = z.object({
  projectId: z.uuid("Choose the project"),
  url: z
    .string()
    .trim()
    .max(1000)
    .refine((u) => listingSite(u) !== null, "Open a listing on realestate.com.au or domain.com.au"),
  address: z.string().trim().max(300).default(""),
  bedrooms: count,
  bathrooms: count,
  carSpaces: count,
  landSizeM2: z.number().int().min(0).max(10_000_000).nullable().default(null),
  files: z.number().int().min(1, "Tick at least one photo or floor plan").max(60, "Send up to 60 photos and floor plans at a time"),
});

export type ListingClip = z.infer<typeof listingClipSchema>;

// The one click import: the same facts, with the one time ticket from The Property in place of a chosen project.
// The ticket says which project the listing goes to. Only realestate.com.au pages are opened this way.
export const listingTicketSchema = listingClipSchema.omit({ projectId: true }).extend({
  ticket: z.string().trim().max(100),
  url: z
    .string()
    .trim()
    .max(1000)
    .refine((u) => listingSite(u) === "realestate", "Open the home on realestate.com.au"),
});

export const listingFileQuery = z.object({
  kind: z.enum(["photo", "floor_plan"]).catch("photo"),
  caption: z.string().max(200).catch(""),
});
