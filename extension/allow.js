import { IMPORT_ORIGINS } from "./lib/one-click.js";

// The Allow page for the one click import. Opened by the background worker the first time, in the tab the import
// will use. Asking for permission needs the designer's own click, so it happens here. Once allowed, this tab goes
// on to the home's realestate.com.au page and the import carries on.

const problem = document.getElementById("problem");

async function pendingForThisTab() {
  const tab = await chrome.tabs.getCurrent();
  if (!tab?.id) return null;
  const key = `import:${tab.id}`;
  return (await chrome.storage.session.get(key))[key] ?? null;
}

document.getElementById("allow").addEventListener("click", async () => {
  const granted = await chrome.permissions.request({ origins: IMPORT_ORIGINS }).catch(() => false);
  if (!granted) {
    problem.textContent = "The import cannot run without this. Choose Allow and Continue, then Allow.";
    problem.hidden = false;
    return;
  }
  const pending = await pendingForThisTab();
  if (!pending?.url) {
    problem.textContent = "This import has ended. Choose Import Photos and Floor Plan in Studio Anju again.";
    problem.hidden = false;
    return;
  }
  location.href = pending.url;
});

document.getElementById("cancel").addEventListener("click", async () => {
  const tab = await chrome.tabs.getCurrent();
  if (tab?.id) chrome.tabs.remove(tab.id);
});
