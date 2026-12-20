import { describe, expect, it } from "vitest";
import { isSharedImageHost, isTurnedAway, OWN_HOST_GAP_MS, pictureHost, SHARED_HOST_CONCURRENCY } from "@/lib/catalogue/picture-pace";

describe("picture copy pace", () => {
  it("lets big shared image networks take a few requests at once", () => {
    expect(isSharedImageHost("cdn.shopify.com")).toBe(true);
    expect(isSharedImageHost("static1.squarespace.com")).toBe(true);
    expect(SHARED_HOST_CONCURRENCY).toBe(4);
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
