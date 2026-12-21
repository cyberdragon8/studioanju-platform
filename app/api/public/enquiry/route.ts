import { after } from "next/server";
import { z } from "zod";
import { ENQUIRY_MAX_BYTES, ENQUIRY_SIGNATURE_HEADER, ENQUIRY_TIMESTAMP_HEADER, checkEnquirySignature, enquirySecret } from "@/lib/leads/enquiry";
import { enquiryStudio, notifyEnquiry, saveEnquiry } from "@/lib/leads/enquiry-intake";
import { allowRequest, clientIp } from "@/lib/security/rate-limit";
import { enquirySchema } from "@/lib/validation/enquiry";
import { safeError } from "@/lib/log/safe-error";

// The studio's website posts each enquiry here, server to server, and it becomes a lead. There is no
// session and no browser access: every request must be signed with the shared secret. Without the secret
// set, the address does not exist. See docs/reference/enquiry-intake.md for the request format.

export const maxDuration = 30;

const answer = (status: number, body: Record<string, unknown>, headers: Record<string, string> = {}) => Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });
const refuse = (status: number, error: string, headers?: Record<string, string>) => answer(status, { ok: false, error }, headers);
const notFound = () => new Response(null, { status: 404 });

// Reads the body as text, stopping as soon as it is larger than allowed.
async function readBody(request: Request, maxBytes: number): Promise<string | null> {
  if (Number(request.headers.get("content-length") ?? 0) > maxBytes) return null;
  const reader = request.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

// Links in the studio's email point at the address people sign in at.
function appAddress(request: Request) {
  if (process.env.BETTER_AUTH_URL) return process.env.BETTER_AUTH_URL.replace(/\/+$/, "");
  if (process.env.NODE_ENV === "production") return `https://app.${process.env.NEXT_PUBLIC_ROOT_DOMAIN ?? "studioanju.com.au"}`;
  return new URL(request.url).origin;
}

export async function POST(request: Request) {
  const secret = enquirySecret(process.env.ENQUIRY_SECRET);
  if (!secret) return notFound();

  // Per address first, so guessing at signatures is slowed before anything is read.
  if (!(await allowRequest(`enquiry:ip:${await clientIp()}`, 30, 60))) return refuse(429, "Too many requests. Try again in a minute.", { "Retry-After": "60" });
  if (!(request.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) return refuse(415, "Send the enquiry as application/json.");

  const body = await readBody(request, ENQUIRY_MAX_BYTES);
  if (body === null) return refuse(413, "The enquiry is too large.");

  const signed = checkEnquirySignature({ secret, timestamp: request.headers.get(ENQUIRY_TIMESTAMP_HEADER), signature: request.headers.get(ENQUIRY_SIGNATURE_HEADER), body });
  if (signed !== "ok") return refuse(401, "The signature is missing, wrong or out of date.");

  const studio = await enquiryStudio();
  if (!studio) return notFound();

  // Across everyone, counted only for correctly signed requests, so a flood through the website's form is capped.
  if (!(await allowRequest(`enquiry:studio:${studio.id}`, 120, 60 * 60))) return refuse(429, "Too many enquiries just now. Try again later.", { "Retry-After": "600" });

  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return refuse(400, "The body is not valid JSON.");
  }
  const parsed = enquirySchema.safeParse(json);
  if (!parsed.success) return answer(422, { ok: false, fieldErrors: z.flattenError(parsed.error).fieldErrors });

  let saved: { created: boolean; leadId: string };
  try {
    saved = await saveEnquiry(studio, parsed.data);
  } catch (error) {
    console.error("Saving an enquiry failed", safeError(error));
    return refuse(500, "The enquiry could not be saved just now. Try again in a moment.");
  }
  // The same enquiry posted again is acknowledged and nothing more is sent.
  if (!saved.created) return answer(200, { ok: true });

  const origin = appAddress(request);
  after(() => notifyEnquiry({ studio, enquiry: parsed.data, leadId: saved.leadId, origin }));
  return answer(201, { ok: true });
}
