import { randomBytes, createCipheriv } from "node:crypto";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import { OTP_SEND_LIMIT, OTP_SEND_PATH, OTP_VERIFY_LIMIT, OTP_VERIFY_PATH, otpAddress, otpLimit } from "@/lib/auth/otp-limits";
import { decryptSecret, encryptSecret } from "@/lib/crypto/secret-box";
import { aligned, parseAuthenticationResults, senderAuthenticated } from "@/lib/mail/authentication";
import { routeInbound, type RouteLookups } from "@/lib/mail/routing";
import { configuredOrigin } from "@/lib/net/app-origin";
import { FetchBlockedError, isPrivateAddress, pinnedLookup, safeFetch } from "@/lib/net/safe-fetch";
import { cronAuthorised, sameSecret } from "@/lib/security/cron-auth";

// A counter that behaves like allowRequest: a fixed window per key, counted in memory.
function memoryLimiter() {
  const counts = new Map<string, number>();
  const calls: { key: string; max: number; windowSeconds: number }[] = [];
  const allow = vi.fn(async (key: string, max: number, windowSeconds: number) => {
    calls.push({ key, max, windowSeconds });
    const next = (counts.get(key) ?? 0) + 1;
    counts.set(key, next);
    return next <= max;
  });
  return { allow, calls };
}

describe("sign in code limits", () => {
  it("counts sends per address, case and spaces ignored, and answers quietly past five in fifteen minutes", async () => {
    const { allow, calls } = memoryLimiter();
    const verdicts = [];
    for (let i = 0; i < 7; i++) verdicts.push(await otpLimit(OTP_SEND_PATH, { email: i % 2 ? " Person@Example.com " : "person@example.com", type: "sign-in" }, allow));
    expect(verdicts).toEqual(["allow", "allow", "allow", "allow", "allow", "quiet", "quiet"]);
    expect(new Set(calls.map((c) => c.key))).toEqual(new Set(["otp-send:person@example.com"]));
    expect(calls[0]).toMatchObject({ max: OTP_SEND_LIMIT.max, windowSeconds: 15 * 60 });
  });

  it("refuses code tries past ten an hour for one address, while another address is unaffected", async () => {
    const { allow, calls } = memoryLimiter();
    const verdicts = [];
    for (let i = 0; i < 11; i++) verdicts.push(await otpLimit(OTP_VERIFY_PATH, { email: "person@example.com", otp: "000000" }, allow));
    expect(verdicts.slice(0, 10).every((v) => v === "allow")).toBe(true);
    expect(verdicts[10]).toBe("refuse");
    expect(await otpLimit(OTP_VERIFY_PATH, { email: "other@example.com", otp: "000000" }, allow)).toBe("allow");
    expect(calls[0]).toMatchObject({ key: "otp-verify:person@example.com", max: OTP_VERIFY_LIMIT.max, windowSeconds: 60 * 60 });
  });

  it("gives the same answer for every address, so the limit says nothing about who has an account", async () => {
    // The limit never looks an address up: it only counts. Two addresses at the same count get the same verdict.
    const { allow } = memoryLimiter();
    for (let i = 0; i < 5; i++) {
      await otpLimit(OTP_SEND_PATH, { email: "member@example.com" }, allow);
      await otpLimit(OTP_SEND_PATH, { email: "nobody@example.com" }, allow);
    }
    expect(await otpLimit(OTP_SEND_PATH, { email: "member@example.com" }, allow)).toBe("quiet");
    expect(await otpLimit(OTP_SEND_PATH, { email: "nobody@example.com" }, allow)).toBe("quiet");
  });

  it("leaves other routes and requests with no address alone", async () => {
    const { allow } = memoryLimiter();
    expect(await otpLimit("/get-session", { email: "person@example.com" }, allow)).toBe("allow");
    expect(await otpLimit(OTP_SEND_PATH, {}, allow)).toBe("allow");
    expect(await otpLimit(OTP_SEND_PATH, null, allow)).toBe("allow");
    expect(allow).not.toHaveBeenCalled();
    expect(otpAddress({ email: 42 })).toBeNull();
    expect(otpAddress({ email: "x".repeat(400) })).toBeNull();
  });
});

describe("inbound sender authentication", () => {
  const from = "client@example.com";
  const ar = (value: string) => ({ "Authentication-Results": value });

  it("reads an Authentication-Results header, with comments and folding", () => {
    const parsed = parseAuthenticationResults("mx.example.net;\r\n spf=pass (sender allowed) smtp.mailfrom=bounce.example.com;\r\n dkim=pass header.d=example.com; dmarc=pass (p=quarantine) header.from=example.com");
    expect(parsed?.authservId).toBe("mx.example.net");
    expect(parsed?.results.map((r) => `${r.method}=${r.result}`)).toEqual(["spf=pass", "dkim=pass", "dmarc=pass"]);
    expect(parsed?.results[0].props["smtp.mailfrom"]).toBe("bounce.example.com");
  });

  it("trusts DMARC pass for the From domain", () => {
    expect(senderAuthenticated(ar("mx.example.net; dmarc=pass header.from=example.com"), from, null)).toEqual({ verified: true, reason: "dmarc" });
    expect(senderAuthenticated({ "authentication-results": "mx.example.net; dmarc=pass header.from=example.com" }, from, null).verified).toBe(true);
  });

  it("without DMARC, needs both SPF and DKIM to pass for an aligned domain", () => {
    expect(senderAuthenticated(ar("mx.example.net; spf=pass smtp.mailfrom=mail.example.com; dkim=pass header.d=example.com"), from, null)).toEqual({ verified: true, reason: "spf_dkim" });
    expect(senderAuthenticated(ar("mx.example.net; spf=pass smtp.mailfrom=example.com; dkim=none"), from, null).verified).toBe(false);
    expect(senderAuthenticated(ar("mx.example.net; spf=pass smtp.mailfrom=example.com; dkim=pass header.d=attacker.test"), from, null).verified).toBe(false);
    expect(senderAuthenticated(ar("mx.example.net; spf=pass smtp.mailfrom=attacker.test; dkim=pass header.d=example.com"), from, null).verified).toBe(false);
  });

  it("refuses a failure, missing results, or a pass for some other domain", () => {
    expect(senderAuthenticated(ar("mx.example.net; dmarc=fail header.from=example.com"), from, null).verified).toBe(false);
    expect(senderAuthenticated(ar("mx.example.net; dmarc=pass header.from=attacker.test"), from, null).verified).toBe(false);
    expect(senderAuthenticated(null, from, null)).toEqual({ verified: false, reason: "no_results" });
    expect(senderAuthenticated({ Subject: "Hi" }, from, null).verified).toBe(false);
    expect(senderAuthenticated(ar("mx.example.net; dmarc=pass header.from=example.com"), "not an address", null).verified).toBe(false);
  });

  it("lets a receiving server's fail outweigh a forged pass, and can be pinned to one server", () => {
    const both = { "Authentication-Results": ["mx.example.net; dmarc=fail header.from=example.com", "mx.example.net; dmarc=pass header.from=example.com"] };
    expect(senderAuthenticated(both, from, null).verified).toBe(false);
    expect(senderAuthenticated(ar("forged.test; dmarc=pass header.from=example.com"), from, "mx.example.net").verified).toBe(false);
    expect(senderAuthenticated(ar("mx.example.net; dmarc=pass header.from=example.com"), from, "mx.example.net").verified).toBe(true);
  });

  it("aligns a domain with its subdomains only", () => {
    expect(aligned("mail.example.com", "example.com")).toBe(true);
    expect(aligned("example.com", "example.com")).toBe(true);
    expect(aligned("badexample.com", "example.com")).toBe(false);
    expect(aligned(null, "example.com")).toBe(false);
  });
});

describe("inbound routing with an unconfirmed sender", () => {
  const studio = "studio-1";
  const lookups: RouteLookups = {
    threadByToken: async () => null,
    supplierRequestByToken: async () => null,
    studioByDomain: async (d) => (d === "reply.studio.com.au" ? studio : null),
    studioBySlug: async () => null,
    threadByMessageIds: async (ids) => (ids.includes("sent-1@reply.studio.com.au") ? { id: "thread-headers", studioId: studio } : null),
    projectByCode: async () => null,
    projectsForSender: async (_s, email) => (email === "client@example.com" ? ["project-9"] : []),
  };
  const domains = { shared: "mail.studioanju.com.au", own: ["reply.studio.com.au"] };
  const mail = { from: "Client <client@example.com>", to: ["inbox@reply.studio.com.au"], cc: [], subject: "Hello" };

  it("sends mail from a known but unconfirmed sender to Needs Sorting, marked", async () => {
    expect(await routeInbound(mail, domains, lookups)).toEqual({ studioId: studio, via: "sorting", viaStudioAddress: true, senderUnverified: true });
    expect(await routeInbound({ ...mail, senderVerified: false }, domains, lookups)).toMatchObject({ via: "sorting", senderUnverified: true });
    expect(await routeInbound({ ...mail, senderVerified: true }, domains, lookups)).toMatchObject({ via: "sender", projectId: "project-9" });
  });

  it("keeps filing replies by the email they answer, whoever sent them", async () => {
    expect(await routeInbound({ ...mail, inReplyTo: "<sent-1@reply.studio.com.au>" }, domains, lookups)).toMatchObject({ via: "headers", threadId: "thread-headers" });
  });

  it("does not mark mail from an unknown sender", async () => {
    expect(await routeInbound({ ...mail, from: "stranger@example.com" }, domains, lookups)).toEqual({ studioId: studio, via: "sorting", viaStudioAddress: true });
  });
});

describe("private address checks for IPv6 forms that carry an IPv4 address", () => {
  it("blocks private IPv4 addresses inside mapped, compatible, translated, NAT64 and 6to4 forms", () => {
    for (const address of [
      "::127.0.0.1",
      "::10.0.0.1",
      "::7f00:1",
      "::ffff:127.0.0.1",
      "::ffff:7f00:1",
      "::ffff:169.254.169.254",
      "0:0:0:0:0:ffff:a9fe:a9fe",
      "::ffff:0:127.0.0.1",
      "64:ff9b::127.0.0.1",
      "64:ff9b::a9fe:a9fe",
      "64:ff9b::10.1.2.3",
      "64:ff9b:1::1",
      "2002:7f00:1::",
      "2002:a9fe:a9fe::1",
      "2002:c0a8:101::1",
      "2001:0::1",
      "2001:db8::1",
      "100::1",
      "ff02::1",
      "fec0::1",
      "febf::1",
      "fe80::1%eth0",
      "1:2:3:4:5:6:7:8:9",
      "1::2::3",
      "gggg::1",
    ]) {
      expect(isPrivateAddress(address), address).toBe(true);
    }
  });

  it("lets the same forms through when the IPv4 address is public", () => {
    for (const address of ["::ffff:8.8.8.8", "::8.8.8.8", "64:ff9b::8.8.8.8", "64:ff9b::808:808", "2002:808:808::1", "2606:4700:4700::1111", "2001:4860:4860::8888"]) {
      expect(isPrivateAddress(address), address).toBe(false);
    }
  });
});

describe("pinned connections", () => {
  it("answers every lookup with the checked address, in both callback shapes", () => {
    const lookup = pinnedLookup("93.184.216.34", 4);
    const single = vi.fn();
    lookup("rebinding.example", { all: false }, single);
    expect(single).toHaveBeenCalledWith(null, "93.184.216.34", 4);
    const all = vi.fn();
    lookup("rebinding.example", { all: true }, all);
    expect(all).toHaveBeenCalledWith(null, [{ address: "93.184.216.34", family: 4 }]);
    const bare = vi.fn();
    lookup("rebinding.example", undefined, bare);
    expect(bare).toHaveBeenCalledWith(null, "93.184.216.34", 4);
  });

  it("still checks every redirect before following it", async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 302, headers: { location: "http://[::ffff:169.254.169.254]/latest/meta-data/" } }));
    await expect(safeFetch("https://8.8.8.8/start", { maxBytes: 1000, fetchImpl })).rejects.toBeInstanceOf(FetchBlockedError);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const nat64 = vi.fn(async () => new Response(null, { status: 302, headers: { location: "http://[64:ff9b::a9fe:a9fe]/" } }));
    await expect(safeFetch("https://8.8.8.8/start", { maxBytes: 1000, fetchImpl: nat64 })).rejects.toBeInstanceOf(FetchBlockedError);
  });
});

describe("secret box tag length", () => {
  beforeAll(() => {
    process.env.CREDENTIALS_KEY = randomBytes(32).toString("base64");
  });

  it("still opens values sealed the way they were before", () => {
    // The earlier code: AES-256-GCM, 12 byte IV, default (16 byte) tag, no extra data.
    const key = Buffer.from(process.env.CREDENTIALS_KEY!, "base64");
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    const data = Buffer.concat([cipher.update("older-portal-password", "utf8"), cipher.final()]);
    const boxed = ["v1", iv.toString("base64"), cipher.getAuthTag().toString("base64"), data.toString("base64")].join(".");
    expect(decryptSecret(boxed)).toBe("older-portal-password");
  });

  it("writes a 16 byte tag and refuses a shortened one", () => {
    const parts = encryptSecret("secret").split(".");
    expect(Buffer.from(parts[2], "base64").length).toBe(16);
    for (const length of [4, 8, 12, 15]) {
      const short = [...parts];
      short[2] = Buffer.from(parts[2], "base64").subarray(0, length).toString("base64");
      expect(() => decryptSecret(short.join(".")), String(length)).toThrow(/Unrecognised secret format/);
    }
    const longIv = [...parts];
    longIv[1] = randomBytes(16).toString("base64");
    expect(() => decryptSecret(longIv.join("."))).toThrow(/Unrecognised secret format/);
  });
});

describe("cron secret", () => {
  const original = process.env.CRON_SECRET;
  afterEach(() => {
    if (original === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = original;
  });

  it("compares the whole value, whatever its length", () => {
    expect(sameSecret("abc", "abc")).toBe(true);
    expect(sameSecret("abd", "abc")).toBe(false);
    expect(sameSecret("ab", "abc")).toBe(false);
    expect(sameSecret("abcd", "abc")).toBe(false);
    expect(sameSecret(null, "abc")).toBe(false);
  });

  it("lets a job run only with the right bearer token, and never with no secret set", () => {
    process.env.CRON_SECRET = "test-cron-secret";
    const call = (authorization?: string) => new Request("https://app.example.com/api/cron/mail", { headers: authorization ? { authorization } : {} });
    expect(cronAuthorised(call("Bearer test-cron-secret"))).toBe(true);
    expect(cronAuthorised(call("Bearer test-cron-secreT"))).toBe(false);
    expect(cronAuthorised(call())).toBe(false);
    delete process.env.CRON_SECRET;
    expect(cronAuthorised(call("Bearer "))).toBe(false);
    expect(cronAuthorised(call("Bearer undefined"))).toBe(false);
  });
});

describe("the app's own address for links", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("comes from configuration, never the request", () => {
    vi.stubEnv("BETTER_AUTH_URL", "https://app.example.com/");
    expect(configuredOrigin()).toBe("https://app.example.com");
    vi.stubEnv("BETTER_AUTH_URL", "");
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_ROOT_DOMAIN", "example.com");
    expect(configuredOrigin()).toBe("https://app.example.com");
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("VERCEL_URL", "preview-abc.vercel.app");
    expect(configuredOrigin()).toBe("https://preview-abc.vercel.app");
  });
});
