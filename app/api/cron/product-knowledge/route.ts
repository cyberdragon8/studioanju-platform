import { jobs } from "@/lib/jobs/start";

// Runs nightly, half an hour after the ingest safety net has queued picture copies. Starts the product knowledge
// backfill: full profiles and picture vectors for products that have none or an outdated one, products on a project
// first, within a nightly product cap and budget (lib/catalogue/knowledge-plan.ts). The work is a durable workflow,
// so this returns at once.
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) return new Response("Unauthorized", { status: 401 });
  await jobs.productKnowledge();
  return Response.json({ started: true });
}
