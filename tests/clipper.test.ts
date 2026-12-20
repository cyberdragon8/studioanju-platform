import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { diffProduct, hasChanges } from "@/lib/clipper/diff";
import { audPriceText, documentLinks, extractFromHtml, looksLikeBlockPage, mergeShopify, shopifyProductJsonUrl, uniquePictures } from "@/lib/clipper/extract";
import { clipExternalId, matchSupplierByDomain, siteOf, supplierNameFromSite } from "@/lib/clipper/suppliers";
import { oakTablePage, plainPage, previewOnlyPage } from "@/lib/clipper/test-pages";
import { bearerToken, corsHeaders, generateToken, hashToken, isExtensionOrigin, looksLikeToken, sameHash, scopeAllows } from "@/lib/clipper/token-format";
import { assertPublicUrl, FetchBlockedError, isPrivateAddress, safeFetch } from "@/lib/net/safe-fetch";
import { robotsAllows } from "@/lib/scraping/site";
import { clipRequestSchema, clipSchema, linkSchema, refreshSchema, tokenNameSchema } from "@/lib/validation/clipper";
// The browser extension's own reader is plain JavaScript, tested here alongside the server's.
import { applyNote, buildClipRequest, extractProduct, normaliseBaseUrl, pageKey, parseDimensions as parseExtensionDimensions, priceText } from "../extension/lib/extract.js";
import { checkManifest, extensionFiles, zipOf, zipPath } from "../scripts/build-clipper.mjs";

const origin = "https://fieldwork.example.com";
const pageUrl = `${origin}/api/clipper/test-page/oak-table`;

describe("address safety", () => {
  it("treats private, loopback, link local and reserved addresses as private", () => {
    for (const address of ["127.0.0.1", "10.0.0.5", "172.16.0.1", "172.31.255.254", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "255.255.255.255", "198.18.0.1", "192.0.0.1", "::1", "::", "fe80::1", "fc00::1", "fd12:3456::1", "::ffff:127.0.0.1", "::ffff:10.0.0.1", "::ffff:7f00:1"]) {
      expect(isPrivateAddress(address), address).toBe(true);
    }
  });

  it("lets public addresses through", () => {
    for (const address of ["8.8.8.8", "1.1.1.1", "172.32.0.1", "100.63.255.255", "203.0.113.9", "2606:4700:4700::1111", "::ffff:8.8.8.8"]) expect(isPrivateAddress(address), address).toBe(false);
  });

  it("treats anything that is not an address as private", () => {
    expect(isPrivateAddress("not-an-address")).toBe(true);
    expect(isPrivateAddress("")).toBe(true);
  });

  it("refuses schemes other than http and https, logins in the address, and internal names", async () => {
    for (const url of ["file:///etc/passwd", "ftp://example.com/x", "javascript:alert(1)", "data:text/html,hi", "gopher://example.com", "https://user:pass@8.8.8.8/", "http://localhost/admin", "http://printer.local/", "http://db.internal/", "http://127.0.0.1:3000/", "http://[::1]/", "http://169.254.169.254/latest/meta-data/", "http://10.1.2.3/", "http://0.0.0.0/", "nonsense"]) {
      await expect(assertPublicUrl(url), url).rejects.toBeInstanceOf(FetchBlockedError);
    }
  });

  it("allows a public address given as a number", async () => {
    await expect(assertPublicUrl("https://8.8.8.8/page")).resolves.toBeInstanceOf(URL);
  });

  it("checks every redirect and refuses one that leads to a private address", async () => {
    for (const location of ["http://127.0.0.1/secret", "http://169.254.169.254/latest/meta-data/", "http://[::1]:8080/", "file:///etc/passwd", "http://localhost/", "//10.0.0.1/"]) {
      const fetchImpl = vi.fn(async () => new Response(null, { status: 302, headers: { location } }));
      await expect(safeFetch("https://8.8.8.8/start", { maxBytes: 1000, fetchImpl }), location).rejects.toBeInstanceOf(FetchBlockedError);
      // The private address is never requested: the check happens before the next hop.
      expect(fetchImpl).toHaveBeenCalledTimes(1);
    }
  });

  it("follows a redirect to another public address and never lets the fetch follow redirects itself", async () => {
    const seen: string[] = [];
    const fetchImpl = vi.fn(async (url: URL, init: { redirect: "manual" }) => {
      seen.push(url.toString());
      expect(init.redirect).toBe("manual");
      return url.pathname === "/start" ? new Response(null, { status: 301, headers: { location: "https://1.1.1.1/final" } }) : new Response("<html>ok</html>", { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });
    });
    const response = await safeFetch("https://8.8.8.8/start", { maxBytes: 1000, fetchImpl });
    expect(seen).toEqual(["https://8.8.8.8/start", "https://1.1.1.1/final"]);
    expect(response.url).toBe("https://1.1.1.1/final");
    expect(response.contentType).toBe("text/html");
  });

  it("stops after too many redirects and at the size limit", async () => {
    const loop = vi.fn(async () => new Response(null, { status: 302, headers: { location: "https://8.8.8.8/again" } }));
    await expect(safeFetch("https://8.8.8.8/start", { maxBytes: 1000, fetchImpl: loop })).rejects.toThrow(/too many times/);
    expect(loop).toHaveBeenCalledTimes(5);
    const big = vi.fn(async () => new Response("x".repeat(5000), { status: 200 }));
    await expect(safeFetch("https://8.8.8.8/big", { maxBytes: 1000, fetchImpl: big })).rejects.toThrow(/too large/);
  });

  it("follows a site's rules for automated visitors", () => {
    const robots = "User-agent: *\nDisallow: /account\nDisallow: /products/private-*\n\nUser-agent: StudioAnjuBot\nDisallow: /trade/";
    expect(robotsAllows(robots, "/products/oak-table")).toBe(true);
    expect(robotsAllows(robots, "/trade/price-list")).toBe(false);
    expect(robotsAllows("User-agent: *\nDisallow: /", "/products/oak-table")).toBe(false);
    expect(robotsAllows("", "/anything")).toBe(true);
  });
});

describe("reading a product page", () => {
  it("reads a page with schema.org product data", () => {
    const page = extractFromHtml(oakTablePage({ origin }), pageUrl)!;
    expect(page.method).toBe("page_data");
    expect(page).toMatchObject({ name: "Harbour Oak Dining Table", brand: "Fieldwork", category: "Dining Tables", sku: "HB-DT-220", priceCents: 245000, currency: "AUD", available: true, materials: "Solid American oak", colour: "Natural Oak" });
    expect(page.description).toContain("solid oak dining table");
    expect([page.widthMm, page.depthMm, page.heightMm]).toEqual([2200, 1000, 750]);
    // Pictures from the product data come first, then the preview tags, without repeats and without the logo.
    expect(page.images).toEqual([1, 2, 3].map((n) => `${origin}/api/clipper/test-page/picture-${n}.png`));
    expect(page.documents).toEqual([
      { name: "Specification Sheet", url: `${origin}/api/clipper/test-page/harbour-oak-spec-sheet.pdf` },
      { name: "Care Guide", url: `${origin}/api/clipper/test-page/care-guide.pdf` },
    ]);
    expect(audPriceText(page)).toBe("2450");
  });

  it("reads stock and price changes from the same page", () => {
    const page = extractFromHtml(oakTablePage({ origin, price: "2695.50", inStock: false }), pageUrl)!;
    expect(page.priceCents).toBe(269550);
    expect(page.available).toBe(false);
    expect(audPriceText(page)).toBe("2695.50");
  });

  it("falls back to Open Graph preview tags, and leaves a foreign price for the designer", () => {
    const url = `${origin}/api/clipper/test-page/preview-only`;
    const page = extractFromHtml(previewOnlyPage({ origin }), url)!;
    expect(page.method).toBe("preview_tags");
    expect(page).toMatchObject({ name: "Dune Linen Armchair", sku: "SH-DUNE-AC", priceCents: 189000, currency: "NZD", colour: "Oatmeal", materials: "washed linen, oak legs" });
    expect([page.widthMm, page.depthMm, page.heightMm]).toEqual([860, 920, 780]);
    expect(page.images).toEqual([`${origin}/api/clipper/test-page/picture-1.png`]);
    expect(audPriceText(page)).toBe("");
  });

  it("finds nothing on a page with no product data, so the AI reader is tried", () => {
    expect(extractFromHtml(plainPage(), `${origin}/range`)).toBeNull();
  });

  it("keeps at most six pictures and drops logos, icons and repeats at other sizes", () => {
    const urls = ["https://cdn.example.com/a_800x.jpg", "https://cdn.example.com/a_200x.jpg", "https://cdn.example.com/logo.png", "https://cdn.example.com/icon-cart.png", "https://cdn.example.com/b.svg", ...Array.from({ length: 9 }, (_, i) => `https://cdn.example.com/p${i}.jpg`)];
    const kept = uniquePictures(urls);
    expect(kept).toHaveLength(6);
    expect(kept[0]).toBe("https://cdn.example.com/a_800x.jpg");
    expect(kept.some((u) => /logo|icon|svg|a_200x/.test(u))).toBe(false);
  });

  it("lists links to PDF files only, as full web links", () => {
    const html = `<a href="/files/Spec%20Sheet.pdf"></a><a href="javascript:void(0)">x.pdf</a><a href="/about">About</a><a href="https://other.example.com/install.PDF?v=2">Installation Guide</a><a href="/files/Spec%20Sheet.pdf">again</a>`;
    expect(documentLinks(html, `${origin}/p/1`)).toEqual([
      { name: "Spec Sheet", url: `${origin}/files/Spec%20Sheet.pdf` },
      { name: "Installation Guide", url: "https://other.example.com/install.PDF?v=2" },
    ]);
  });

  it("fills the gallery and options from a Shopify product's own data", () => {
    const html = `<script src="https://cdn.shopify.com/s/files/theme.js"></script><meta property="og:title" content="Linen Sofa">`;
    const url = "https://shop.example.com/products/linen-sofa";
    expect(shopifyProductJsonUrl(url, html)).toBe("https://shop.example.com/products/linen-sofa.json");
    expect(shopifyProductJsonUrl("https://shop.example.com/collections/sofas", html)).toBeNull();
    expect(shopifyProductJsonUrl(url, "<html></html>")).toBeNull();
    const merged = mergeShopify(extractFromHtml(html, url), { product: { id: 1, handle: "linen-sofa", title: "Linen Sofa", vendor: "Maker", body_html: "<p>Deep seat. W220 x D95 x H80cm</p>", images: [{ src: "https://cdn.shopify.com/a.jpg" }, { src: "https://cdn.shopify.com/b.jpg" }], variants: [{ id: 11, title: "Oatmeal", sku: "LS-OAT", price: "3499.00" }, { id: 12, title: "Slate", sku: "LS-SLA", price: "3599.00" }] } }, url)!;
    expect(merged).toMatchObject({ name: "Linen Sofa", brand: "Maker", priceCents: 349900, sku: "LS-OAT", widthMm: 2200, depthMm: 950, heightMm: 800 });
    expect(merged.images).toEqual(["https://cdn.shopify.com/a.jpg", "https://cdn.shopify.com/b.jpg"]);
    expect(merged.variants).toHaveLength(2);
  });

  it("recognises a bot check shown in place of the page", () => {
    expect(looksLikeBlockPage("<html><head><title>Just a moment...</title></head></html>")).toBe(true);
    expect(looksLikeBlockPage('<html><body><div class="g-recaptcha"></div></body></html>')).toBe(true);
    expect(looksLikeBlockPage(oakTablePage({ origin }))).toBe(false);
  });
});

describe("refresh from the supplier page", () => {
  const saved = { name: "Harbour Oak Dining Table", imageUrl: `${origin}/api/clipper/test-page/picture-1.png`, variants: [{ id: "v1", sku: "HB-DT-220", name: "Standard", retailCents: 245000, available: true }] };

  it("reports nothing when the page matches", () => {
    const diff = diffProduct(saved, extractFromHtml(oakTablePage({ origin }), pageUrl)!);
    expect(hasChanges(diff)).toBe(false);
  });

  it("reports a new price and availability, before and after", () => {
    const diff = diffProduct(saved, extractFromHtml(oakTablePage({ origin, price: "2695.00", inStock: false }), pageUrl)!);
    expect(diff.variants).toEqual([{ variantId: "v1", label: "Standard", price: { before: 245000, after: 269500 }, availability: { before: true, after: false } }]);
    expect(diff.name).toBeNull();
    expect(diff.image).toBeNull();
  });

  it("reports a new name and picture, and treats one picture at another size as the same", () => {
    const page = extractFromHtml(oakTablePage({ origin }), pageUrl)!;
    expect(diffProduct({ ...saved, name: "Old Name", imageUrl: "https://cdn.example.com/old.jpg" }, page)).toMatchObject({ name: { before: "Old Name", after: "Harbour Oak Dining Table" }, image: { before: "https://cdn.example.com/old.jpg", after: page.images[0] } });
    expect(diffProduct({ ...saved, imageUrl: "https://cdn.example.com/a_400x.jpg" }, { ...page, images: ["https://cdn.example.com/a_1200x.jpg"] }).image).toBeNull();
  });

  it("never compares a price in another currency", () => {
    const page = { ...extractFromHtml(oakTablePage({ origin, price: "1500.00" }), pageUrl)!, currency: "USD" };
    expect(diffProduct(saved, page).variants).toEqual([]);
  });

  it("matches options by their code when a product has several", () => {
    const page = { ...extractFromHtml(oakTablePage({ origin }), pageUrl)!, variants: [{ sku: "A", name: "Small", retailCents: 1000, available: true }, { sku: "B", name: "Large", retailCents: 2500, available: true }] };
    const diff = diffProduct({ ...saved, variants: [{ id: "a", sku: "A", name: "Small", retailCents: 1000, available: true }, { id: "b", sku: "B", name: "Large", retailCents: 2000, available: true }, { id: "c", sku: "C", name: "Gone", retailCents: 1, available: true }] }, page);
    expect(diff.variants).toEqual([{ variantId: "b", label: "Large", price: { before: 2000, after: 2500 }, availability: null }]);
  });
});

describe("suppliers", () => {
  const suppliers = [{ id: "1", website: "https://www.fieldwork.example.com/" }, { id: "2", website: "shorehouse.com.au" }, { id: "3", website: null }, { id: "4", website: "not a link at all" }];

  it("matches a link to a supplier by its website", () => {
    expect(matchSupplierByDomain(suppliers, "https://fieldwork.example.com/products/oak-table")?.id).toBe("1");
    expect(matchSupplierByDomain(suppliers, "https://shop.shorehouse.com.au/p/9")?.id).toBe("2");
    expect(matchSupplierByDomain(suppliers, "https://elsewhere.com.au/p/9")).toBeNull();
    expect(matchSupplierByDomain([{ id: "x", website: "https://com.au" }], "https://shorehouse.com.au/p")).toBeNull();
  });

  it("suggests a name and a stable id from the link", () => {
    expect(siteOf("https://www.Fieldwork.example.com/x")).toBe("fieldwork.example.com");
    expect(supplierNameFromSite("https://www.maker-and-co.com.au/products/1")).toBe("Maker And Co");
    expect(clipExternalId("https://www.maker.com.au/products/oak-table/?variant=2#top")).toBe("link:maker.com.au/products/oak-table");
  });
});

describe("clipper tokens", () => {
  it("makes long random tokens and stores only a hash", () => {
    const a = generateToken();
    const b = generateToken();
    expect(a.token).not.toBe(b.token);
    expect(looksLikeToken(a.token)).toBe(true);
    expect(a.token.startsWith("sac_")).toBe(true);
    expect(a.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(a.hash).not.toContain(a.token.slice(4));
    expect(a.prefix).toBe(a.token.slice(0, 10));
    expect(hashToken(a.token)).toBe(a.hash);
    expect(hashToken(b.token)).not.toBe(a.hash);
  });

  it("compares hashes exactly", () => {
    const { hash } = generateToken();
    expect(sameHash(hash, hash)).toBe(true);
    expect(sameHash(hash, hashToken("sac_other"))).toBe(false);
    expect(sameHash(hash, hash.slice(0, 10))).toBe(false);
    expect(sameHash("", "")).toBe(false);
  });

  it("reads a token only from a proper bearer header", () => {
    const { token } = generateToken();
    expect(bearerToken(`Bearer ${token}`)).toBe(token);
    expect(bearerToken(`bearer ${token}`)).toBe(token);
    expect(bearerToken(token)).toBeNull();
    expect(bearerToken(`Basic ${token}`)).toBeNull();
    expect(bearerToken("Bearer sac_short")).toBeNull();
    expect(bearerToken(`Bearer ${token} extra`)).toBeNull();
    expect(bearerToken(null)).toBeNull();
  });

  it("limits a token to clipping", () => {
    expect(scopeAllows("clip", "product.clip")).toBe(true);
    expect(scopeAllows("clip", "session.read")).toBe(true);
    expect(scopeAllows("clip", "projects.read")).toBe(true);
    expect(scopeAllows("clip", "finance.read" as never)).toBe(false);
    expect(scopeAllows("admin", "product.clip")).toBe(false);
    expect(scopeAllows(null, "product.clip")).toBe(false);
  });

  it("answers cross-site requests only for a browser extension's own pages", () => {
    const extension = `chrome-extension://${"abcdefghijklmnop".repeat(2)}`;
    expect(isExtensionOrigin(extension)).toBe(true);
    expect(corsHeaders(extension)["Access-Control-Allow-Origin"]).toBe(extension);
    expect(corsHeaders(extension)["Access-Control-Allow-Headers"]).toContain("Authorization");
    for (const other of ["https://evil.example.com", "https://app.studioanju.com.au", "chrome-extension://short", `chrome-extension://${"abcdefghijklmnop".repeat(2)}.evil.com`, "null", "", null]) {
      expect(isExtensionOrigin(other), String(other)).toBe(false);
      expect(corsHeaders(other)["Access-Control-Allow-Origin"]).toBeUndefined();
    }
  });
});

describe("clip payloads", () => {
  const product = { url: "https://fieldwork.example.com/products/oak-table", name: "Harbour Oak Dining Table", brand: "Fieldwork", category: "", description: "", sku: "HB-DT-220", retail: "2,450.00", trade: "", widthMm: "2200", depthMm: "1000", heightMm: "750", materials: "", colour: "", finish: "", leadTime: "", images: ["https://fieldwork.example.com/a.jpg"], documents: [{ name: "Specification Sheet", url: "https://fieldwork.example.com/spec.pdf" }], supplierId: "", newSupplierName: "Fieldwork", projectId: "", slotId: "" };
  const id = "3f2b0c4e-9a51-4d0e-8a57-1c9f6c2d7e10";
  const errors = (input: unknown) => Object.keys(clipSchema.safeParse(input).error?.flatten().fieldErrors ?? {});

  it("accepts a reviewed product for a new or an existing supplier", () => {
    expect(clipSchema.safeParse(product).success).toBe(true);
    expect(clipSchema.safeParse({ ...product, supplierId: id, newSupplierName: "" }).success).toBe(true);
  });

  it("needs a supplier, a name and the link it came from", () => {
    expect(errors({ ...product, newSupplierName: "" })).toEqual(["newSupplierName"]);
    expect(errors({ ...product, name: "" })).toEqual(["name"]);
    expect(errors({ ...product, url: "" })).toEqual(["url"]);
    expect(errors({ ...product, supplierId: "not-an-id" })).toContain("supplierId");
  });

  it("refuses links that are not web links, wherever they appear", () => {
    for (const bad of ["javascript:alert(1)", "file:///etc/passwd", "data:text/html,x", "ftp://example.com/a.jpg", "/relative.jpg", ""]) {
      expect(errors({ ...product, url: bad }), bad).toEqual(["url"]);
      expect(errors({ ...product, images: [bad] }), bad).toEqual(["images"]);
      expect(errors({ ...product, documents: [{ name: "Spec", url: bad }] }), bad).toEqual(["documents"]);
    }
  });

  it("limits pictures, files, sizes and money", () => {
    expect(errors({ ...product, images: Array.from({ length: 7 }, (_, i) => `https://fieldwork.example.com/${i}.jpg`) })).toEqual(["images"]);
    expect(errors({ ...product, documents: Array.from({ length: 11 }, (_, i) => ({ name: "Spec", url: `https://fieldwork.example.com/${i}.pdf` })) })).toEqual(["documents"]);
    expect(errors({ ...product, retail: "about 2k" })).toEqual(["retail"]);
    expect(errors({ ...product, widthMm: "2.2m" })).toEqual(["widthMm"]);
    expect(errors({ ...product, description: "x".repeat(4001) })).toEqual(["description"]);
  });

  it("needs the project and the item together", () => {
    expect(errors({ ...product, projectId: id })).toEqual(["slotId"]);
    expect(errors({ ...product, slotId: id })).toEqual(["slotId"]);
    expect(clipSchema.safeParse({ ...product, projectId: id, slotId: id }).success).toBe(true);
  });

  it("checks what the extension sends", () => {
    expect(clipRequestSchema.safeParse({ product, destination: "catalogue" }).success).toBe(true);
    expect(clipRequestSchema.safeParse({ product, destination: "everywhere" }).success).toBe(false);
    expect(clipRequestSchema.safeParse({ destination: "catalogue" }).success).toBe(false);
    expect(clipRequestSchema.safeParse(null).success).toBe(false);
  });

  it("checks links, token names and accepted changes", () => {
    expect(linkSchema.safeParse({ url: " https://fieldwork.example.com/p/1 " }).data?.url).toBe("https://fieldwork.example.com/p/1");
    expect(linkSchema.safeParse({ url: "fieldwork.example.com" }).success).toBe(false);
    expect(tokenNameSchema.safeParse({ name: "Work Laptop" }).success).toBe(true);
    expect(tokenNameSchema.safeParse({ name: "x" }).success).toBe(false);
    expect(refreshSchema.safeParse({ name: null, imageUrl: null, variants: [{ variantId: id, retailCents: 269500, available: null }] }).success).toBe(true);
    expect(refreshSchema.safeParse({ name: null, imageUrl: "javascript:x", variants: [] }).success).toBe(false);
    expect(refreshSchema.safeParse({ name: null, imageUrl: null, variants: [{ variantId: id, retailCents: 12.5, available: null }] }).success).toBe(false);
  });
});

describe("the browser extension", () => {
  // What the extension collects from the open page, built from the same pretend pages.
  const collect = (html: string, url: string) => ({
    url,
    title: html.match(/<title>([^<]*)<\/title>/)?.[1] ?? "",
    h1: html.match(/<h1>([^<]*)<\/h1>/)?.[1] ?? "",
    jsonLd: [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => m[1]),
    meta: [...html.matchAll(/<meta property="([^"]+)" content="([^"]*)">/g)].map((m) => [m[1], m[2]] as [string, string]),
    links: [...html.matchAll(/<a href="([^"]+)">([\s\S]*?)<\/a>/g)].map((m) => ({ href: m[1], text: m[2].replace(/<[^>]+>/g, "") })),
    images: [{ src: `${origin}/big-room-shot.jpg`, width: 1600, height: 1200 }, { src: `${origin}/tiny.jpg`, width: 80, height: 80 }],
    text: html.replace(/<script[\s\S]*?<\/script>/g, " ").replace(/<[^>]+>/g, " "),
  });

  it("reads schema.org product data from the open page", () => {
    const found = extractProduct(collect(oakTablePage({ origin }), pageUrl));
    expect(found).toMatchObject({ name: "Harbour Oak Dining Table", brand: "Fieldwork", sku: "HB-DT-220", retail: "2450", currency: "AUD", foreignPrice: "", widthMm: "2200", depthMm: "1000", heightMm: "750", materials: "Solid American oak", colour: "Natural Oak", leadTime: "8 to 10 weeks", available: true, source: "Product data on the page" });
    expect(found.images.slice(0, 3)).toEqual([1, 2, 3].map((n) => `${origin}/api/clipper/test-page/picture-${n}.png`));
    expect(found.namedImages).toBe(3);
    // A large picture in the page is offered after the product's own. A small one is not.
    expect(found.images[3]).toBe(`${origin}/big-room-shot.jpg`);
    expect(found.images).toHaveLength(4);
    expect(found.documents.map((d: { name: string }) => d.name)).toEqual(["Specification Sheet", "Care Guide"]);
  });

  it("reads Open Graph tags and leaves a foreign price empty", () => {
    const found = extractProduct(collect(previewOnlyPage({ origin }), `${origin}/api/clipper/test-page/preview-only`));
    expect(found).toMatchObject({ name: "Dune Linen Armchair", sku: "SH-DUNE-AC", retail: "", foreignPrice: "NZD 1890", widthMm: "860", depthMm: "920", heightMm: "780", colour: "Oatmeal", source: "The page's preview details" });
  });

  it("falls back to the page's heading", () => {
    const found = extractProduct(collect(plainPage(), `${origin}/range`));
    expect(found).toMatchObject({ name: "Ridge Stoneware Lamp", retail: "", source: "The page's heading" });
  });

  it("reads sizes the same way the platform does", () => {
    expect(parseExtensionDimensions("W160 x D90 x H76cm")).toEqual({ widthMm: 1600, depthMm: 900, heightMm: 760 });
    expect(parseExtensionDimensions("220 x 95 x 80")).toBeNull();
    expect(priceText("$1,299.00")).toBe("1299");
    expect(priceText("2450.5")).toBe("2450.50");
    expect(priceText("call us")).toBe("");
  });

  it("puts highlighted text into the chosen field", () => {
    const draft = extractProduct(collect(plainPage(), `${origin}/range`));
    expect(applyNote(draft, "finish", "  Matte   white glaze ").finish).toBe("Matte white glaze");
    expect(applyNote(draft, "dimensions", "Dia 30cm x H 45cm")).toMatchObject({ widthMm: "300", depthMm: "300", heightMm: "450" });
    expect(applyNote(draft, "dimensions", "about a metre").description).toContain("Dimensions: about a metre");
    expect(applyNote(draft, "nonsense", "x")).toBe(draft);
  });

  it("sends exactly what the platform checks for", () => {
    const draft = { ...extractProduct(collect(oakTablePage({ origin }), pageUrl)), trade: "" };
    const request = buildClipRequest(draft, { destination: "catalogue", images: draft.images.slice(0, 2), documents: draft.documents, supplierId: "", newSupplierName: "Fieldwork", projectId: "ignored", slotId: "ignored" });
    expect(request.product.projectId).toBe("");
    const parsed = clipRequestSchema.safeParse(request);
    expect(parsed.error?.issues ?? []).toEqual([]);
  });

  it("accepts only a secure studio address, apart from a local machine", () => {
    expect(normaliseBaseUrl("app.studioanju.com.au/dashboard")).toBe("https://app.studioanju.com.au");
    expect(normaliseBaseUrl("http://localhost:3000/")).toBe("http://localhost:3000");
    expect(normaliseBaseUrl("http://app.studioanju.com.au")).toBeNull();
    expect(normaliseBaseUrl("")).toBeNull();
    expect(pageKey("https://fieldwork.example.com/p/1?v=2#reviews")).toBe("https://fieldwork.example.com/p/1?v=2");
  });

  it("is complete, asks for no site access, and matches the packaged download", () => {
    const files = extensionFiles();
    expect(checkManifest(files)).toEqual([]);
    const manifest = JSON.parse(readFileSync("extension/manifest.json", "utf8"));
    expect(manifest.permissions.sort()).toEqual(["activeTab", "contextMenus", "scripting", "storage"]);
    expect(manifest.host_permissions).toBeUndefined();
    expect(manifest.content_scripts).toBeUndefined();
    // Run pnpm clipper:build after changing anything in extension/.
    expect(existsSync(zipPath), "public/downloads/studio-anju-web-clipper.zip is missing").toBe(true);
    expect(readFileSync(zipPath).equals(zipOf(files)), "the packaged Web Clipper is out of date").toBe(true);
  });

  it("has no em or en dashes in what people read", () => {
    for (const file of ["extension/popup.js", "extension/popup.html", "extension/background.js", "extension/manifest.json", "components/clipper/add-from-link.tsx", "components/clipper/refresh-from-supplier.tsx", "components/clipper/connections.tsx", "components/clipper/setup-steps.tsx", "components/clipper/connect-browser.tsx", "lib/clipper/connect.ts", "components/clipper/product-source.tsx", "lib/clipper/fetch-page.ts"]) expect(/[–—]/.test(readFileSync(file, "utf8")), file).toBe(false);
  });
});
