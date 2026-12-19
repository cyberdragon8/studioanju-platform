import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { config, proxy } from "@/proxy";

// Every top-level folder of the signed-in app, such as /leads or /inbox.
const areas = readdirSync("app/(app)")
  .filter((name) => statSync(join("app/(app)", name)).isDirectory())
  .map((name) => `/${name}`);

const visit = (path: string, cookie?: string) => proxy(new NextRequest(`http://localhost:3000${path}`, { headers: cookie ? { cookie } : {} }));

describe("signed-in areas", () => {
  it("finds the areas to check", () => {
    for (const area of ["/dashboard", "/inbox", "/leads", "/proposals", "/time", "/calendar", "/arriving", "/supplier-payments", "/reports", "/finance"]) expect(areas, area).toContain(area);
  });

  it("sends anyone without a session to sign in, from every area and the pages inside it", () => {
    for (const area of areas) {
      for (const path of [area, `${area}/anything`]) {
        const response = visit(path);
        expect(response.status, path).toBe(307);
        expect(new URL(response.headers.get("location")!).pathname, path).toBe("/sign-in");
      }
    }
  });

  it("lets a request with a session cookie through", () => {
    for (const area of areas) expect(visit(area, "better-auth.session_token=abc").headers.get("location"), area).toBeNull();
  });

  it("sends old Mail addresses to the Email tab of the Inbox, with or without a session", () => {
    for (const cookie of [undefined, "better-auth.session_token=abc"]) {
      const response = visit("/mail?view=drafts&thread=t1", cookie);
      expect(response.status).toBe(307);
      const to = new URL(response.headers.get("location")!);
      expect(`${to.pathname}${to.search}`).toBe("/inbox/email?view=drafts&thread=t1");
      expect(new URL(visit("/mail/contacts", cookie).headers.get("location")!).pathname).toBe("/inbox/email/contacts");
    }
  });

  it("leaves the public pages alone", () => {
    for (const path of ["/", "/sign-in", "/sign/some-token", "/present/some-token", "/unsubscribe/some-token", "/privacy", "/terms"]) expect(visit(path).headers.get("location"), path).toBeNull();
  });

  it("never stands in front of the website enquiry endpoint, which has no session and checks its own signature", () => {
    const matcher = new RegExp(`^${config.matcher[0]}$`);
    for (const path of ["/api/public/enquiry", "/api/unsubscribe", "/api/cron/signing-reminders"]) expect(matcher.test(path), path).toBe(false);
    for (const path of ["/leads", "/settings/proposals/terms", "/unsubscribe/some-token"]) expect(matcher.test(path), path).toBe(true);
    // Even if it were asked, it would let the request through untouched.
    expect(visit("/api/public/enquiry").headers.get("location")).toBeNull();
    expect(proxy(new NextRequest("https://studioanju.com.au/api/public/enquiry", { headers: { host: "studioanju.com.au" } })).headers.get("location")).toBeNull();
  });

  it("serves the product from the app host", () => {
    for (const path of [...areas, "/sign/some-token", "/present/some-token", "/unsubscribe/some-token", "/sign-in"]) {
      const response = proxy(new NextRequest(`https://studioanju.com.au${path}`, { headers: { host: "studioanju.com.au" } }));
      expect(response.headers.get("location"), path).toBe(`https://app.studioanju.com.au${path}`);
    }
  });
});
