import { jobs } from "@/lib/jobs/start";

// Runs nightly. Starts the job that understands any project picture missed during the day: site photos, site visit
// photos, floor plans, renders, photo tour pictures and inspiration. Batched, capped and limited in cost per run
// (lib/pictures/indexer.ts). The work is a durable workflow, so this returns at once.
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) return new Response("Unauthorized", { status: 401 });
  await jobs.pictureSweep(null);
  return Response.json({ started: true });
}
