import { z } from "zod";
import { productSchema } from "./catalogue";
import { isWebUrl, url } from "./common";

// Shared by the Add From a Link form, the Web Clipper settings page and the clipper API, so the browser,
// the extension and the server all check the same things.

const text = (max: number) => z.string().trim().max(max, `Keep this under ${max.toLocaleString("en-AU")} characters`);

export { isWebUrl };

const webUrl = url;

export const linkSchema = z.object({ url: webUrl("Paste the full link to the product's page, starting with https://") });
export type LinkInput = z.infer<typeof linkSchema>;

export const MAX_CLIP_IMAGES = 6;
export const MAX_CLIP_DOCUMENTS = 10;

const optionalId = z.union([z.uuid(), z.literal("")]);

// A product read from a page, as the designer saves it. The same fields as a product added by hand, plus the
// pictures that were ticked, any specification files, and where it should go.
export const clipSchema = productSchema
  .omit({ supplierId: true, imageUrl: true, url: true })
  .extend({
    url: webUrl("The product needs the link it came from"),
    supplierId: optionalId,
    // Used when no supplier is chosen: a new supplier is made with this name and the link's website.
    newSupplierName: text(120),
    images: z.array(webUrl("Each picture needs a full web link")).max(MAX_CLIP_IMAGES, `Choose ${MAX_CLIP_IMAGES} pictures or fewer`),
    documents: z.array(z.object({ name: z.string().trim().min(1, "Give the file a name").max(160), url: webUrl("Each file needs a full web link") })).max(MAX_CLIP_DOCUMENTS, `Attach ${MAX_CLIP_DOCUMENTS} files or fewer`),
    finish: text(200),
    leadTime: text(200),
    // Set together to also add the product as an option on a project's item.
    projectId: optionalId,
    slotId: optionalId,
  })
  .superRefine((value, ctx) => {
    if (!value.supplierId && value.newSupplierName.length < 2) ctx.addIssue({ code: "custom", path: ["newSupplierName"], message: "Choose a supplier, or enter a name for a new one" });
    if (Boolean(value.projectId) !== Boolean(value.slotId)) ctx.addIssue({ code: "custom", path: ["slotId"], message: "Choose the project and the item together" });
  });
export type ClipInput = z.infer<typeof clipSchema>;

// What the extension sends. The same product fields, plus where to send it.
export const clipRequestSchema = z.object({
  product: clipSchema,
  // Catalogue only, or the catalogue and a project's item. A product always goes into the catalogue, because
  // an item's options are catalogue products.
  destination: z.enum(["catalogue", "item"], "Choose where to send the product"),
});
export type ClipRequest = z.infer<typeof clipRequestSchema>;

export const tokenNameSchema = z.object({ name: z.string().trim().min(2, "Give the connection a name, such as Work Laptop").max(60, "Keep the name under 60 characters") });
export type TokenNameInput = z.infer<typeof tokenNameSchema>;

// What a designer accepts after the supplier's page is read again.
export const refreshSchema = z.object({
  name: z.string().trim().min(2).max(200).nullable(),
  imageUrl: webUrl("That picture link is not valid").nullable(),
  variants: z.array(z.object({ variantId: z.uuid(), retailCents: z.number().int().min(0).max(2_000_000_000).nullable(), available: z.boolean().nullable() })).max(60),
});
export type RefreshInput = z.infer<typeof refreshSchema>;
