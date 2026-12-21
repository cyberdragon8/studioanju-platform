import { after } from "next/server";
import { assistInbound } from "@/lib/mail/assist";
import { deliveryEvents, recordDelivery } from "@/lib/mail/delivery";
import { receiveInbound } from "@/lib/mail/inbound";
import { verifyWebhook } from "@/lib/orders/webhook";
import { safeError } from "@/lib/log/safe-error";

// AI reads the email and drafts a reply after the provider has had its answer.
export const maxDuration = 60;

// Receives project mail and delivery updates from the mail provider. Every request must carry a valid signature;
// anything else is refused without reading it. Received mail is filed on its thread (see lib/mail/routing for
// the order), and supplier replies are still copied to their request so the ordering pages keep working. New
// mail shows in the Mail screen and the inbox. Nothing is emailed on to anyone's own inbox.
export async function POST(request: Request) {
  const secret = process.env.RESEND_WEBHOOK_SECRET;
  const body = await request.text();
  if (!secret || !verifyWebhook({ secret, id: request.headers.get("svix-id"), timestamp: request.headers.get("svix-timestamp"), signature: request.headers.get("svix-signature"), body })) {
    return new Response("Unauthorized", { status: 401 });
  }

  let event: { type?: string; data?: Record<string, unknown> };
  try {
    event = JSON.parse(body);
  } catch {
    return new Response("Bad request", { status: 400 });
  }
  if (!event.type || !event.data) return Response.json({ ignored: true });

  if (deliveryEvents.includes(event.type)) return Response.json(await recordDelivery(event.type, event.data));
  if (event.type !== "email.received") return Response.json({ ignored: true });

  const result = await receiveInbound(event.data, request.headers.get("svix-id"));
  if (!("stored" in result)) return Response.json(result);
  if (result.assist) {
    after(() => assistInbound(result.studioId, result.threadId, result.messageId, { draft: true }).catch((error: Error) => console.error("Mail assistance failed", safeError(error))));
  }
  return Response.json({ stored: true });
}
