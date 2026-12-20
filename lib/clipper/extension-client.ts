import { MESSAGE, isPingReply, type ConnectReply, type ImportReply, type PingReply } from "./connect";

// Talks to the Web Clipper from a page on the app's own address. Only Chrome and Edge offer this, and only
// when the extension lists this address under externally_connectable. Every call resolves, never throws:
// null means the extension did not answer (not installed, an older version, or another browser).

type ChromeRuntime = { sendMessage: (id: string, message: unknown, reply: (response: unknown) => void) => void; lastError?: unknown };

function runtime(): ChromeRuntime | null {
  const chrome = (globalThis as { chrome?: { runtime?: ChromeRuntime } }).chrome;
  return chrome?.runtime && typeof chrome.runtime.sendMessage === "function" ? chrome.runtime : null;
}

export function sendToExtension(extensionId: string, message: unknown, timeoutMs = 4000): Promise<unknown> {
  const rt = runtime();
  if (!rt) return Promise.resolve(null);
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), timeoutMs);
    try {
      rt.sendMessage(extensionId, message, (response) => {
        clearTimeout(timer);
        // Reading lastError tells the browser the missing extension was expected, so it logs nothing.
        void rt.lastError;
        resolve(response ?? null);
      });
    } catch {
      clearTimeout(timer);
      resolve(null);
    }
  });
}

export async function pingExtension(extensionId: string): Promise<PingReply | null> {
  const reply = await sendToExtension(extensionId, { type: MESSAGE.ping }, 1500);
  return isPingReply(reply) ? reply : null;
}

export async function handKeyToExtension(extensionId: string, key: string): Promise<ConnectReply> {
  const reply = (await sendToExtension(extensionId, { type: MESSAGE.connect, key }, 15000)) as ConnectReply | null;
  if (reply && typeof reply === "object" && "ok" in reply) return reply;
  return { ok: false, error: "The Web Clipper did not answer. Open it once, then try again." };
}

export const askExtensionToCloseTab = (extensionId: string) => void sendToExtension(extensionId, { type: MESSAGE.closeTab }, 1000);

/** Hands a one time import ticket and the home's page to the Web Clipper, which opens the page in a new tab. */
export async function handImportToExtension(extensionId: string, ticket: string, url: string): Promise<ImportReply> {
  const reply = (await sendToExtension(extensionId, { type: MESSAGE.import, ticket, url }, 8000)) as ImportReply | null;
  if (reply && typeof reply === "object" && "ok" in reply) return reply;
  return { ok: false, reason: "busy", error: "The Web Clipper did not answer. Open it once, then try again." };
}
