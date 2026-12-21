import { cronAuthorised } from "@/lib/security/cron-auth";
import { brisbaneToday } from "@/lib/finance/cashflow";
import { runReminders, studiosWithReminders } from "@/lib/finance/reminder-queries";
import { safeError } from "@/lib/log/safe-error";

// Runs daily at 9am Brisbane time. For every studio with payment reminders switched on, sends the reminders due
// today. Each reminder is claimed under a key that can exist only once, so running this again sends nothing twice.
export async function GET(request: Request) {
  if (!cronAuthorised(request)) return new Response("Unauthorized", { status: 401 });

  const today = brisbaneToday();
  const studios = await studiosWithReminders();
  let sent = 0;
  let failed = 0;
  // Held back because the client unsubscribed or their address is flagged. Not a fault, and not tried again.
  let skipped = 0;
  for (const studio of studios) {
    try {
      const result = await runReminders(studio, { today });
      sent += result.sent;
      failed += result.failed;
      skipped += result.skipped;
    } catch (error) {
      failed++;
      console.error("Payment reminders failed for a studio", studio.id, safeError(error));
    }
  }
  return Response.json({ studios: studios.length, sent, failed, skipped, day: today });
}
