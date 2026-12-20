import { api, ApiError, loadSettings, saveSettings } from "./lib/api.js";
import { NOTE_FIELDS, pageKey } from "./lib/extract.js";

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
    loadSettings().then((settings) => reply({ ok: true, app: "studio-anju-web-clipper", version: chrome.runtime.getManifest().version, connected: Boolean(settings && settings.baseUrl === origin) }));
    return true;
  }
  if (message.type === "studio-anju/connect") {
    connectWith(origin, message.key).then(reply);
    return true;
  }
  if (message.type === "studio-anju/close-tab" && sender.tab?.id != null) chrome.tabs.remove(sender.tab.id).catch(() => {});
  return false;
});
