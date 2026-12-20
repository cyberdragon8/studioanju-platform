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
    expect(variantName(KEY32, "thumb")).toBe(`${KEY32}-thumb-v1.webp`);
    expect(variantPathname(STUDIO, KEY32, "medium")).toBe(`studios/${STUDIO}/pictures/${KEY32}-medium-v1.webp`);
    expect(contentKey(Buffer.from("same bytes"))).toBe(contentKey(Buffer.from("same bytes")));
    expect(contentKey(Buffer.from("same bytes"))).not.toBe(contentKey(Buffer.from("other bytes")));
    expect(contentKey(Buffer.from("x"))).toMatch(/^[0-9a-f]{32}$/);
    expect(() => variantName("../../etc", "thumb")).toThrow();
  });

  it("reads a copy's path back, and nothing else", () => {
    expect(parseVariantPathname(variantPathname(STUDIO, KEY32, "thumb"))).toEqual({ studioId: STUDIO, name: `${KEY32}-thumb-v1.webp` });
    for (const path of [`studios/${STUDIO}/products/src-${KEY32}.jpg`, `studios/${STUDIO}/pictures/../projects/x.webp`, `studios/${STUDIO}/pictures/${KEY32}-large-v1.webp`, `studios/${STUDIO}/pictures/sub/${KEY32}-thumb-v1.webp`])
      expect(parseVariantPathname(path), path).toBeNull();
    expect(isVariantName(`${KEY32}-thumb-v1.webp`)).toBe(true);
    expect(isVariantName(`${KEY32}-thumb-v1.webp/../x`)).toBe(false);
  });

  it("keeps the shape and never enlarges", () => {
    expect(fittedSize(2000, 1500, 400)).toEqual({ width: 400, height: 300 });
    expect(fittedSize(300, 900, 400)).toEqual({ width: 300, height: 900 });
  });
});

describe("making the copies", () => {
  it("makes a 400 and a 1200 pixel WebP, a tiny preview and the main colour", async () => {
    const photo = await sharp({ create: { width: 2400, height: 1800, channels: 3, background: { r: 180, g: 120, b: 60 } } }).jpeg({ quality: 95 }).toBuffer();
    const made = await makeVariants(photo);
    expect(made.key).toBe(contentKey(photo));
    expect([made.width, made.height]).toEqual([2400, 1800]);
    const thumb = await sharp(made.thumb).metadata();
    const medium = await sharp(made.medium).metadata();
    expect([thumb.format, thumb.width, thumb.height]).toEqual(["webp", PICTURE_SIZES.thumb.width, 300]);
    expect([medium.format, medium.width, medium.height]).toEqual(["webp", PICTURE_SIZES.medium.width, 900]);
    expect(made.thumb.length).toBeLessThan(made.medium.length);
    expect(made.blur).toMatch(/^data:image\/webp;base64,/);
    expect(made.blur.length).toBeLessThan(400);
    expect(made.colour).toMatch(/^#[0-9a-f]{6}$/);
  });

  it("turns a sideways photo upright and leaves a small picture at its own size", async () => {
    const sideways = await sharp({ create: { width: 300, height: 200, channels: 3, background: "#ffffff" } }).withMetadata({ orientation: 6 }).jpeg().toBuffer();
    const made = await makeVariants(sideways);
    expect([made.width, made.height]).toEqual([200, 300]);
    expect((await sharp(made.thumb).metadata()).width).toBe(200);
  });

  it("refuses something that is not a picture", async () => {
    await expect(makeVariants(Buffer.from("not a picture at all"))).rejects.toThrow();
  });
});

describe("signed links", () => {
  const path = variantPathname(STUDIO, KEY32, "thumb");

  it("signs the path and an expiry rounded to whole weeks, good for one to two weeks", () => {
    const link = pictureLink(path, key, NOW)!;
    expect(link).toMatch(new RegExp(`^/api/pictures/${STUDIO}/${KEY32}-thumb-v1\\.webp\\?e=\\d+&s=[A-Za-z0-9_-]{32}$`));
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
  const withCopies = { ...stored, imageThumbPathname: variantPathname(STUDIO, KEY32, "thumb"), imageMediumPathname: variantPathname(STUDIO, KEY32, "medium"), imageWidth: 2400, imageHeight: 1800, imageBlur: "data:image/webp;base64,AAAA", imageColour: "#b47a3c" };

  it("shows the signed small copy at the right size, with its preview", () => {
    const thumb = productPicture(withCopies, "thumb", key, NOW)!;
    expect(thumb.src).toMatch(/^\/api\/pictures\/.+-thumb-v1\.webp\?/);
    expect([thumb.width, thumb.height]).toEqual([400, 300]);
    expect(thumb.blur).toBe(withCopies.imageBlur);
    expect(thumb.colour).toBe("#b47a3c");
    const medium = productPicture(withCopies, "medium", key, NOW)!;
    expect(medium.src).toMatch(/-medium-v1\.webp\?/);
    expect([medium.width, medium.height]).toEqual([1200, 900]);
  });

  it("falls back to the original through the old address while the copies are missing", () => {
    expect(productPicture(stored, "thumb", key, NOW)!.src).toBe(`/api/products/${PRODUCT}/image`);
    expect(productPicture({ ...withCopies, imageMediumPathname: null }, "medium", key, NOW)!.src).toBe(`/api/products/${PRODUCT}/image`);
    // No signing key set: still the old address, never a broken link.
    expect(productPicture(withCopies, "thumb", null, NOW)!.src).toBe(`/api/products/${PRODUCT}/image`);
  });

  it("uses the supplier's address before a copy is stored, and nothing without a picture", () => {
    expect(productPicture({ ...stored, imageBlobPathname: null }, "thumb", key, NOW)!.src).toBe(stored.imageUrl);
    expect(productPicture({ id: PRODUCT, imageUrl: null, imageBlobPathname: null }, "thumb", key, NOW)).toBeNull();
  });

  it("does the same for gallery pictures", () => {
    const image = { id: "33333333-3333-4333-8333-333333333333" };
    expect(galleryPicture(PRODUCT, image, "thumb", key, NOW).src).toBe(`/api/products/${PRODUCT}/gallery/${image.id}`);
    expect(galleryPicture(PRODUCT, { ...image, thumbPathname: variantPathname(STUDIO, KEY32, "thumb"), width: 800, height: 800 }, "thumb", key, NOW)).toMatchObject({ width: 400, height: 400 });
  });
});

describe("the backfill stage", () => {
  const text = (q: Parameters<PgDialect["sqlToQuery"]>[0]) => new PgDialect().sqlToQuery(q).sql;

  it("runs after pictures are copied, and does not count as still being prepared", () => {
    expect(INGEST_STAGES.indexOf("variants")).toBe(INGEST_STAGES.indexOf("pictures") + 1);
    expect(SHOWN_STAGES).not.toContain("variants");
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
    const again = await call(link, { "if-none-match": `"${KEY32}-thumb-v1.webp"` });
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
