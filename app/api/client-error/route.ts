import { getContext } from "@/lib/auth/session";
import { allowRequest } from "@/lib/security/rate-limit";

// A page that failed in the browser sends its error here so it shows in the server logs. Only signed in people are
// heard, the text is cut short, and nothing is stored: it is written to the log and dropped.
export async function POST(request: Request) {
  const session = await getContext().catch(() => null);
  if (!session) return new Response(null, { status: 204 });
  // A page stuck in a loop could flood the log. Past the limit the report is dropped without a word.
  if (!(await allowRequest(`client-error:${session.user.id}`, 30, 600).catch(() => false))) return new Response(null, { status: 204 });
  const body = (await request.json().catch(() => null)) as { message?: unknown; stack?: unknown; path?: unknown; name?: unknown } | null;
  const clip = (v: unknown, n: number) => (typeof v === "string" ? v.slice(0, n) : undefined);
  console.error("Browser page error", { path: clip(body?.path, 200), name: clip(body?.name, 80), message: clip(body?.message, 500), stack: clip(body?.stack, 3000) });
  return new Response(null, { status: 204 });
}
