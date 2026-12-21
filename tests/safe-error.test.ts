import { describe, expect, it } from "vitest";
import { isPrerenderAbort, safeError } from "@/lib/log/safe-error";

describe("safeError", () => {
  it("drops query parameters, such as a session token, from the cause chain", () => {
    const inner = Object.assign(new Error('Failed query: select * from "sessions" where "token" = $1\nparams: secret-token-value'), { params: ["secret-token-value"] });
    const outer = new Error("Failed to get session", { cause: inner });
    const text = JSON.stringify(safeError(outer));
    expect(text).not.toContain("secret-token-value");
    expect(text).toContain("Failed to get session");
  });
  it("spots a prerender that finished before a read", () => {
    const e = new Error("outer", { cause: new Error("During prerendering, fetch() rejects when the prerender is complete.") });
    expect(isPrerenderAbort(e)).toBe(true);
    expect(isPrerenderAbort(new Error("other"))).toBe(false);
  });
});
