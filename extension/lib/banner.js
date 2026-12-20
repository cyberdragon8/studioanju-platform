// A small banner on the listing page while the one click import runs, such as "Sent to Studio Anju". It sits in its
// own shadow root at the bottom right, so the page's styles cannot change it and it changes nothing on the page. It
// must stand alone, because the browser copies this one function into the page.
export function showBanner(kind, text) {
  const id = "studio-anju-import-banner";
  let host = document.getElementById(id);
  if (!host) {
    host = document.createElement("div");
    host.id = id;
    host.attachShadow({ mode: "open" });
    document.documentElement.append(host);
  }
  const style = document.createElement("style");
  style.textContent = `
    .box { position: fixed; right: 20px; bottom: 20px; z-index: 2147483647; max-width: 340px; padding: 14px 16px; border-radius: 14px;
      background: #ffffff; color: #141311; box-shadow: 0 1px 2px rgb(20 19 17 / 0.06), 0 16px 40px -16px rgb(20 19 17 / 0.35);
      border: 1px solid #e2ded6; font: 14px/1.45 "Instrument Sans", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
    .box strong { display: block; font-family: "Instrument Serif", "Iowan Old Style", Georgia, serif; font-size: 18px; font-weight: 400; margin-bottom: 2px; }
    .box p { margin: 0; color: #615c54; }
    .box.done strong { color: #141311; }
    .box.error p { color: #a3261c; }
    @media (prefers-color-scheme: dark) { .box { background: #1c1a18; color: #efebe4; border-color: #2e2b28; } .box p { color: #aaa398; } .box.error p { color: #f0a59b; } }
  `;
  const box = document.createElement("div");
  box.className = `box ${kind}`;
  box.setAttribute("role", kind === "error" ? "alert" : "status");
  const title = document.createElement("strong");
  title.textContent = kind === "done" ? "Sent to Studio Anju" : kind === "error" ? "Not Sent to Studio Anju" : "Studio Anju";
  const line = document.createElement("p");
  line.textContent = text;
  box.append(title, line);
  host.shadowRoot.replaceChildren(style, box);
}
