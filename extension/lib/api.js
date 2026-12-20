// Talks to Studio Anju. Every request carries the designer's personal clipper token and nothing else: no cookies.

export class ApiError extends Error {
  constructor(status, message, fieldErrors) {
    super(message);
    this.status = status;
    this.fieldErrors = fieldErrors ?? null;
  }
}

export async function api(settings, path, options = {}) {
  let response;
  try {
    response = await fetch(`${settings.baseUrl}${path}`, {
      method: options.method ?? "GET",
      credentials: "omit",
      cache: "no-store",
      headers: { Authorization: `Bearer ${settings.token}`, ...(options.body ? { "Content-Type": "application/json" } : {}) },
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new ApiError(0, "Studio Anju could not be reached. Check your connection and the address you connected with.");
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(response.status, (data && data.error) || "Studio Anju could not do that just now. Try again shortly.", data && data.fieldErrors);
  return data;
}

export const loadSettings = async () => {
  const stored = await chrome.storage.local.get(["baseUrl", "token"]);
  return stored.baseUrl && stored.token ? { baseUrl: stored.baseUrl, token: stored.token } : null;
};
export const saveSettings = (settings) => chrome.storage.local.set(settings);
export const clearSettings = () => chrome.storage.local.remove(["baseUrl", "token"]);

// Sends one file's bytes, such as a listing photo fetched in this browser. Same token, still no cookies.
export async function sendFile(settings, path, blob) {
  let response;
  try {
    response = await fetch(`${settings.baseUrl}${path}`, { method: "POST", credentials: "omit", cache: "no-store", headers: { Authorization: `Bearer ${settings.token}`, "Content-Type": blob.type || "application/octet-stream" }, body: blob });
  } catch {
    throw new ApiError(0, "Studio Anju could not be reached. Check your connection.");
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(response.status, (data && data.error) || "That file could not be sent.");
  return data;
}
