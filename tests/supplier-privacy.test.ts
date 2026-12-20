import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Thumb } from "@/components/selection/bits";
import { isOwnImageSrc, presentationProductImageSrc, previewImageSrc, productImageSrc } from "@/lib/catalogue/picture-address";
import { securityHeaders } from "@/lib/net/security-headers";
import { BOT_NAME, BOT_USER_AGENT } from "@/lib/net/user-agent";
import { AGENT, robotsAllows } from "@/lib/scraping/site";

// Supplier websites must not be able to see that traffic comes from the platform, while the platform stays honest
// about what it is when it reads their sites.

const supplierPicture = "https://cdn.supplier.example/products/oak-table.jpg";
const id = "0b6f5f3e-9c1f-4f7a-9d55-2f4a9e0c1a11";

describe("referrer policy", () => {
  it("sends no referrer with any response", () => {
    expect(securityHeaders.find((h) => h.key === "Referrer-Policy")?.value).toBe("no-referrer");
  });
});

describe("product pictures", () => {
  it("shows only our stored copy, never the supplier's address", () => {
    expect(productImageSrc({ id, imageBlobPathname: "studios/s/products/p.jpg" })).toBe(`/api/products/${id}/image`);
    // A supplier address passed along with the row is ignored.
    expect(productImageSrc({ id, imageBlobPathname: null, imageUrl: supplierPicture } as { id: string; imageBlobPathname: string | null })).toBeNull();
    expect(presentationProductImageSrc("pres", { id, imageBlobPathname: null })).toBeNull();
    expect(presentationProductImageSrc("pres", { id, imageBlobPathname: "x.jpg" })).toBe(`/api/present/pres/image?product=${id}`);
  });

  it("fetches pictures for review through the platform", () => {
    expect(previewImageSrc(supplierPicture)).toBe(`/api/image-preview?url=${encodeURIComponent(supplierPicture)}`);
    expect(previewImageSrc("/api/products/x/image")).toBe("/api/products/x/image");
    expect(previewImageSrc("javascript:alert(1)")).toBeNull();
    expect(previewImageSrc(null)).toBeNull();
    expect(isOwnImageSrc("//cdn.supplier.example/a.jpg")).toBe(false);
  });

  it("renders a product thumbnail with no outside picture address", () => {
    const withCopy = renderToStaticMarkup(createElement(Thumb, { src: productImageSrc({ id, imageBlobPathname: "a.jpg" }) }));
    expect(withCopy).toContain(`src="/api/products/${id}/image"`);
    const notCopied = renderToStaticMarkup(createElement(Thumb, { src: productImageSrc({ id, imageBlobPathname: null }) }));
    expect(notCopied).not.toContain("<img");
    for (const html of [withCopy, notCopied]) expect(html).not.toMatch(/src="(https?:)?\/\//);
  });

  it("is never worked out from the supplier's address anywhere in the app", () => {
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (/\.(ts|tsx)$/.test(name)) files.push(path);
      }
    };
    for (const dir of ["app", "components", "lib"]) walk(dir);
    // A stored copy with the supplier's address as the fallback, such as `p.imageBlobPathname ? ... : p.imageUrl`.
    const fallback = /imageBlobPathname\s*\?[^;]*?:\s*[\w.?]*imageUrl\b/;
    const offenders = files.filter((f) => !f.startsWith(join("lib", "db")) && fallback.test(readFileSync(f, "utf8")));
    expect(offenders).toEqual([]);
  });
});

describe("the reader's name", () => {
  it("is a plain bot name that does not name the studio", () => {
    expect(BOT_USER_AGENT).toBe("Mozilla/5.0 (compatible; CatalogueReader/1.0)");
    expect(AGENT).toBe(BOT_NAME);
    expect(BOT_USER_AGENT).not.toMatch(/anju|studio|https?:/i);
  });

  it("follows robots rules written for its name, its earlier name, or every crawler", () => {
    expect(robotsAllows("User-agent: CatalogueReader\nDisallow: /\n\nUser-agent: *\nAllow: /", "/products/a")).toBe(false);
    expect(robotsAllows("User-agent: StudioAnjuBot\nDisallow: /\n\nUser-agent: *\nAllow: /", "/products/a")).toBe(false);
    expect(robotsAllows("User-agent: *\nDisallow: /trade/", "/trade/prices")).toBe(false);
    expect(robotsAllows("User-agent: *\nDisallow: /trade/", "/products/a")).toBe(true);
    expect(robotsAllows("User-agent: SomeOtherBot\nDisallow: /", "/products/a")).toBe(true);
  });
});
