import "server-only";
import { eq } from "drizzle-orm";
import { decryptSecret, encryptSecret } from "@/lib/crypto/secret-box";
import { db } from "@/lib/db";
import { xeroConnections } from "@/lib/db/schema";
import { XERO_API_URL, XERO_CONNECTIONS_URL, XERO_TOKEN_URL, xeroApp, xeroMocked } from "./config";
import { mockXeroFetch } from "./mock";
import { safeError } from "@/lib/log/safe-error";

// The studio has to connect to Xero again: it was never connected, or Xero no longer accepts the saved sign in.
export class XeroReconnectError extends Error {}
// Xero refused a request. The message is written for the person using the app.
export class XeroError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

export type XeroConnection = typeof xeroConnections.$inferSelect;
type Tokens = { access_token: string; refresh_token: string; expires_in: number };

const send = (url: string, init: RequestInit) => (xeroMocked() ? mockXeroFetch(url, init) : fetch(url, { ...init, signal: AbortSignal.timeout(25_000) }));

async function tokenRequest(params: Record<string, string>): Promise<Tokens> {
  const app = xeroApp();
  const response = await send(XERO_TOKEN_URL, {
    method: "POST",
    headers: { Authorization: `Basic ${Buffer.from(`${app.clientId}:${app.clientSecret}`).toString("base64")}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params).toString(),
  });
  const data = (await response.json().catch(() => ({}))) as Partial<Tokens> & { error?: string };
  if (!response.ok || !data.access_token || !data.refresh_token) {
    // invalid_grant means the saved sign in is no longer good: expired after 60 days unused, or access was removed in Xero.
    if (data.error === "invalid_grant") throw new XeroReconnectError("Xero no longer accepts the saved connection");
    throw new XeroError("Xero could not confirm the connection. Try again shortly.", response.status);
  }
  return { access_token: data.access_token, refresh_token: data.refresh_token, expires_in: data.expires_in ?? 1800 };
}

export const exchangeCode = (code: string, redirectUri: string) => tokenRequest({ grant_type: "authorization_code", code, redirect_uri: redirectUri });

export async function listConnections(accessToken: string): Promise<{ id: string; tenantId: string; tenantName: string; tenantType: string; authEventId?: string }[]> {
  const response = await send(XERO_CONNECTIONS_URL, { method: "GET", headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" } });
  if (!response.ok) throw new XeroError("Xero did not list the connected organisation. Try again shortly.", response.status);
  return (await response.json()) as { id: string; tenantId: string; tenantName: string; tenantType: string; authEventId?: string }[];
}

export async function getConnection(studioId: string): Promise<XeroConnection | null> {
  const [row] = await db.select().from(xeroConnections).where(eq(xeroConnections.studioId, studioId)).limit(1);
  return row ?? null;
}

const tokenFields = (tokens: Tokens) => ({
  accessTokenEncrypted: encryptSecret(tokens.access_token),
  refreshTokenEncrypted: encryptSecret(tokens.refresh_token),
  // A minute is taken off so a token is never used in its last moments.
  accessExpiresAt: new Date(Date.now() + (tokens.expires_in - 60) * 1000),
  status: "connected",
  updatedAt: new Date(),
});
export { tokenFields };

// Gets a new access token. Xero replaces the refresh token each time, so both are saved together.
async function refresh(connection: XeroConnection): Promise<string> {
  try {
    const tokens = await tokenRequest({ grant_type: "refresh_token", refresh_token: decryptSecret(connection.refreshTokenEncrypted) });
    await db.update(xeroConnections).set(tokenFields(tokens)).where(eq(xeroConnections.studioId, connection.studioId));
    return tokens.access_token;
  } catch (error) {
    if (error instanceof XeroReconnectError) {
      // Another request may have refreshed a moment ago. If so its token is used. Otherwise the studio must reconnect.
      const latest = await getConnection(connection.studioId);
      if (latest && latest.refreshTokenEncrypted !== connection.refreshTokenEncrypted && latest.accessExpiresAt > new Date()) return decryptSecret(latest.accessTokenEncrypted);
      await db.update(xeroConnections).set({ status: "needs_reconnect", updatedAt: new Date() }).where(eq(xeroConnections.studioId, connection.studioId));
    }
    throw error;
  }
}

// Xero explains refusals in a few different shapes. This finds the most useful sentence.
function refusal(data: unknown, status: number): string {
  const d = (data ?? {}) as { Message?: string; Detail?: string; Elements?: { ValidationErrors?: { Message?: string }[] }[] };
  const validation = d.Elements?.flatMap((e) => e.ValidationErrors ?? []).map((v) => v.Message).filter(Boolean) ?? [];
  if (validation.length) return `Xero did not accept it: ${[...new Set(validation)].slice(0, 3).join(" ")}`;
  if (status === 429) return "Xero is limiting requests at the moment. Wait a minute and try again.";
  if (status === 403) return "Xero refused this request. The connection may not have permission for it. Reconnect Xero and try again.";
  if (status >= 500) return "Xero is not responding at the moment. Try again shortly.";
  return `Xero did not accept it${d.Message || d.Detail ? `: ${d.Message ?? d.Detail}` : "."}`;
}

// One call to the Xero accounting API for a studio. Handles the access token, one retry after an expired
// token, and turning refusals into messages people can act on.
export async function xero<T = Record<string, unknown>>(studioId: string, method: "GET" | "POST" | "PUT", path: string, body?: unknown, options: { idempotencyKey?: string } = {}): Promise<T> {
  const connection = await getConnection(studioId);
  if (!connection || connection.status !== "connected") throw new XeroReconnectError("Xero is not connected");
  let token = connection.accessExpiresAt > new Date() ? decryptSecret(connection.accessTokenEncrypted) : await refresh(connection);

  for (let attempt = 0; ; attempt++) {
    const response = await send(`${XERO_API_URL}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        "Xero-tenant-id": connection.tenantId,
        Accept: "application/json",
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        // Xero ignores a repeat of a request it has already carried out with the same key.
        ...(options.idempotencyKey ? { "Idempotency-Key": options.idempotencyKey.slice(0, 128) } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (response.status === 401 && attempt === 0) {
      token = await refresh(connection);
      continue;
    }
    if (response.status === 429 && attempt === 0) {
      const wait = Number(response.headers.get("retry-after") ?? "0");
      if (wait > 0 && wait <= 5) {
        await new Promise((resolve) => setTimeout(resolve, wait * 1000));
        continue;
      }
    }
    const data = (await response.json().catch(() => null)) as T | null;
    if (!response.ok) throw new XeroError(refusal(data, response.status), response.status);
    return data ?? ({} as T);
  }
}

// Removes this app's access in Xero. Failing to reach Xero does not stop the local disconnect.
export async function removeConnection(connection: XeroConnection): Promise<void> {
  if (!connection.connectionId) return;
  try {
    const token = connection.accessExpiresAt > new Date() ? decryptSecret(connection.accessTokenEncrypted) : await refresh(connection);
    await send(`${XERO_CONNECTIONS_URL}/${connection.connectionId}`, { method: "DELETE", headers: { Authorization: `Bearer ${token}` } });
  } catch (error) {
    console.error("Removing the Xero connection at Xero failed", safeError(error));
  }
}
