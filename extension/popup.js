import { api, ApiError, clearSettings, loadSettings, saveSettings, sendFile } from "./lib/api.js";
import { collectListing, collectPage } from "./lib/collect.js";
import { applyNote, buildClipRequest, extractProduct, MAX_IMAGES, normaliseBaseUrl, NOTE_FIELDS, pageKey } from "./lib/extract.js";
import { buildListingRequest, extractListing, isListingPage, LISTING_SITES, listingFactsLine, MAX_LISTING_FILES } from "./lib/listing.js";

// The Web Clipper's panel. It opens when the designer clicks the toolbar button on a product page, shows
// what it found on that page, and sends what the designer approves to Studio Anju. Nothing is read from a
// page, and nothing is sent, until the designer asks.

const DEFAULT_ADDRESS = "https://app.studioanju.com.au";
const app = document.getElementById("app");

// Builds an element. Text always goes in as text, never as markup, because it comes from other websites.
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value == null || value === false) continue;
    if (key === "class") node.className = value;
    else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else if (key in node && key !== "list" && key !== "form") node[key] = value;
    else node.setAttribute(key, value === true ? "" : value);
  }
  for (const child of children.flat()) if (child != null && child !== false) node.append(child);
  return node;
}

const show = (...nodes) => app.replaceChildren(...nodes.flat().filter(Boolean));
let nextId = 0;

function field(label, control, { hint, name } = {}) {
  const id = `f${nextId++}`;
  control.id = id;
  return el("div", { class: "field" }, el("label", { htmlFor: id }, label), control, hint ? el("p", { class: "hint" }, hint) : null, name ? el("p", { class: "error", hidden: true, "data-error": name, role: "alert" }) : null);
}

// ----- Connect -----

// Connect opens Studio Anju's Connect page in a new tab. That page makes a connection for this browser and
// hands it straight back to the extension (background.js), so nothing is copied. Pasting a key by hand stays
// as a fallback, for a copy of the extension the page cannot reach.
function connectView(message, previous = {}) {
  const address = el("input", { type: "url", value: previous.baseUrl ?? DEFAULT_ADDRESS, autocomplete: "off", spellcheck: false });
  const key = el("input", { type: "password", value: "", autocomplete: "off", spellcheck: false, placeholder: "sac_" });
  const error = el("p", { class: "alert", hidden: !message, role: "alert" }, message ?? "");
  const fail = (text) => {
    error.textContent = text;
    error.hidden = false;
  };

  const connect = el(
    "button",
    {
      class: "button wide",
      type: "button",
      onclick: async () => {
        const baseUrl = normaliseBaseUrl(address.value);
        if (!baseUrl) return fail("Enter your Studio Anju address, starting with https://");
        await chrome.tabs.create({ url: `${baseUrl}/catalogue/clipper/connect?extension=${chrome.runtime.id}` });
        window.close();
      },
    },
    "Connect",
  );

  const pasteButton = el("button", { class: "button outline", type: "submit" }, "Connect");
  const form = el(
    "form",
    {
      class: "card",
      "aria-label": "Connect by pasting a key",
      onsubmit: async (event) => {
        event.preventDefault();
        const baseUrl = normaliseBaseUrl(address.value);
        if (!baseUrl) return fail("Enter your Studio Anju address, starting with https://");
        if (!/^sac_[A-Za-z0-9_-]{43}$/.test(key.value.trim())) return fail("That does not look like a connection key. Copy it again from Catalogue, Web Clipper.");
        pasteButton.disabled = true;
        pasteButton.textContent = "Connecting";
        try {
          const settings = { baseUrl, token: key.value.trim() };
          await api(settings, "/api/clipper/session");
          await saveSettings(settings);
          start();
        } catch (problem) {
          pasteButton.disabled = false;
          pasteButton.textContent = "Connect";
          fail(problem instanceof ApiError ? problem.message : "That did not work. Try again.");
        }
      },
    },
    field("Connection Key", key, { hint: "Make one in Studio Anju under Catalogue, Web Clipper, Connect by Pasting a Key." }),
    el("div", { class: "actions" }, pasteButton),
  );

  show(
    el("h1", {}, "Connect to Studio Anju"),
    el("p", { class: "quiet" }, "Connect once and the Web Clipper saves to your account. It never sees your password."),
    error,
    el("div", { class: "actions" }, connect),
    el("details", { class: "more" }, el("summary", {}, "Connect by Pasting a Key"), el("div", { class: "more-body" }, field("Studio Anju Address", address), form)),
  );
}

// ----- Reading the page -----

async function readPage(func = collectPage) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return null;
  try {
    const [result] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func });
    return result?.result ? { tabId: tab.id, raw: result.result } : null;
  } catch {
    // Browser pages, the extension store and PDF viewers cannot be read.
    return null;
  }
}

function messageView(title, text, ...actions) {
  show(el("h1", {}, title), el("p", { class: "quiet" }, text), actions.length ? el("div", { class: "actions" }, actions) : null);
}

// "Connected as Mark", with the studio's name on hover.
const connectedAs = (session) => el("p", { class: "quiet", title: `${session.user.name}, ${session.studio.name}` }, `Connected as ${session.user.name.split(/\s+/)[0]}`);

const disconnectLink = () =>
  el(
    "button",
    {
      class: "link",
      type: "button",
      onclick: async () => {
        await clearSettings();
        connectView();
      },
    },
    "Disconnect",
  );

async function start() {
  const settings = await loadSettings();
  if (!settings) return connectView();
  // A realestate.com.au or domain.com.au listing is clipped as a listing, into a project's Site Photos.
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.url && isListingPage(tab.url)) return startListing(settings);
  messageView("Reading This Page", "Looking for the product on the page you have open.");

  const page = await readPage();
  if (!page || !/^https?:/.test(page.raw.url)) return messageView("This Page Cannot Be Clipped", "Open a product's page on a supplier's website, then click the Web Clipper again.", disconnectLink());

  const key = pageKey(page.raw.url);
  let session;
  try {
    session = await api(settings, `/api/clipper/session?url=${encodeURIComponent(key)}`);
  } catch (problem) {
    if (problem instanceof ApiError && (problem.status === 401 || problem.status === 403)) {
      await clearSettings();
      return connectView(problem.message, settings);
    }
    return messageView("Studio Anju Could Not Be Reached", problem instanceof ApiError ? problem.message : "Try again shortly.", el("button", { class: "button outline", type: "button", onclick: start }, "Try Again"), disconnectLink());
  }

  // A draft is kept for the page while the browser is open, so closing the panel loses nothing.
  const stores = await chrome.storage.session.get([`draft:${key}`, `notes:${key}`]);
  const found = extractProduct(page.raw);
  const saved = stores[`draft:${key}`];
  let draft = { trade: "", ...(saved?.draft ?? found), url: key };
  const notes = stores[`notes:${key}`] ?? {};
  for (const [id, value] of Object.entries(notes)) draft = applyNote(draft, id, value);
  if (Object.keys(notes).length) {
    await chrome.storage.session.remove(`notes:${key}`);
    await chrome.action.setBadgeText({ tabId: page.tabId, text: "" });
  }

  const choice = saved?.choice ?? {
    images: found.images.slice(0, Math.min(MAX_IMAGES, found.namedImages || Math.min(found.images.length, 1))),
    documents: found.documents.map((d) => d.url),
    supplierId: session.matchedSupplierId ?? "",
    newSupplierName: session.matchedSupplierId ? "" : session.suggestedSupplierName,
    destination: "catalogue",
    projectId: "",
    roomId: "",
    slotId: "",
  };
  formView({ settings, session, found, draft, choice, key, selection: page.raw.selection, restored: Boolean(saved) });
}

// ----- The form -----

function formView(state) {
  const { settings, session, found, key } = state;
  let { draft, choice } = state;
  const inputs = {};
  const persist = () => chrome.storage.session.set({ [`draft:${key}`]: { draft, choice } });

  const input = (name, props = {}) => {
    const control = el("input", { type: "text", value: draft[name] ?? "", autocomplete: "off", ...props });
    control.addEventListener("input", () => {
      draft = { ...draft, [name]: control.value };
      persist();
    });
    inputs[name] = control;
    return control;
  };
  const refill = () => {
    for (const [name, control] of Object.entries(inputs)) if (control.value !== (draft[name] ?? "")) control.value = draft[name] ?? "";
  };

  // Pictures. The first one ticked is the main picture.
  const pictureList = el("ul", { class: "pictures", "aria-label": "Pictures found on the page" });
  const pictureNote = el("p", { class: "hint" });
  const drawPictures = () => {
    pictureNote.textContent = choice.images.length ? `${choice.images.length} of up to ${MAX_IMAGES} ticked. The first one ticked is the main picture.` : "No pictures ticked. The product will be saved without one.";
    pictureList.replaceChildren(
      ...found.images.map((url, i) => {
        const on = choice.images.includes(url);
        const box = el("input", {
          type: "checkbox",
          checked: on,
          onchange: () => {
            if (box.checked && choice.images.length >= MAX_IMAGES) {
              box.checked = false;
              pictureNote.textContent = `Up to ${MAX_IMAGES} pictures can be kept. Untick one first.`;
              return;
            }
            choice = { ...choice, images: box.checked ? [...choice.images, url] : choice.images.filter((u) => u !== url) };
            persist();
            drawPictures();
          },
        });
        return el("li", {}, el("label", { class: `picture${on ? " on" : ""}` }, el("img", { src: url, alt: `Picture ${i + 1} from the page`, referrerPolicy: "no-referrer", loading: "lazy" }), el("span", { class: "check" }, box, choice.images[0] === url ? "Main Picture" : on ? "Keep" : "Leave Out")));
      }),
    );
  };
  drawPictures();

  // Highlighted text can be dropped into a field with one click.
  const selectionCard = state.selection
    ? el(
        "section",
        { class: "card", "aria-label": "Highlighted text" },
        el("h2", {}, "Highlighted on the Page"),
        el("p", { class: "quote" }, state.selection),
        el("p", { class: "quiet" }, "Use it as:"),
        el(
          "div",
          { class: "pills" },
          NOTE_FIELDS.map((f) =>
            el(
              "button",
              {
                class: "pill",
                type: "button",
                onclick: () => {
                  draft = applyNote(draft, f.id, state.selection);
                  refill();
                  description.value = draft.description;
                  persist();
                },
              },
              f.label,
            ),
          ),
        ),
      )
    : null;

  const description = el("textarea", { value: draft.description ?? "", rows: 4 });
  description.addEventListener("input", () => {
    draft = { ...draft, description: description.value };
    persist();
  });

  // Supplier: one from the studio's list, or a new one by name.
  const supplier = el("select", {}, el("option", { value: "" }, "Add a New Supplier"), session.suppliers.map((s) => el("option", { value: s.id }, s.name)));
  supplier.value = choice.supplierId;
  const newSupplier = el("input", { type: "text", value: choice.newSupplierName ?? "", autocomplete: "off", maxLength: 120 });
  const newSupplierField = field("New Supplier Name", newSupplier, { hint: "Saved with this website's address", name: "newSupplierName" });
  newSupplierField.hidden = Boolean(choice.supplierId);
  supplier.addEventListener("change", () => {
    choice = { ...choice, supplierId: supplier.value };
    newSupplierField.hidden = Boolean(supplier.value);
    persist();
  });
  newSupplier.addEventListener("input", () => {
    choice = { ...choice, newSupplierName: newSupplier.value };
    persist();
  });

  // Where to send it. A product always goes into the catalogue. It can go onto a project item as well.
  const toItem = el("input", { type: "checkbox", checked: choice.destination === "item" });
  const project = el("select", {}, el("option", { value: "" }, "Choose a Project"), session.projects.map((p) => el("option", { value: p.id }, p.name)));
  const room = el("select", {}, el("option", { value: "" }, "Choose a Room"));
  const item = el("select", {}, el("option", { value: "" }, "Choose an Item"));
  const itemNote = el("p", { class: "hint" });
  const itemFields = el("div", { class: "row", hidden: choice.destination !== "item" }, field("Project", project), field("Room", room), field("Item", item, { name: "slotId" }), itemNote);
  let rooms = [];

  const drawItems = () => {
    const current = rooms.find((r) => r.id === choice.roomId);
    item.replaceChildren(el("option", { value: "" }, "Choose an Item"), ...(current?.items ?? []).map((i) => el("option", { value: i.id }, i.name)));
    item.value = current?.items.some((i) => i.id === choice.slotId) ? choice.slotId : "";
    itemNote.textContent = current && !current.items.length ? "This room has no items yet. Add one on the project's schedule in Studio Anju first." : "";
  };
  const loadRooms = async () => {
    rooms = [];
    room.replaceChildren(el("option", { value: "" }, choice.projectId ? "Loading Rooms" : "Choose a Room"));
    drawItems();
    if (!choice.projectId) return;
    try {
      rooms = (await api(settings, `/api/clipper/projects/${choice.projectId}`)).rooms;
      room.replaceChildren(el("option", { value: "" }, rooms.length ? "Choose a Room" : "No Rooms Yet"), ...rooms.map((r) => el("option", { value: r.id }, r.name)));
      room.value = rooms.some((r) => r.id === choice.roomId) ? choice.roomId : "";
      drawItems();
    } catch (problem) {
      itemNote.textContent = problem instanceof ApiError ? problem.message : "The project's rooms could not be loaded.";
    }
  };
  project.value = session.projects.some((p) => p.id === choice.projectId) ? choice.projectId : "";
  toItem.addEventListener("change", () => {
    choice = { ...choice, destination: toItem.checked ? "item" : "catalogue" };
    itemFields.hidden = !toItem.checked;
    send.textContent = sendLabel();
    persist();
  });
  project.addEventListener("change", () => {
    choice = { ...choice, projectId: project.value, roomId: "", slotId: "" };
    persist();
    loadRooms();
  });
  room.addEventListener("change", () => {
    choice = { ...choice, roomId: room.value, slotId: "" };
    persist();
    drawItems();
  });
  item.addEventListener("change", () => {
    choice = { ...choice, slotId: item.value };
    persist();
  });
  if (choice.projectId) loadRooms();

  const files = found.documents.length
    ? el(
        "fieldset",
        {},
        el("legend", {}, "Specification Files to Attach"),
        el(
          "ul",
          { class: "files" },
          found.documents.map((d) => {
            const box = el("input", {
              type: "checkbox",
              checked: choice.documents.includes(d.url),
              onchange: () => {
                choice = { ...choice, documents: box.checked ? [...choice.documents, d.url] : choice.documents.filter((u) => u !== d.url) };
                persist();
              },
            });
            return el("li", {}, el("label", { class: "check" }, box, el("span", {}, d.name)));
          }),
        ),
      )
    : null;

  const sendLabel = () => (choice.destination === "item" ? "Send to the Catalogue and the Item" : "Send to the Catalogue");
  const send = el("button", { class: "button", type: "submit" }, sendLabel());
  const formError = el("p", { class: "alert", hidden: true, role: "alert" });

  const showErrors = (message, fieldErrors) => {
    formError.textContent = message;
    formError.hidden = false;
    for (const slot of form.querySelectorAll("[data-error]")) {
      const messages = fieldErrors?.[slot.dataset.error];
      slot.textContent = messages?.[0] ?? "";
      slot.hidden = !messages?.length;
    }
    const firstBad = [...form.querySelectorAll("[data-error]")].find((slot) => !slot.hidden);
    (firstBad ?? formError).scrollIntoView({ block: "center" });
  };

  const form = el(
    "form",
    {
      class: "row",
      noValidate: true,
      "aria-label": "Product to clip",
      onsubmit: async (event) => {
        event.preventDefault();
        formError.hidden = true;
        if (draft.name.trim().length < 2) return showErrors("Check the highlighted fields.", { name: ["Enter the product name"] });
        if (choice.destination === "item" && !choice.slotId) return showErrors("Check the highlighted fields.", { slotId: ["Choose the project, room and item to add it to"] });
        send.disabled = true;
        send.textContent = "Sending";
        try {
          const documents = found.documents.filter((d) => choice.documents.includes(d.url));
          const result = await api(settings, "/api/clipper/clip", { method: "POST", body: buildClipRequest(draft, { ...choice, documents }) });
          await chrome.storage.session.remove(`draft:${key}`);
          doneView(settings, result, draft.name);
        } catch (problem) {
          send.disabled = false;
          send.textContent = sendLabel();
          if (problem instanceof ApiError && problem.status === 401) {
            await clearSettings();
            return connectView(problem.message, settings);
          }
          showErrors(problem instanceof ApiError ? problem.message : "That did not send. Try again.", problem instanceof ApiError ? problem.fieldErrors : null);
        }
      },
    },
    el(
      "section",
      { class: "card" },
      el("fieldset", {}, el("legend", {}, "Pictures to Keep"), found.images.length ? [pictureList, pictureNote] : el("p", { class: "quiet" }, "No large pictures were found on this page.")),
      field("Product Name", input("name", { maxLength: 200 }), { name: "name" }),
      el("div", { class: "row two" }, field("Brand", input("brand", { maxLength: 120 }), { name: "brand" }), field("Product Code", input("sku", { maxLength: 80 }), { name: "sku" })),
      el(
        "div",
        { class: "row two" },
        field("Retail Price (AUD)", input("retail", { inputMode: "decimal" }), { name: "retail", hint: draft.foreignPrice ? `The page shows ${draft.foreignPrice}. Enter it in Australian dollars.` : null }),
        field("Trade Price (AUD)", input("trade", { inputMode: "decimal" }), { name: "trade", hint: "Leave empty to use the supplier's discount" }),
      ),
      el("div", { class: "row three" }, field("Width (mm)", input("widthMm", { inputMode: "numeric" }), { name: "widthMm" }), field("Depth (mm)", input("depthMm", { inputMode: "numeric" }), { name: "depthMm" }), field("Height (mm)", input("heightMm", { inputMode: "numeric" }), { name: "heightMm" })),
      el("div", { class: "row two" }, field("Materials", input("materials", { maxLength: 300 }), { name: "materials" }), field("Colour", input("colour", { maxLength: 120 }), { name: "colour" })),
      el("div", { class: "row two" }, field("Finish", input("finish", { maxLength: 200 }), { name: "finish" }), field("Lead Time", input("leadTime", { maxLength: 200 }), { name: "leadTime" })),
      field("Description", description, { name: "description" }),
      files,
    ),
    el("section", { class: "card" }, el("h2", {}, "Supplier"), field("Supplier", supplier, { hint: session.matchedSupplierId && choice.supplierId === session.matchedSupplierId ? "Matched from this website" : null, name: "supplierId" }), newSupplierField),
    el(
      "section",
      { class: "card" },
      el("h2", {}, "Send To"),
      el("label", { class: "check" }, el("input", { type: "checkbox", checked: true, disabled: true }), el("span", {}, "The Catalogue")),
      session.projects.length ? el("label", { class: "check" }, toItem, el("span", {}, "A Project Item, as an Option")) : el("p", { class: "quiet" }, "To send to a project item as well, add a project in Studio Anju first."),
      itemFields,
    ),
    formError,
    el("div", { class: "actions" }, send),
  );

  const reread = el(
    "button",
    {
      class: "link",
      type: "button",
      onclick: async () => {
        await chrome.storage.session.remove(`draft:${key}`);
        start();
      },
    },
    "Read the Page Again",
  );

  show(
    el("h1", {}, "Clip This Product"),
    el("p", { class: "quiet" }, state.restored ? "Your earlier changes for this page were kept." : `Found from: ${found.source.toLowerCase()}. Check each field before sending.`),
    session.existing ? el("p", { class: "notice" }, `This page is already in your catalogue as ${session.existing.name}. Sending will not change it, but it can still be added to a project item.`) : null,
    selectionCard,
    form,
    el("div", { class: "foot" }, connectedAs(session), el("div", { class: "actions" }, reread, disconnectLink())),
  );
}

// ----- A property listing -----

// Sending is capped below the platform's request size. Larger pictures are made smaller here first.
const MAX_SEND_BYTES = 3.5 * 1024 * 1024;

async function sessionOrConnect(settings, url) {
  try {
    return await api(settings, `/api/clipper/session?url=${encodeURIComponent(url)}`);
  } catch (problem) {
    if (problem instanceof ApiError && (problem.status === 401 || problem.status === 403)) {
      await clearSettings();
      connectView(problem.message, settings);
      return null;
    }
    messageView("Studio Anju Could Not Be Reached", problem instanceof ApiError ? problem.message : "Try again shortly.", el("button", { class: "button outline", type: "button", onclick: start }, "Try Again"), disconnectLink());
    return null;
  }
}

async function startListing(settings) {
  messageView("Reading This Listing", "Looking for the photos and floor plans on the listing you have open.");
  const page = await readPage(collectListing);
  if (!page) return messageView("This Listing Cannot Be Read", "Reload the listing, then click the Web Clipper again.", disconnectLink());
  const session = await sessionOrConnect(settings, pageKey(page.raw.url));
  if (!session) return;
  if (!session.listings) return messageView("Listings Are Not Switched On Yet", "Site Photos is not switched on for your studio yet, or your role cannot add photos to projects. Ask your studio admin.", disconnectLink());
  if (!session.projects.length) return messageView("Add a Project First", "A listing is clipped into a project. Add the client's project in Studio Anju, then click the Web Clipper again.", disconnectLink());
  const listing = extractListing(page.raw);
  if (!listing.photos.length && !listing.floorPlans.length) return messageView("No Photos Found", "Open the listing's photo gallery once so the photos load, then click the Web Clipper again. You can also upload the photos in Studio Anju.", disconnectLink());
  listingView(settings, session, listing);
}

// Fetches one picture in this browser, from the listing the designer is viewing, and makes it small enough to send.
async function fetchPicture(url) {
  const response = await fetch(url, { credentials: "omit", referrerPolicy: "no-referrer" });
  if (!response.ok) throw new Error(`Picture answered ${response.status}`);
  let blob = await response.blob();
  const type = (blob.type || "").split(";")[0];
  if (type === "application/pdf") return blob.size <= MAX_SEND_BYTES ? blob : null;
  if (!/^image\/(jpeg|png|webp)$/.test(type) || blob.size > MAX_SEND_BYTES) {
    // Saved again as a JPEG no more than 2,400 pixels on the long side. This also turns AVIF into JPEG.
    const bitmap = await createImageBitmap(blob);
    const scale = Math.min(1, 2400 / Math.max(bitmap.width, bitmap.height));
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(bitmap.width * scale)), Math.max(1, Math.round(bitmap.height * scale)));
    canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    blob = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.86 });
  }
  return blob.size <= MAX_SEND_BYTES ? blob : null;
}

function listingView(settings, session, listing) {
  const files = [...listing.photos.map((p) => ({ ...p, kind: "photo" })), ...listing.floorPlans.map((p) => ({ ...p, kind: "floor_plan" }))].slice(0, MAX_LISTING_FILES);
  const chosen = new Set(files.map((f) => f.url));
  const project = el("select", {}, el("option", { value: "" }, "Choose a Project"), session.projects.map((p) => el("option", { value: p.id }, p.name)));
  const projectError = el("p", { class: "error", hidden: true, role: "alert" });
  const count = el("p", { class: "hint" });
  const list = el("ul", { class: "pictures", "aria-label": "Photos and floor plans found on the listing" });
  const toggle = el("button", { class: "link", type: "button" });
  const formError = el("p", { class: "alert", hidden: true, role: "alert" });
  const send = el("button", { class: "button", type: "submit" });

  const draw = () => {
    count.textContent = `${chosen.size} of ${files.length} ticked`;
    toggle.textContent = chosen.size === files.length ? "Select None" : "Select All";
    send.textContent = chosen.size === 1 ? "Send 1 File to Studio Anju" : `Send ${chosen.size} Files to Studio Anju`;
    list.replaceChildren(
      ...files.map((f, i) => {
        const on = chosen.has(f.url);
        const box = el("input", {
          type: "checkbox",
          checked: on,
          onchange: () => {
            if (box.checked) chosen.add(f.url);
            else chosen.delete(f.url);
            draw();
          },
        });
        const label = f.kind === "floor_plan" ? "Floor Plan" : on ? "Keep" : "Leave Out";
        return el("li", {}, el("label", { class: `picture${on ? " on" : ""}` }, el("img", { src: f.url, alt: f.caption || `${f.kind === "floor_plan" ? "Floor plan" : "Photo"} ${i + 1} from the listing`, referrerPolicy: "no-referrer", loading: "lazy" }), el("span", { class: "check" }, box, label)));
      }),
    );
  };
  toggle.addEventListener("click", () => {
    if (chosen.size === files.length) chosen.clear();
    else for (const f of files) chosen.add(f.url);
    draw();
  });
  draw();

  const form = el(
    "form",
    {
      class: "row",
      noValidate: true,
      "aria-label": "Listing to clip",
      onsubmit: async (event) => {
        event.preventDefault();
        formError.hidden = true;
        projectError.hidden = true;
        if (!project.value) {
          projectError.textContent = "Choose the project this home belongs to";
          projectError.hidden = false;
          return;
        }
        if (!chosen.size) {
          formError.textContent = "Tick at least one photo or floor plan.";
          formError.hidden = false;
          return;
        }
        // Permission to download from the listing's picture server is asked for now, while the click counts.
        const granted = await chrome.permissions.request({ origins: LISTING_SITES[listing.site]?.hosts ?? [] }).catch(() => false);
        if (!granted) {
          formError.textContent = "The Web Clipper needs permission to download this listing's photos. Try again and choose Allow.";
          formError.hidden = false;
          return;
        }
        send.disabled = true;
        const picked = files.filter((f) => chosen.has(f.url));
        try {
          const started = await api(settings, "/api/clipper/listing", { method: "POST", body: buildListingRequest(listing, { projectId: project.value, files: picked.length }) });
          let sent = 0;
          let skipped = 0;
          for (const [i, f] of picked.entries()) {
            send.textContent = `Sending ${i + 1} of ${picked.length}`;
            try {
              const blob = await fetchPicture(f.url);
              if (!blob) {
                skipped++;
                continue;
              }
              await sendFile(settings, `/api/clipper/listing/${started.listingId}/file?kind=${f.kind}&caption=${encodeURIComponent((f.caption ?? "").slice(0, 200))}`, blob);
              sent++;
            } catch (problem) {
              if (problem instanceof ApiError && problem.status === 401) throw problem;
              skipped++;
            }
          }
          if (!sent) throw new ApiError(0, "None of the photos could be downloaded from the listing. Upload them in Studio Anju instead.");
          listingDoneView(settings, started.path, sent, skipped);
        } catch (problem) {
          send.disabled = false;
          draw();
          if (problem instanceof ApiError && problem.status === 401) {
            await clearSettings();
            return connectView(problem.message, settings);
          }
          formError.textContent = problem instanceof ApiError ? problem.message : "That did not send. Try again.";
          formError.hidden = false;
        }
      },
    },
    el("section", { class: "card" }, field("Project", project), projectError),
    el("section", { class: "card" }, el("fieldset", {}, el("legend", {}, "Photos and Floor Plans"), el("div", { class: "actions" }, count, toggle), list)),
    el("p", { class: "quiet" }, "Listing photos are for your design work on this home only. Clients do not see them, and they are not added to presentations."),
    formError,
    el("div", { class: "actions" }, send),
  );

  show(
    el("h1", {}, "Clip This Listing"),
    listing.address ? el("p", { class: "notice" }, listing.address, listingFactsLine(listing) ? el("br") : null, listingFactsLine(listing)) : null,
    el("p", { class: "quiet" }, `Found ${listing.photos.length === 1 ? "1 photo" : `${listing.photos.length} photos`} and ${listing.floorPlans.length === 1 ? "1 floor plan" : `${listing.floorPlans.length} floor plans`} on this listing. They go to the project's Site Photos, where you check each room.`),
    form,
    el("div", { class: "foot" }, connectedAs(session), el("div", { class: "actions" }, disconnectLink())),
  );
}

function listingDoneView(settings, path, sent, skipped) {
  show(
    el("h1", {}, "Sent to Studio Anju"),
    el("p", { class: "quiet" }, `${sent === 1 ? "1 file was" : `${sent} files were`} sent.${skipped ? ` ${skipped === 1 ? "1 could" : `${skipped} could`} not be downloaded.` : ""} Open Studio Anju to check each photo's room, then choose Import.`),
    el("div", { class: "actions" }, el("a", { class: "button", href: `${settings.baseUrl}${path}`, target: "_blank", rel: "noreferrer" }, "Open in Studio Anju"), el("button", { class: "link", type: "button", onclick: () => window.close() }, "Close")),
  );
}

function doneView(settings, result, name) {
  const where = result.addedToItem ? `the catalogue and ${result.itemName}` : "the catalogue";
  show(
    el("h1", {}, result.created ? "Sent to Studio Anju" : "Already in Your Catalogue"),
    el("p", { class: "quiet" }, result.created ? `${name} was added to ${where}. Its pictures and files are being copied into your library.` : result.addedToItem ? `${name} was already in the catalogue and was not changed. It was added to ${result.itemName}.` : `${name} was already in the catalogue and was not changed.`),
    el("div", { class: "actions" }, el("a", { class: "button", href: `${settings.baseUrl}${result.productPath}`, target: "_blank", rel: "noreferrer" }, "Open in Studio Anju"), el("button", { class: "link", type: "button", onclick: () => window.close() }, "Close")),
  );
}

start();
