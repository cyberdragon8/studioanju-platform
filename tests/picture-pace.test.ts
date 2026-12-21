import { describe, expect, it } from "vitest";
import { isSharedImageHost, isSharedPace, isTurnedAway, OWN_HOST_GAP_MS, paceGroup, pictureHost, SHARED_HOST_CONCURRENCY } from "@/lib/catalogue/picture-pace";

describe("picture copy pace", () => {
  it("lets big shared image networks take a few requests at once", () => {
    expect(isSharedImageHost("cdn.shopify.com")).toBe(true);
    expect(isSharedImageHost("static1.squarespace.com")).toBe(true);
    expect(SHARED_HOST_CONCURRENCY).toBe(8);
  });

  it("treats a supplier's own site gently", () => {
    for (const host of ["www.jamessaid.com.au", "livingedge.com.au", "assets.therugest.com", "notcdn.shopify.com.evil.example"]) expect(isSharedImageHost(host)).toBe(false);
    expect(OWN_HOST_GAP_MS).toBeGreaterThanOrEqual(1000);
  });

  it("reads hosts and stops on refusals", () => {
    expect(pictureHost("https://CDN.Shopify.com/s/files/a.jpg")).toBe("cdn.shopify.com");
    expect(pictureHost("livingedge.com.auhttps://x")).toBeNull();
    expect([403, 429, 503].every(isTurnedAway)).toBe(true);
    expect(isTurnedAway(404)).toBe(false);
  });
});

describe("paceGroup", () => {
  it("paces a Shopify store's /cdn/shop/ pictures as Shopify's network", () => {
    const group = paceGroup("https://www.example-store.com.au/cdn/shop/products/a.jpg?v=1&width=1600")!;
    expect(isSharedPace(group)).toBe(true);
  });
  it("keeps other pictures on a supplier's own site one at a time", () => {
    expect(isSharedPace(paceGroup("https://www.example-store.com.au/images/a.jpg")!)).toBe(false);
    expect(isSharedPace(paceGroup("https://cdn.shopify.com/s/files/1/a.jpg")!)).toBe(true);
  });
});
