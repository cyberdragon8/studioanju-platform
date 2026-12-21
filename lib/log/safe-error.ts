/**
 * A failed database query carries its SQL and its parameters, and a failed session lookup's parameter is the
 * session token. Logging the error object as it is would write that token into the server logs. This keeps only
 * the names and messages along the cause chain, with any query parameters dropped.
 */
export function safeError(error: unknown): { name: string; message: string }[] {
  const out: { name: string; message: string }[] = [];
  let e: unknown = error;
  for (let depth = 0; e && depth < 5; depth++) {
    const err = e as { name?: unknown; message?: unknown; cause?: unknown };
    const message = String(err.message ?? e).split("\nparams:")[0].slice(0, 500);
    out.push({ name: String(err.name ?? "Error"), message });
    e = err.cause;
  }
  return out;
}

/** True when the error only means a prerender finished before a read did, which Next handles and is not a fault. */
export function isPrerenderAbort(error: unknown): boolean {
  return safeError(error).some((e) => e.message.includes("rejects when the prerender is complete"));
}
