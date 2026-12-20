import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseDomainListing } from "@/lib/listings/domain";
import { listingLinkAdvice } from "@/lib/listings/tags";
import { domainListingPage, domainListingUrl, reaListingPage, reaListingUrl } from "@/lib/listings/test-pages";
import { listingClipSchema } from "@/lib/validation/listings";
import { buildListingRequest, extractListing, isListingPage, landSizeFrom, listingFactsLine, listingSiteOf } from "../extension/lib/listing.js";
import { checkManifest, extensionFiles, LISTING_PAGES, LISTING_PICTURE_SERVERS } from "../scripts/build-clipper.mjs";

// What lib/collect.js's collectListing reads from the open page, built from the made-up pages the same way.
function collect(html: string, url: string) {
  const scripts = [...html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)];
  return {
    url,
    title: html.match(/<title>([^<]*)<\/title>/)?.[1] ?? "",
    h1: html.match(/<h1>([^<]*)<\/h1>/)?.[1] ?? "",
    jsonLd: scripts.filter((m) => m[1].includes("application/ld+json")).map((m) => m[2]),
    meta: [...html.matchAll(/<meta (?:property|name)="([^"]+)" content="([^"]*)">/g)].map((m) => [m[1], m[2]] as [string, string]),
    scripts: scripts.filter((m) => !m[1].includes("application/ld+json") && /reastatic\.net|domainstatic\.com\.au|__NEXT_DATA__|floorplan/i.test(m[0])).map((m) => m[2]),
    images: [...html.matchAll(/<img src="([^"]+)" alt="([^"]*)">/g)].map((m) => ({ src: m[1], alt: m[2] })),
    labels: [...html.matchAll(/aria-label="([^"]+)"/g)].map((m) => m[1]).filter((t) => /\b(bed|bath|car|parking|garage|land)/i.test(t)),
    text: html
      .replace(/<script[\s\S]*?<\/script>/g, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " "),
  };
}

describe("clipping a listing in the browser", () => {
  it("knows a listing page from a search page", () => {
    expect(listingSiteOf(reaListingUrl)).toBe("realestate");
    expect(isListingPage(reaListingUrl)).toBe(true);
    expect(isListingPage(domainListingUrl)).toBe(true);
    expect(isListingPage("https://www.realestate.com.au/buy/in-exampleton,+nsw+2999/list-1")).toBe(false);
    expect(isListingPage("https://www.domain.com.au/sale/exampleton-nsw-2999/")).toBe(false);
    expect(isListingPage("https://www.example.com/property-house-nsw-exampleton-140000001")).toBe(false);
  });

  it("reads a realestate.com.au style listing: facts, the gallery and the floor plan, not the logo or other homes", () => {
    const listing = extractListing(collect(reaListingPage, reaListingUrl));
    expect(listing).toMatchObject({ site: "realestate", address: "7 Pretend Parade, Exampleton NSW 2999", bedrooms: 4, bathrooms: 2, carSpaces: 2, landSizeM2: 650 });
    expect(listing.photos.map((p: { url: string }) => p.url)).toEqual(["aaaa1111", "bbbb2222", "cccc3333"].map((h) => `https://i2.au.reastatic.net/1600x1200-resize,extend/${h}/image.jpg`));
    // The caption comes from the picture's description on the page.
    expect(listing.photos[1].caption).toBe("Kitchen");
    expect(listing.floorPlans.map((p: { url: string }) => p.url)).toEqual(["https://i2.au.reastatic.net/1600x1200-resize,extend/ffff9999/image.jpg"]);
    const everything = JSON.stringify(listing);
    expect(everything).not.toContain("logo");
    expect(everything).not.toContain("eeee5555");
  });

  it("reads a domain.com.au style listing, keeping the largest copy of each photo", () => {
    const listing = extractListing(collect(domainListingPage, domainListingUrl));
    expect(listing).toMatchObject({ site: "domain", address: "12 Sample Street, Exampleton NSW 2999", bedrooms: 3, bathrooms: 2, carSpaces: 1, landSizeM2: 1200 });
    expect(listing.photos).toHaveLength(4);
    expect(listing.photos[0].url).toContain("fit-in/1920x1080");
    expect(listing.photos[0].url).toContain("-w1920-h1280");
    expect(listing.floorPlans).toHaveLength(1);
    expect(listing.floorPlans[0].url).toContain("2019876543_fp1");
    expect(JSON.stringify(listing)).not.toContain("agent");
    expect(listingFactsLine(listing)).toBe("3 bed, 2 bath, 1 car, 1,200 m² land");
  });

  it("falls back to the page's own pictures when its data names none", () => {
    const page = `<html><head><title>1 Made Up Road | Domain</title></head><body><img src="https://rimh2.domainstatic.com.au/x=/fit-in/1600x1000/999_1_1-w1600-h1000" alt="Living room"><img src="https://rimh2.domainstatic.com.au/x=/fit-in/1600x1000/999_fp-w1600-h1000" alt="Floor plan"></body></html>`;
    const listing = extractListing(collect(page, "https://www.domain.com.au/1-made-up-road-exampleton-nsw-2999-2019000001"));
    expect(listing.photos.map((p: { caption: string }) => p.caption)).toEqual(["Living room"]);
    expect(listing.floorPlans).toHaveLength(1);
    expect(listing.address).toBe("1 Made Up Road");
  });

  it("reads land sizes in square metres, hectares and acres", () => {
    expect(landSizeFrom("Land size: 650m²")).toBe(650);
    expect(landSizeFrom("Land area approx 1,012 sqm")).toBe(1012);
    expect(landSizeFrom("on 2 ha land")).toBe(20000);
    expect(landSizeFrom("2 ha block")).toBe(20000);
    expect(landSizeFrom("Land 1.5 acres")).toBe(6070);
    expect(landSizeFrom("A sunny home")).toBeNull();
  });

  it("sends exactly what the platform checks for", () => {
    const listing = extractListing(collect(reaListingPage, reaListingUrl));
    const request = buildListingRequest(listing, { projectId: "4a6f0a5e-5b0f-4c8e-9a43-2c1d1f0e9b11", files: 4 });
    const parsed = listingClipSchema.safeParse(request);
    expect(parsed.error?.issues ?? []).toEqual([]);
    expect(listingClipSchema.safeParse({ ...request, url: "https://www.example.com/house" }).success).toBe(false);
    expect(listingClipSchema.safeParse({ ...request, files: 0 }).success).toBe(false);
  });

  it("asks for no site access up front, and only the listing picture servers when sending", () => {
    const manifest = JSON.parse(readFileSync("extension/manifest.json", "utf8"));
    expect(manifest.host_permissions).toBeUndefined();
    expect(manifest.optional_host_permissions).toEqual([...LISTING_PICTURE_SERVERS, ...LISTING_PAGES]);
    expect(manifest.description.length).toBeLessThanOrEqual(132);
    expect(checkManifest(extensionFiles())).toEqual([]);
    expect(checkManifest(extensionFiles().map((f: { name: string; data: Buffer }) => (f.name === "manifest.json" ? { ...f, data: Buffer.from(JSON.stringify({ ...manifest, optional_host_permissions: ["<all_urls>"] })) } : f)))).toContain("optional host permission not allowed: <all_urls>");
  });

  it("has no em or en dashes in what people read", () => {
    for (const file of ["extension/lib/listing.js", "extension/lib/collect.js", "components/listings/listing-import.tsx", "components/listings/site-photo-card.tsx", "app/(app)/projects/listing-actions.ts", "app/api/clipper/listing/route.ts"]) expect(/[–—]/.test(readFileSync(file, "utf8")), file).toBe(false);
  });
});

describe("pasted listing links", () => {
  it("never fetches realestate.com.au, and fetches domain.com.au only with an API key", () => {
    expect(listingLinkAdvice(reaListingUrl, true)).toBe("clipper_realestate");
    expect(listingLinkAdvice(reaListingUrl, false)).toBe("clipper_realestate");
    expect(listingLinkAdvice(domainListingUrl, true)).toBe("fetch");
    expect(listingLinkAdvice(domainListingUrl, false)).toBe("clipper_domain");
    expect(listingLinkAdvice("https://www.domain.com.au/sale/exampleton-nsw-2999/", true)).toBe("not_a_listing");
    expect(listingLinkAdvice("https://www.example.com/house", true)).toBe("not_a_listing");
  });
});

describe("Domain's listings API", () => {
  // Made-up response in the shape the API documents: addressParts, bedrooms, media with category and type.
  const response = {
    id: 2019876543,
    objective: "sale",
    addressParts: { displayAddress: "12 Sample Street, Exampleton NSW 2999", suburb: "Exampleton" },
    bedrooms: 3.0,
    bathrooms: 2.0,
    carspaces: 1.0,
    landAreaSqm: 1200,
    media: [
      { category: "image", type: "photo", url: "https://bucket-api.domain.com.au/v1/bucket/image/2019876543_1_1_240101_101010-w1600-h1067" },
      { category: "floorplan", type: "floorplan", url: "https://bucket-api.domain.com.au/v1/bucket/image/2019876543_fp1_240101" },
      { category: "image", type: "photo", url: "https://bucket-api.domain.com.au/v1/bucket/image/2019876543_2_1_240101_101010-w1600-h1067" },
      { category: "video", type: "video", url: "https://www.youtube.com/watch?v=madeup" },
      { category: "image", type: "photo", url: "http://insecure.example.com/x.jpg" },
      { category: "image", type: "photo", url: "https://bucket-api.domain.com.au/v1/bucket/image/2019876543_1_1_240101_101010-w1600-h1067" },
    ],
  };

  it("reads the facts, photos first then floor plans, without videos, repeats or insecure addresses", () => {
    const parsed = parseDomainListing(response);
    expect(parsed).toMatchObject({ externalId: "2019876543", address: "12 Sample Street, Exampleton NSW 2999", bedrooms: 3, bathrooms: 2, carSpaces: 1, landSizeM2: 1200 });
    expect(parsed.files.map((f) => [f.url.split("/").pop(), f.floorPlan])).toEqual([
      ["2019876543_1_1_240101_101010-w1600-h1067", false],
      ["2019876543_2_1_240101_101010-w1600-h1067", false],
      ["2019876543_fp1_240101", true],
    ]);
  });

  it("copes with a response missing most fields", () => {
    expect(parseDomainListing(null)).toEqual({ externalId: null, address: null, bedrooms: null, bathrooms: null, carSpaces: null, landSizeM2: null, files: [] });
    expect(parseDomainListing({ propertyDetails: { landArea: 450, bedrooms: 2 } })).toMatchObject({ landSizeM2: 450, bedrooms: 2 });
  });
});
