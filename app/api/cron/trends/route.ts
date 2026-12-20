import { jobs } from "@/lib/jobs/start";
import { trendsReady } from "@/lib/trends/ready";
import { isFirstOfMonthInBrisbane } from "@/lib/trends/rules";

// Runs at 8pm UTC on the 28th to the 31st, which is 6am the next day in Brisbane. Only on the first of the month in
// Brisbane does it start the monthly job, which drafts a Trend Brief for every studio whose admin switched on Collect
// Monthly Trend Briefs. No studio has it on until an admin does, and nothing runs before the migration.
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) return new Response("Unauthorized", { status: 401 });
  if (!isFirstOfMonthInBrisbane(new Date())) return Response.json({ started: false, reason: "Not the first of the month in Brisbane" });
  if (!(await trendsReady())) return Response.json({ started: false, reason: "Trends are not set up yet" });
  await jobs.monthlyTrends();
  return Response.json({ started: true });
}
