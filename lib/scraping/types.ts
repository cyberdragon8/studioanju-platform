export type ScrapedVariant = {
  externalId: string;
  sku: string | null;
  name: string;
  retailCents: number | null;
  tradeCents: number | null;
  available: boolean;
};

export type ScrapedProduct = {
  externalId: string;
  name: string;
  brand: string | null;
  category: string | null;
  description: string | null;
  url: string | null;
  imageUrl: string | null;
  variants: ScrapedVariant[];
  // Sizes read from the supplier's page. They fill in a product that has no sizes yet and never replace
  // sizes that are already saved, so a correction made by hand is kept.
  sizes?: { widthMm: number | null; depthMm: number | null; heightMm: number | null } | null;
  // The supplier's own version of the product, such as a Shopify updated_at plus a fingerprint of its prices and
  // stock. Saved with the product, so a later update can skip it when the version has not moved.
  sourceVersion?: string | null;
  // Set when the product's own page was read, so that page is not read again just to look for sizes.
  pageRead?: boolean;
  // Only set by manual entry and CSV import. A scrape leaves these as they are.
  extras?: { widthMm: number | null; depthMm: number | null; heightMm: number | null; materials: string | null; colour: string | null };
};

export const stripHtml = (html: string | null | undefined) =>
  (html ?? "")
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#0?39;|&rsquo;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim();

export const clip = (value: string | null | undefined, max: number) => {
  const text = (value ?? "").trim();
  return text ? text.slice(0, max) : null;
};
