// Runs inside the page the designer has open, when they click the Web Clipper. It only reads: the page's
// product data, preview tags, large pictures, links to PDF files and any highlighted text. It changes
// nothing on the page and sends nothing anywhere. It must stand alone, because the browser copies this one
// function into the page.
export function collectPage() {
  const all = (selector) => Array.from(document.querySelectorAll(selector));
  const prop = (name) => all(`[itemprop="${name}"]`).map((el) => el.getAttribute("content") || el.getAttribute("src") || el.getAttribute("href") || el.textContent || "").map((v) => v.trim()).filter(Boolean).slice(0, 8);
  const scope = document.querySelector('[itemtype*="schema.org/Product"]');
  return {
    url: location.href,
    title: document.title,
    h1: (document.querySelector("h1")?.textContent ?? "").trim().slice(0, 300),
    jsonLd: all('script[type="application/ld+json"]').map((el) => el.textContent ?? "").filter((t) => t.length < 400000).slice(0, 30),
    meta: all("meta[property], meta[name]").map((el) => [el.getAttribute("property") || el.getAttribute("name") || "", el.getAttribute("content") || ""]).filter(([k, v]) => k && v).slice(0, 400),
    microdata: scope ? { name: prop("name").slice(0, 1), price: prop("price"), priceCurrency: prop("priceCurrency"), sku: prop("sku"), brand: prop("brand"), description: prop("description").slice(0, 1), image: prop("image"), availability: prop("availability") } : {},
    images: all("img")
      .filter((img) => img.naturalWidth >= 300 && img.naturalHeight >= 300 && img.getBoundingClientRect().width >= 120)
      .map((img) => ({ src: img.currentSrc || img.src, alt: img.alt || "", width: img.naturalWidth, height: img.naturalHeight }))
      .filter((img) => /^https?:/.test(img.src))
      .slice(0, 60),
    links: all('a[href$=".pdf"], a[href*=".pdf?"]').map((a) => ({ href: a.href, text: (a.textContent ?? "").trim().slice(0, 200) })).slice(0, 40),
    text: (document.body?.innerText ?? "").slice(0, 30000),
    selection: String(window.getSelection?.() ?? "").trim().slice(0, 600),
  };
}

// Runs inside a realestate.com.au or domain.com.au listing the designer has open, when they click the Web Clipper.
// It only reads what the browser already loaded: the listing's structured data, preview tags, the page scripts
// that hold the photo gallery, the pictures and their descriptions, icon labels such as "4 bedrooms", and the
// page's text. It fetches nothing and changes nothing. It must stand alone, because the browser copies this one
// function into the page.
export function collectListing() {
  const all = (selector) => Array.from(document.querySelectorAll(selector));
  const hosts = /reastatic\.net|domainstatic\.com\.au|domain\.com\.au\/|__NEXT_DATA__|floorplan|floor_plan|floorPlan/i;
  let budget = 4000000;
  const scripts = [];
  for (const el of all("script:not([src])")) {
    const text = el.textContent ?? "";
    if (el.type === "application/ld+json" || !hosts.test(text) || text.length > budget) continue;
    budget -= text.length;
    scripts.push(text);
    if (scripts.length >= 20) break;
  }
  const best = (img) => {
    const set = (img.getAttribute("srcset") || img.getAttribute("data-srcset") || "").split(",").map((s) => s.trim().split(/\s+/)[0]).filter(Boolean);
    return set[set.length - 1] || img.currentSrc || img.src || img.getAttribute("data-src") || "";
  };
  return {
    url: location.href,
    title: document.title,
    h1: (document.querySelector("h1")?.textContent ?? "").trim().slice(0, 300),
    jsonLd: all('script[type="application/ld+json"]').map((el) => el.textContent ?? "").filter((t) => t.length < 400000).slice(0, 30),
    meta: all("meta[property], meta[name]").map((el) => [el.getAttribute("property") || el.getAttribute("name") || "", el.getAttribute("content") || ""]).filter(([k, v]) => k && v).slice(0, 400),
    scripts,
    images: all("img")
      .map((img) => ({ src: new URL(best(img), location.href).href, alt: img.alt || img.getAttribute("aria-label") || "" }))
      .filter((img) => /^https:/.test(img.src))
      .slice(0, 300),
    labels: all("[aria-label]")
      .map((el) => el.getAttribute("aria-label") || "")
      .filter((t) => /\b(bed|bath|car|parking|garage|land)/i.test(t))
      .slice(0, 40),
    text: (document.body?.innerText ?? "").slice(0, 30000),
  };
}
