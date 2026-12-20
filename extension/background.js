import { api, ApiError, loadSettings, saveSettings, sendFile } from "./lib/api.js";
import { showBanner } from "./lib/banner.js";
import { collectListing } from "./lib/collect.js";
import { NOTE_FIELDS, pageKey } from "./lib/extract.js";
import { extractListing } from "./lib/listing.js";
import { IMPORT_MINUTES, IMPORT_ORIGINS, importFiles, isImportPage, isImportStart, looksLikeTicket, ONE_CLICK_FEATURE, oneClickFilePath, oneClickRequest, sentText } from "./lib/one-click.js";
import { fetchPicture } from "./lib/pictures.js";

// Adds "Use as Finish", "Use as Lead Time" and the rest to the right click menu for highlighted text. The
// text is kept for that page only, for this browser session, and filled into the Web Clipper when it opens.

const ROOT = "studio-anju";

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: ROOT, title: "Studio Anju Web Clipper", contexts: ["selection"] });
    for (const field of NOTE_FIELDS) chrome.contextMenus.create({ id: `${ROOT}:${field.id}`, parentId: ROOT, title: `Use as ${field.label}`, contexts: ["selection"] });
  });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  const fieldId = String(info.menuItemId).split(":")[1];
  const field = NOTE_FIELDS.find((f) => f.id === fieldId);
  const value = (info.selectionText ?? "").replace(/\s+/g, " ").trim();
  if (!field || !value || !info.pageUrl) return;
  const key = `notes:${pageKey(info.pageUrl)}`;
  const stored = (await chrome.storage.session.get(key))[key] ?? {};
  stored[field.id] = value.slice(0, field.max);
  await chrome.storage.session.set({ [key]: stored });
  if (tab?.id != null) {
    // A plain count on the toolbar button shows how many details are waiting for this page.
    await chrome.action.setBadgeBackgroundColor({ color: "#141311" });
    await chrome.action.setBadgeText({ tabId: tab.id, text: String(Object.keys(stored).length) });
  }
});

// One click connect. Only Studio Anju's own pages can reach this (externally_connectable in the manifest), and
// the sender's address is checked again here. The Connect page hands over a connection key for this browser.
// It is checked with Studio Anju before it is kept, and the page's own address becomes the studio address.

const APP_ORIGINS = ["https://app.studioanju.com.au", "http://localhost:3000"];
const KEY_PATTERN = /^sac_[A-Za-z0-9_-]{43}$/;

function senderOrigin(sender) {
  if (sender.origin) return sender.origin;
  try {
    return new URL(sender.url ?? "").origin;
  } catch {
    return "";
  }
}

async function connectWith(baseUrl, key) {
  if (typeof key !== "string" || !KEY_PATTERN.test(key)) return { ok: false, error: "The Web Clipper was sent a key it could not use. Try again." };
  try {
    const settings = { baseUrl, token: key };
    const session = await api(settings, "/api/clipper/session");
    await saveSettings(settings);
    return { ok: true, name: session.user.name };
  } catch (problem) {
    return { ok: false, error: problem instanceof ApiError ? problem.message : "The Web Clipper could not connect. Try again." };
  }
}

chrome.runtime.onMessageExternal.addListener((message, sender, reply) => {
  const origin = senderOrigin(sender);
  if (!APP_ORIGINS.includes(origin) || !message || typeof message !== "object") return false;
  if (message.type === "studio-anju/ping") {
    loadSettings().then((settings) => reply({ ok: true, app: "studio-anju-web-clipper", version: chrome.runtime.getManifest().version, connected: Boolean(settings && settings.baseUrl === origin), features: [ONE_CLICK_FEATURE] }));
    return true;
  }
  if (message.type === "studio-anju/connect") {
    connectWith(origin, message.key).then(reply);
    return true;
  }
  if (message.type === "studio-anju/import") {
    startImport(origin, message).then(reply, () => reply({ ok: false, reason: "busy", error: "The Web Clipper could not open the listing. Try again." }));
    return true;
  }
  if (message.type === "studio-anju/close-tab" && sender.tab?.id != null) chrome.tabs.remove(sender.tab.id).catch(() => {});
  return false;
});

// ----- One click import -----
//
// Import Photos and Floor Plan on The Property in Studio Anju. The page hands over a one time ticket and the home's
// realestate.com.au page. This opens the page in a new tab (after the Allow page, the first time). When the page
// has finished loading by itself, the photos and floor plan already on it are read, downloaded in this browser
// and sent to Studio Anju with the ticket. Nothing on the page is clicked or scrolled. The ticket stays here: it is
// never put in the page's address or given to realestate.com.au. Each waiting import is kept for its own tab.

const importKey = (tabId) => `import:${tabId}`;
const getImport = async (tabId) => (await chrome.storage.session.get(importKey(tabId)))[importKey(tabId)] ?? null;
const keepImport = (tabId, value) => chrome.storage.session.set({ [importKey(tabId)]: value });
const dropImport = (tabId) => chrome.storage.session.remove(importKey(tabId));

async function startImport(origin, message) {
  const settings = await loadSettings();
  if (!settings || settings.baseUrl !== origin) return { ok: false, reason: "connect", error: "Connect the Web Clipper to Studio Anju first." };
  if (!looksLikeTicket(message.ticket)) return { ok: false, reason: "ticket", error: "Studio Anju sent an import the Web Clipper could not use. Try again." };
  if (typeof message.url !== "string" || !isImportStart(message.url)) return { ok: false, reason: "page", error: "The Web Clipper only opens a home's page on realestate.com.au." };
  const allowed = await chrome.permissions.contains({ origins: IMPORT_ORIGINS });
  const tab = await chrome.tabs.create({ url: allowed ? message.url : chrome.runtime.getURL("allow.html"), active: true });
  await keepImport(tab.id, { ticket: message.ticket, baseUrl: origin, url: message.url, expiresAt: Date.now() + IMPORT_MINUTES * 60_000, busy: false });
  return { ok: true, asking: !allowed };
}

const banner = (tabId, kind, text) => chrome.scripting.executeScript({ target: { tabId }, func: showBanner, args: [kind, text] }).catch(() => {});

// Waits a moment after the page says it has loaded, so its own scripts have filled in the gallery.
const timers = new Map();
function soon(tabId, ms) {
  clearTimeout(timers.get(tabId));
  timers.set(
    tabId,
    setTimeout(() => {
      timers.delete(tabId);
      runImport(tabId).catch(() => {});
    }, ms),
  );
}

chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (info.status === "complete") soon(tabId, 1500);
  // realestate.com.au can move to the listing without a full page load.
  else if (info.url) soon(tabId, 3000);
});
chrome.tabs.onRemoved.addListener((tabId) => {
  dropImport(tabId);
});

async function runImport(tabId) {
  const waiting = await getImport(tabId);
  if (!waiting || waiting.busy) return;
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (!tab?.url || new URL(tab.url).protocol === "chrome-extension:") return;
  if (Date.now() > waiting.expiresAt) {
    await dropImport(tabId);
    return banner(tabId, "error", "This import ran out of time. Choose Import Photos and Floor Plan in Studio Anju again.");
  }
  if (!isImportPage(tab.url)) {
    if (new URL(tab.url).hostname === "www.realestate.com.au") await banner(tabId, "info", "Open this home's listing in this tab, for sale or sold. The Web Clipper then sends its photos and floor plan to Studio Anju.");
    return;
  }

  let raw = null;
  try {
    const [result] = await chrome.scripting.executeScript({ target: { tabId }, func: collectListing });
    raw = result?.result ?? null;
  } catch {
    return;
  }
  const listing = raw ? extractListing(raw) : null;
  const files = listing ? importFiles(listing) : [];
  if (!files.length) return banner(tabId, "info", "No photos found on this listing yet. Reload the page, or upload the photos in Studio Anju.");

  await keepImport(tabId, { ...waiting, busy: true });
  await banner(tabId, "busy", "Sending the photos and floor plan to Studio Anju.");
  try {
    const settings = await loadSettings();
    if (!settings || settings.baseUrl !== waiting.baseUrl) throw new ApiError(401, "Connect the Web Clipper to Studio Anju, then try again.");
    const started = await api(settings, "/api/clipper/listing", { method: "POST", body: oneClickRequest(listing, waiting.ticket, files.length) });
    // The ticket is used now. A later page in this tab is never imported again.
    await dropImport(tabId);
    let sent = 0;
    for (const [i, file] of files.entries()) {
      await banner(tabId, "busy", `Sending ${i + 1} of ${files.length} to Studio Anju.`);
      try {
        const blob = await fetchPicture(file.url);
        if (!blob) continue;
        await sendFile(settings, oneClickFilePath(started.listingId, file), blob);
        sent++;
      } catch (problem) {
        if (problem instanceof ApiError && problem.status === 401) throw problem;
      }
    }
    if (!sent) throw new ApiError(0, "None of the photos could be downloaded. Upload them in Studio Anju instead.");
    await banner(tabId, "busy", "Sorting the photos by room.");
    const done = await api(settings, `/api/clipper/listing/${started.listingId}/finish`, { method: "POST", body: {} });
    await banner(tabId, "done", `${sentText(done.photos, done.floorPlans)}. This tab closes in 3 seconds.`);
    setTimeout(() => chrome.tabs.remove(tabId).catch(() => {}), 3000);
  } catch (problem) {
    await dropImport(tabId);
    await banner(tabId, "error", problem instanceof ApiError ? problem.message : "That did not send. Choose Import Photos and Floor Plan in Studio Anju again.");
  }
}
