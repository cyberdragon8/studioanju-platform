import sharp from "sharp";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const blobGet = vi.fn();
vi.mock("@vercel/blob", () => ({ get: (...args: unknown[]) => blobGet(...args) }));

const { contentKey, fittedSize, isVariantName, makeVariants, parseVariantPathname, PICTURE_SIZES, variantName, variantPathname } = await import("@/lib/catalogue/picture-variants");
const { cacheSeconds, LINK_WEEK_SECONDS, linkExpiry, pictureLink, pictureLinkKey, signPicture, verifyPicture } = await import("@/lib/catalogue/picture-links");
const { galleryPicture, productPicture } = await import("@/lib/catalogue/picture-src");
const { missingOutputWhere } = await import("@/lib/catalogue/ingest-plan");
const { INGEST_STAGES, SHOWN_STAGES } = await import("@/lib/catalogue/ingest-driver");

const STUDIO = "11111111-1111-4111-8111-111111111111";
const PRODUCT = "22222222-2222-4222-8222-222222222222";
const KEY32 = "0123456789abcdef0123456789abcdef";
const key = pictureLinkKey("test secret")!;
const NOW = Date.UTC(2026, 11, 20, 10, 0, 0);

describe("small copy names", () => {
  it("names each copy after the picture's content, size and version, in the studio's folder", () => {
    expect(variantName(KEY32, "thumb")).toBe(`${KEY32}-thumb-v2.webp`);
    expect(variantPathname(STUDIO, KEY32, "medium")).toBe(`studios/${STUDIO}/pictures/${KEY32}-medium-v2.webp`);
    expect(contentKey(Buffer.from("same bytes"))).toBe(contentKey(Buffer.from("same bytes")));
    expect(contentKey(Buffer.from("same bytes"))).not.toBe(contentKey(Buffer.from("other bytes")));
    expect(contentKey(Buffer.from("x"))).toMatch(/^[0-9a-f]{32}$/);
    expect(() => variantName("../../etc", "thumb")).toThrow();
  });

  it("reads a copy's path back, and nothing else", () => {
    expect(parseVariantPathname(variantPathname(STUDIO, KEY32, "thumb"))).toEqual({ studioId: STUDIO, name: `${KEY32}-thumb-v2.webp` });
    for (const path of [`studios/${STUDIO}/products/src-${KEY32}.jpg`, `studios/${STUDIO}/pictures/../projects/x.webp`, `studios/${STUDIO}/pictures/${KEY32}-huge-v2.webp`, `studios/${STUDIO}/pictures/sub/${KEY32}-thumb-v2.webp`])
      expect(parseVariantPathname(path), path).toBeNull();
    expect(isVariantName(`${KEY32}-thumb-v2.webp`)).toBe(true);
    expect(isVariantName(`${KEY32}-thumb-v2.webp/../x`)).toBe(false);
  });

  it("keeps the shape and never enlarges", () => {
    expect(fittedSize(2000, 1500, 400)).toEqual({ width: 400, height: 300 });
    expect(fittedSize(300, 900, 400)).toEqual({ width: 300, height: 900 });
  });
});

describe("making the copies", () => {
  it("uses high quality sizes: 800 at q84, 1600 at q88 and 2400 at q90", () => {
    expect(PICTURE_SIZES).toEqual({ thumb: { width: 800, quality: 84 }, medium: { width: 1600, quality: 88 }, large: { width: 2400, quality: 90 } });
  });

  it("makes 800, 1600 and 2400 pixel WebPs in sRGB, a tiny preview and the main colour", async () => {
    const photo = await sharp({ create: { width: 3200, height: 2400, channels: 3, background: { r: 180, g: 120, b: 60 } } }).jpeg({ quality: 95 }).toBuffer();
    const made = await makeVariants(photo);
    expect(made.key).toBe(contentKey(photo));
    expect([made.width, made.height]).toEqual([3200, 2400]);
    const thumb = await sharp(made.thumb).metadata();
    const medium = await sharp(made.medium).metadata();
    const large = await sharp(made.large).metadata();
    expect([thumb.format, thumb.width, thumb.height]).toEqual(["webp", 800, 600]);
    expect([medium.format, medium.width, medium.height]).toEqual(["webp", 1600, 1200]);
    expect([large.format, large.width, large.height]).toEqual(["webp", 2400, 1800]);
    expect(large.space).toBe("srgb");
    expect(large.hasProfile).toBe(true);
    expect(made.thumb.length).toBeLessThan(made.medium.length);
    expect(made.blur).toMatch(/^data:image\/webp;base64,/);
    expect(made.blur.length).toBeLessThan(400);
    expect(made.colour).toMatch(/^#[0-9a-f]{6}$/);
  });

  it("turns a sideways photo upright and never enlarges a small picture", async () => {
    const sideways = await sharp({ create: { width: 300, height: 200, channels: 3, background: "#ffffff" } }).withMetadata({ orientation: 6 }).jpeg().toBuffer();
    const made = await makeVariants(sideways);
    expect([made.width, made.height]).toEqual([200, 300]);
    for (const copy of [made.thumb, made.medium, made.large]) expect((await sharp(copy).metadata()).width).toBe(200);
  });

  it("refuses something that is not a picture", async () => {
    await expect(makeVariants(Buffer.from("not a picture at all"))).rejects.toThrow();
  });
});

describe("signed links", () => {
  const path = variantPathname(STUDIO, KEY32, "thumb");

  it("signs the path and an expiry rounded to whole weeks, good for one to two weeks", () => {
    const link = pictureLink(path, key, NOW)!;
    expect(link).toMatch(new RegExp(`^/api/pictures/${STUDIO}/${KEY32}-thumb-v2\\.webp\\?e=\\d+&s=[A-Za-z0-9_-]{32}$`));
    const expires = linkExpiry(NOW);
    expect(expires % LINK_WEEK_SECONDS).toBe(0);
    expect(expires * 1000 - NOW).toBeGreaterThan(LINK_WEEK_SECONDS * 1000);
    expect(expires * 1000 - NOW).toBeLessThanOrEqual(2 * LINK_WEEK_SECONDS * 1000);
    // The same link all week, so the browser's cache keeps working from page to page.
    expect(pictureLink(path, key, NOW + 60 * 60 * 1000)).toBe(link);
  });

  it("accepts its own signature and nothing else", () => {
    const expires = linkExpiry(NOW);
    const signature = signPicture(path, expires, key);
    expect(verifyPicture(path, expires, signature, key, NOW)).toBe(true);
    expect(verifyPicture(variantPathname(STUDIO, KEY32, "medium"), expires, signature, key, NOW)).toBe(false);
    expect(verifyPicture(path, expires + LINK_WEEK_SECONDS, signature, key, NOW)).toBe(false);
    expect(verifyPicture(path, expires, signature.replace(/^./, (c) => (c === "A" ? "B" : "A")), key, NOW)).toBe(false);
    expect(verifyPicture(path, expires, signature, pictureLinkKey("another secret")!, NOW)).toBe(false);
    expect(verifyPicture(path, expires, "", key, NOW)).toBe(false);
    expect(verifyPicture(path, Number.NaN, signature, key, NOW)).toBe(false);
  });

  it("stops working once expired, and refuses expiries further out than it ever signs", () => {
    const expires = linkExpiry(NOW);
    expect(verifyPicture(path, expires, signPicture(path, expires, key), key, expires * 1000 + 1)).toBe(false);
    const farOff = expires + 10 * LINK_WEEK_SECONDS;
    expect(verifyPicture(path, farOff, signPicture(path, farOff, key), key, NOW)).toBe(false);
  });

  it("lets caches keep a copy until its link expires, never longer", () => {
    expect(cacheSeconds(linkExpiry(NOW), NOW)).toBe(linkExpiry(NOW) - NOW / 1000);
    expect(cacheSeconds(100, NOW)).toBe(0);
  });

  it("makes no link for a path that is not a small copy, or without a key", () => {
    expect(pictureLink(`studios/${STUDIO}/products/src-${KEY32}.jpg`, key, NOW)).toBeNull();
    expect(pictureLink(path, null, NOW)).toBeNull();
    expect(pictureLink(null, key, NOW)).toBeNull();
    expect(pictureLinkKey("")).toBeNull();
  });
});

describe("which picture a page shows", () => {
  const stored = { id: PRODUCT, imageUrl: "https://supplier.example/sofa.jpg", imageBlobPathname: `studios/${STUDIO}/products/src-${KEY32}.jpg` };
  const withCopies = { ...stored, imageThumbPathname: variantPathname(STUDIO, KEY32, "thumb"), imageMediumPathname: variantPathname(STUDIO, KEY32, "medium"), imageLargePathname: variantPathname(STUDIO, KEY32, "large"), imageWidth: 3200, imageHeight: 2400, imageBlur: "data:image/webp;base64,AAAA", imageColour: "#b47a3c" };

  it("shows a tile from the signed thumbnail at the right size, with its preview", () => {
    const tile = productPicture(withCopies, "tile", key, NOW)!;
    expect(tile.src).toMatch(/^\/api\/pictures\/.+-thumb-v2\.webp\?/);
    expect(tile.srcSet).toBeNull();
    expect([tile.width, tile.height]).toEqual([800, 600]);
    expect(tile.blur).toBe(withCopies.imageBlur);
    expect(tile.colour).toBe("#b47a3c");
  });

  it("offers medium and large to a detail view, for the browser to pick by pixel density", () => {
    const detail = productPicture(withCopies, "detail", key, NOW)!;
    expect(detail.src).toMatch(/-medium-v2\.webp\?/);
    expect([detail.width, detail.height]).toEqual([1600, 1200]);
    expect(detail.srcSet).toMatch(/-medium-v2\.webp\?\S+ 1600w, \S+-large-v2\.webp\?\S+ 2400w$/);
    // A picture narrower than 1600 has copies of the same width: nothing to choose between.
    expect(productPicture({ ...withCopies, imageWidth: 1200, imageHeight: 900 }, "detail", key, NOW)!.srcSet).toBeNull();
    expect(productPicture({ ...withCopies, imageWidth: 2000, imageHeight: 1000 }, "detail", key, NOW)!.srcSet).toMatch(/ 1600w, .+ 2000w$/);
  });

  it("falls back to the original through the old address while the copies are missing", () => {
    expect(productPicture(stored, "tile", key, NOW)!.src).toBe(`/api/products/${PRODUCT}/image`);
    expect(productPicture({ ...withCopies, imageMediumPathname: null }, "detail", key, NOW)).toMatchObject({ src: `/api/products/${PRODUCT}/image`, srcSet: null });
    // No signing key set: still the old address, never a broken link.
    expect(productPicture(withCopies, "tile", null, NOW)!.src).toBe(`/api/products/${PRODUCT}/image`);
  });

  it("never uses the supplier's address: nothing until a copy is stored, and nothing without a picture", () => {
    expect(productPicture({ ...stored, imageBlobPathname: null }, "tile", key, NOW)).toBeNull();
    expect(productPicture({ ...stored, imageBlobPathname: null }, "detail", key, NOW)).toBeNull();
    expect(productPicture({ id: PRODUCT, imageUrl: null, imageBlobPathname: null }, "tile", key, NOW)).toBeNull();
  });

  it("does the same for gallery pictures", () => {
    const image = { id: "33333333-3333-4333-8333-333333333333" };
    expect(galleryPicture(PRODUCT, image, "tile", key, NOW).src).toBe(`/api/products/${PRODUCT}/gallery/${image.id}`);
    expect(galleryPicture(PRODUCT, { ...image, thumbPathname: variantPathname(STUDIO, KEY32, "thumb"), width: 1600, height: 1600 }, "tile", key, NOW)).toMatchObject({ width: 800, height: 800 });
  });
});

describe("the backfill stage", () => {
  const text = (q: Parameters<PgDialect["sqlToQuery"]>[0]) => new PgDialect().sqlToQuery(q).sql;

  it("runs after pictures are copied, and does not count as still being prepared", () => {
    // Main pictures, then gallery pictures, then the small copies any of them still lack.
    expect(INGEST_STAGES.indexOf("gallery")).toBe(INGEST_STAGES.indexOf("pictures") + 1);
    expect(INGEST_STAGES.indexOf("variants")).toBe(INGEST_STAGES.indexOf("gallery") + 1);
    expect(SHOWN_STAGES).not.toContain("variants");
    expect(SHOWN_STAGES).not.toContain("gallery");
  });

  it("finds stored pictures and gallery pictures without copies, waiting a week after a failure", () => {
    const sql = text(missingOutputWhere(STUDIO, { studio: true }, ["variants"]));
    expect(sql).toContain('"products"."image_blob_pathname" is not null and "products"."image_thumb_pathname" is null');
    expect(sql).toContain(`"products"."image_variants_checked_at" < now() - interval '7 days'`);
    expect(sql).toContain('exists (select 1 from "product_images"');
    expect(sql).toContain(`"product_images"."variants_checked_at" < now() - interval '7 days'`);
  });
});

describe("the picture route", () => {
  beforeEach(() => {
    blobGet.mockReset();
    process.env.PICTURE_LINK_SECRET = "route secret";
  });
  const call = async (url: string, headers: Record<string, string> = {}) => {
    const { GET } = await import("@/app/api/pictures/[studioId]/[name]/route");
    const [, , , studioId, name] = new URL(url, "https://app.test").pathname.split("/");
    return GET(new Request(new URL(url, "https://app.test"), { headers }), { params: Promise.resolve({ studioId, name }) });
  };

  it("streams a copy for a valid link, cacheable until the link expires", async () => {
    blobGet.mockResolvedValue({ statusCode: 200, stream: new Response("webp bytes").body });
    const link = pictureLink(variantPathname(STUDIO, KEY32, "thumb"), pictureLinkKey())!;
    const response = await call(link);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("webp bytes");
    expect(response.headers.get("content-type")).toBe("image/webp");
    expect(response.headers.get("cache-control")).toMatch(/^public, max-age=\d+, immutable$/);
    expect(blobGet).toHaveBeenCalledWith(variantPathname(STUDIO, KEY32, "thumb"), { access: "private" });
    const again = await call(link, { "if-none-match": `"${KEY32}-thumb-v2.webp"` });
    expect(again.status).toBe(304);
  });

  it("answers a bad, changed or expired link with a 404 that is never cached, without touching storage", async () => {
    const link = pictureLink(variantPathname(STUDIO, KEY32, "thumb"), pictureLinkKey())!;
    for (const bad of [link.replace("thumb", "medium"), link.replace(/s=[^&]+/, "s=abc"), link.replace(/e=\d+/, "e=1"), `/api/pictures/${STUDIO}/..%2Fsecret.webp?e=1&s=x`]) {
      const response = await call(bad);
      expect(response.status, bad).toBe(404);
      expect(response.headers.get("cache-control")).toBe("no-store");
    }
    expect(blobGet).not.toHaveBeenCalled();
  });
});

describe("grouping a backfill batch", () => {
  it("reads each stored picture once, with the ids of every product holding it, and skips recent tries", async () => {
    const { groupMainPictures } = await import("@/lib/catalogue/picture-store");
    const now = Date.UTC(2026, 11, 21);
    const groups = groupMainPictures(
      [
        { id: "a", pathname: "p1", thumb: null, checked: null },
        { id: "b", pathname: "p1", thumb: null, checked: null },
        { id: "c", pathname: "p2", thumb: "done", checked: null },
        { id: "d", pathname: "p3", thumb: null, checked: new Date(now - 60_000) },
        { id: "e", pathname: "p4", thumb: null, checked: new Date(now - 8 * 24 * 60 * 60 * 1000) },
        { id: "f", pathname: null, thumb: null, checked: null },
      ],
      now,
    );
    expect(groups).toEqual([
      { pathname: "p1", ids: ["a", "b"] },
      { pathname: "p4", ids: ["e"] },
    ]);
  });
});

describe("telling a busy file store from a bad picture", () => {
  it("retries rate limits and outages on the next run, but stamps unreadable pictures for a week", async () => {
    const { isBusyError } = await import("@/lib/catalogue/picture-store");
    expect(isBusyError(new Error("Vercel Blob: Failed to fetch blob: 429 Too Many Requests"))).toBe(true);
    expect(isBusyError(new Error("Vercel Blob: Failed to fetch blob: 503 Service Unavailable"))).toBe(true);
    expect(isBusyError(new Error("fetch failed: ECONNRESET"))).toBe(true);
    expect(isBusyError(new Error("Input buffer contains unsupported image format"))).toBe(false);
    expect(isBusyError(new Error("Vercel Blob: Failed to fetch blob: 404 Not Found"))).toBe(false);
  });
});
