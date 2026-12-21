import { cronAuthorised } from "@/lib/security/cron-auth";
import { jobs } from "@/lib/jobs/start";

// Runs nightly. Starts the job that brings the assistant's knowledge index up to date for every studio: records
// changed since the last run are embedded again, new ones are added and deleted ones are removed. Anything the
// index on write missed during the day is caught here. The work is a durable workflow, so this returns at once.
export async function GET(request: Request) {
  if (!cronAuthorised(request)) return new Response("Unauthorized", { status: 401 });
  await jobs.knowledgeSweep(null);
  return Response.json({ started: true });
}
