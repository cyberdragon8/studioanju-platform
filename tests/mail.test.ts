import { describe, expect, it } from "vitest";
import { parseInboundAddress, parseMailbox, parseMailboxList, parseMessageIds, projectAddress, studioInboxAddress, threadAddress, cleanDomain } from "@/lib/mail/address";
import { classifyIntent, mentionedDate, mentionedLeadTime, mockAnalysis, mockDraftReply, mockSuggestProject, mockThreadSummary, noDashes } from "@/lib/mail/ai-mock";
import { baseSubject, cleanPrefix, codeFromSubject, defaultPrefix, formatProjectCode, isProjectCode, redactPrivateLinks, tagSubject } from "@/lib/mail/codes";
import { parentZone, relativeHost, requiredRecords } from "@/lib/mail/dns";
import { isForwardSubject, parseForwarded, parseLooseDate } from "@/lib/mail/forwarded";
import { nextDeliveryStatus } from "@/lib/mail/labels";
import { fieldParts, fillFields, findFields, unfilledFields } from "@/lib/mail/merge";
import { routeInbound, type RouteLookups } from "@/lib/mail/routing";
import { emailFrameDocument, hasRemoteImages, htmlToText, isTrackingPixel, safeHref, sanitizeEmailHtml, textToHtml } from "@/lib/mail/sanitize";
import { chooseSignature, renderSignature } from "@/lib/mail/signature";
import { builtInTemplates } from "@/lib/mail/templates";

const token = "a1b2c3d4e5f6a7b8c9d0e1f2";

describe("project codes", () => {
  it("takes the studio name's initials as the prefix", () => {
    expect(defaultPrefix("Anju Designs")).toBe("AD");
    expect(defaultPrefix("Harbour & Hearth Interiors")).toBe("HHI");
    expect(defaultPrefix("Willow")).toBe("WI");
    expect(defaultPrefix("")).toBe("PR");
  });

  it("formats codes with at least four digits", () => {
    expect(formatProjectCode("AD", 42)).toBe("AD-0042");
    expect(formatProjectCode("AD", 1)).toBe("AD-0001");
    expect(formatProjectCode("HHI", 12345)).toBe("HHI-12345");
    expect(isProjectCode("AD-0042")).toBe(true);
    expect(isProjectCode("ad-0042")).toBe(false);
    expect(isProjectCode("AD-42")).toBe(false);
  });

  it("accepts only letters as a prefix", () => {
    expect(cleanPrefix(" ad ")).toBe("AD");
    expect(cleanPrefix("A1")).toBeNull();
    expect(cleanPrefix("TOOLONG")).toBeNull();
  });

  it("tags a subject once and reads the tag back", () => {
    expect(tagSubject("Stock Check: Coastal Home", "AD-0042")).toBe("Stock Check: Coastal Home [AD-0042]");
    expect(tagSubject("Re: Stock Check [AD-0042]", "AD-0042")).toBe("Re: Stock Check [AD-0042]");
    expect(tagSubject("Hello", null)).toBe("Hello");
    expect(codeFromSubject("RE: Fwd: Quote [ad-0042]")).toBe("AD-0042");
    expect(codeFromSubject("No tag here")).toBeNull();
    expect(baseSubject("RE: Fwd: Re: Quote for sofa [AD-0042]")).toBe("Quote for sofa");
    expect(baseSubject("")).toBe("(No Subject)");
  });

  it("takes private links out of logged copies", () => {
    expect(redactPrivateLinks("Sign here:\nhttps://app.example.com/sign/AbCdEfGhIjKlMnOpQrStUvWx12\nThanks")).toBe("Sign here:\n[private link removed]\nThanks");
    expect(redactPrivateLinks("Sign in at https://app.example.com/sign-in")).toBe("Sign in at https://app.example.com/sign-in");
    expect(redactPrivateLinks("https://app.example.com/messages?project=3f2a1b4c-1d2e-4f50-8a9b-0c1d2e3f4a5b")).toBe("https://app.example.com/messages?project=3f2a1b4c-1d2e-4f50-8a9b-0c1d2e3f4a5b");
  });
});

describe("addresses", () => {
  it("reads names and addresses", () => {
    expect(parseMailbox("Jordan Lee <Jordan@Example.com>")).toEqual({ name: "Jordan Lee", email: "jordan@example.com" });
    expect(parseMailbox('"Lee, Jordan" <jordan@example.com>')).toEqual({ name: "Lee, Jordan", email: "jordan@example.com" });
    expect(parseMailbox("jordan@example.com")).toEqual({ name: null, email: "jordan@example.com" });
    expect(parseMailbox("not an address")).toBeNull();
    expect(parseMailboxList('"Lee, Jordan" <jordan@example.com>; sam@example.com, jordan@example.com').map((b) => b.email)).toEqual(["jordan@example.com", "sam@example.com"]);
    expect(cleanDomain("https://Reply.Studio.com.au/")).toBe("reply.studio.com.au");
    expect(cleanDomain("not a domain")).toBeNull();
  });

  it("builds the studio's addresses", () => {
    const own = { domain: "reply.studio.com.au", shared: false, slug: "harbour" };
    const shared = { domain: "mail.studioanju.com.au", shared: true, slug: "harbour" };
    expect(threadAddress(own, "AD-0042", token)).toBe(`ad-0042.${token}@reply.studio.com.au`);
    expect(threadAddress(own, null, token)).toBe(`mail.${token}@reply.studio.com.au`);
    expect(projectAddress(own, "AD-0042")).toBe("ad-0042@reply.studio.com.au");
    expect(projectAddress(shared, "AD-0042")).toBe("harbour.ad-0042@mail.studioanju.com.au");
    expect(studioInboxAddress(own)).toBe("inbox@reply.studio.com.au");
    expect(studioInboxAddress(shared)).toBe("harbour@mail.studioanju.com.au");
  });

  it("works out what an inbound address points at", () => {
    const domains = { shared: "mail.studioanju.com.au", own: ["reply.studio.com.au"] };
    expect(parseInboundAddress(`AD-0042.${token.toUpperCase()}@reply.studio.com.au`, domains)).toMatchObject({ kind: "thread", token });
    expect(parseInboundAddress(`Orders <orders+${token}@mail.studioanju.com.au>`, domains)).toMatchObject({ kind: "legacy", token });
    expect(parseInboundAddress("ad-0042@reply.studio.com.au", domains)).toMatchObject({ kind: "project", code: "AD-0042", slug: null });
    expect(parseInboundAddress("harbour.ad-0042@mail.studioanju.com.au", domains)).toMatchObject({ kind: "project", code: "AD-0042", slug: "harbour" });
    expect(parseInboundAddress("inbox@reply.studio.com.au", domains)).toMatchObject({ kind: "studio", slug: null });
    expect(parseInboundAddress("projects@reply.studio.com.au", domains)).toMatchObject({ kind: "studio", slug: null });
    expect(parseInboundAddress("harbour@mail.studioanju.com.au", domains)).toMatchObject({ kind: "studio", slug: "harbour" });
    expect(parseInboundAddress("someone@elsewhere.com", domains)).toBeNull();
  });

  it("reads message id lists", () => {
    expect(parseMessageIds("<a@x.com> <b@y.com>\r\n <a@x.com>")).toEqual(["a@x.com", "b@y.com"]);
    expect(parseMessageIds("bare@id.com")).toEqual(["bare@id.com"]);
    expect(parseMessageIds(null)).toEqual([]);
  });
});

describe("inbound routing order", () => {
  const studio = "studio-1";
  const lookups = (over: Partial<RouteLookups> = {}): RouteLookups => ({
    threadByToken: async (t) => (t === token ? { id: "thread-token", studioId: studio } : null),
    supplierRequestByToken: async () => null,
    studioByDomain: async (d) => (d === "reply.studio.com.au" ? studio : null),
    studioBySlug: async (s) => (s === "harbour" ? studio : null),
    threadByMessageIds: async (ids) => (ids.includes("sent-1@reply.studio.com.au") ? { id: "thread-headers", studioId: studio } : null),
    projectByCode: async (_s, code) => (code === "AD-0042" ? "project-42" : code === "AD-0007" ? "project-7" : null),
    projectsForSender: async (_s, email) => (email === "client@example.com" ? ["project-9"] : email === "busy@example.com" ? ["project-1", "project-2"] : []),
    ...over,
  });
  const domains = { shared: "mail.studioanju.com.au", own: ["reply.studio.com.au"] };
  const base = { from: "Client <client@example.com>", to: ["inbox@reply.studio.com.au"], cc: [], subject: "Hello [AD-0042]", inReplyTo: "<sent-1@reply.studio.com.au>" };

  it("prefers a thread token over everything else", async () => {
    expect(await routeInbound({ ...base, to: [`ad-0042.${token}@reply.studio.com.au`] }, domains, lookups())).toMatchObject({ via: "token", threadId: "thread-token" });
    expect(await routeInbound({ ...base, to: ["x@y.com"], cc: [`mail.${token}@mail.studioanju.com.au`] }, domains, lookups())).toMatchObject({ via: "token", threadId: "thread-token" });
  });

  it("files replies to an older supplier request address", async () => {
    const legacy = await routeInbound({ ...base, to: [`orders+${"f".repeat(24)}@mail.studioanju.com.au`] }, domains, lookups({ supplierRequestByToken: async () => ({ id: "request-1", studioId: studio }) }));
    expect(legacy).toMatchObject({ via: "legacy", supplierRequestId: "request-1" });
  });

  it("then uses In-Reply-To and References", async () => {
    expect(await routeInbound(base, domains, lookups())).toMatchObject({ via: "headers", threadId: "thread-headers" });
    expect(await routeInbound({ ...base, inReplyTo: null, references: "<other@x> <sent-1@reply.studio.com.au>" }, domains, lookups())).toMatchObject({ via: "headers" });
  });

  it("then a project address, then the code in the subject", async () => {
    expect(await routeInbound({ ...base, inReplyTo: null, to: ["ad-0007@reply.studio.com.au"] }, domains, lookups())).toMatchObject({ via: "project_address", projectId: "project-7", viaStudioAddress: true });
    expect(await routeInbound({ ...base, inReplyTo: null }, domains, lookups())).toMatchObject({ via: "subject", projectId: "project-42" });
  });

  it("then a sender known on exactly one active project", async () => {
    expect(await routeInbound({ ...base, inReplyTo: null, subject: "Hello", senderVerified: true }, domains, lookups())).toMatchObject({ via: "sender", projectId: "project-9" });
    expect(await routeInbound({ ...base, inReplyTo: null, subject: "Hello", from: "busy@example.com" }, domains, lookups())).toMatchObject({ via: "sorting" });
  });

  it("otherwise needs sorting, and ignores mail no studio can be found for", async () => {
    expect(await routeInbound({ ...base, inReplyTo: null, subject: "Hello", from: "stranger@example.com" }, domains, lookups())).toEqual({ studioId: studio, via: "sorting", viaStudioAddress: true });
    expect(await routeInbound({ ...base, inReplyTo: null, to: [`orders+${"a".repeat(24)}@mail.studioanju.com.au`] }, domains, lookups())).toEqual({ ignored: true });
    expect(await routeInbound({ ...base, inReplyTo: null, to: ["nobody@mail.studioanju.com.au"] }, domains, lookups())).toEqual({ ignored: true });
  });
});

describe("merge fields", () => {
  it("fills known fields and lists what is left", () => {
    const result = fillFields("Hi {client.firstName}, invoice {invoice.number} for {project.name}. {colour.choice}", { "client.firstName": "Mia", "project.name": "Coastal Home" });
    expect(result.text).toBe("Hi Mia, invoice {invoice.number} for Coastal Home. {colour.choice}");
    expect(result.missing).toEqual(["invoice.number"]);
    expect(result.unknown).toEqual(["colour.choice"]);
    expect(findFields("{a.b} {a.b} { c.d }")).toEqual(["a.b", "c.d"]);
    expect(unfilledFields("Subject {x.y}", "Body {x.y} {z}")).toEqual(["x.y", "z"]);
    expect(fieldParts("Hi {a.b}!")).toEqual([
      { text: "Hi ", field: false },
      { text: "{a.b}", field: true },
      { text: "!", field: false },
    ]);
  });

  it("gives every built-in template a name, subject and body without dashes", () => {
    for (const t of builtInTemplates) {
      expect(t.subject.length, t.key).toBeGreaterThan(3);
      expect(/[\u2013\u2014]/.test(`${t.name}${t.subject}${t.body}`), t.key).toBe(false);
      expect(t.body.trim().endsWith(","), t.key).toBe(true);
    }
    expect(new Set(builtInTemplates.map((t) => t.key)).size).toBe(builtInTemplates.length);
  });
});

describe("forwarded email", () => {
  it("reads a Gmail forward", () => {
    const text = "Logging this one.\n\n---------- Forwarded message ---------\nFrom: Mia Harper <mia@example.com>\nDate: Mon, 4 Jan 2027 at 9:12 AM\nSubject: Sofa colour\nTo: Dana <dana@studio.com.au>\n\nHi Dana,\n\nWe love the green.\n";
    const f = parseForwarded(text)!;
    expect(f.from).toEqual({ name: "Mia Harper", email: "mia@example.com" });
    expect(f.date?.toISOString()).toBe("2027-01-03T23:12:00.000Z");
    expect(f.subject).toBe("Sofa colour");
    expect(f.body).toBe("Hi Dana,\n\nWe love the green.");
    expect(f.note).toBe("Logging this one.");
  });

  it("reads Outlook and Apple Mail forwards", () => {
    const outlook = "________________________________\nFrom: Jordan Lee <jordan@supplier.example>\nSent: Monday, 4 January 2027 2:30 PM\nTo: Dana\nSubject: RE: Order\n\nAll in stock.";
    expect(parseForwarded(outlook)).toMatchObject({ from: { email: "jordan@supplier.example" }, subject: "RE: Order", body: "All in stock." });
    expect(parseForwarded(outlook)!.date?.toISOString()).toBe("2027-01-04T04:30:00.000Z");
    const apple = "Begin forwarded message:\n\n> From: Sam Ng <sam@builder.example>\n> Subject: Site access\n> Date: 5 January 2027 at 7:05:00 am AEDT\n> To: Dana\n> \n> Gate code is 1234.";
    expect(parseForwarded(apple)).toMatchObject({ from: { name: "Sam Ng", email: "sam@builder.example" }, body: "Gate code is 1234." });
    expect(parseForwarded(apple)!.date?.toISOString()).toBe("2027-01-04T20:05:00.000Z");
  });

  it("leaves ordinary mail alone", () => {
    expect(parseForwarded("Hi Dana,\n\nSee you Tuesday.")).toBeNull();
    expect(isForwardSubject("Fwd: Sofa")).toBe(true);
    expect(isForwardSubject("Re: Sofa")).toBe(false);
    expect(parseLooseDate("Jan 4, 2027, 9:12 PM")?.toISOString()).toBe("2027-01-04T11:12:00.000Z");
    expect(parseLooseDate("nonsense")).toBeNull();
  });
});

describe("html sanitising", () => {
  it("keeps safe formatting and removes everything that could run or report back", () => {
    const dirty = `<html><head><style>body{}</style><script>alert(1)</script></head><body onload="x()">
      <p style="color:red;position:fixed;background:url(javascript:alert(1))" onclick="steal()">Hello <b>there</b></p>
      <a href="javascript:alert(1)">bad</a> <a href="&#106;avascript:alert(1)">sneaky</a> <a href="https://example.com/page">good</a>
      <img src="https://tracker.example/open?id=1" width="1" height="1">
      <img src="https://cdn.example/photo.jpg" width="400" alt="Sofa">
      <img src="https://example.com/x.gif" style="display:none">
      <iframe src="https://evil.example"></iframe><form><input name="pw"></form><svg><script>bad()</script></svg>
      <!-- a comment --><table><tr><td colspan="2">Cell</td></tr></table></body></html>`;
    const clean = sanitizeEmailHtml(dirty);
    for (const bad of ["<script", "alert", "onclick", "onload", "position", "url(", "<iframe", "<form", "<input", "<svg", "<style", "comment", "tracker.example", "display:none", "display: none"]) expect(clean, bad).not.toContain(bad);
    expect(clean).toContain('<p style="color: red">Hello <b>there</b></p>');
    expect(clean).toContain('<a href="https://example.com/page" target="_blank" rel="noopener noreferrer nofollow">good</a>');
    expect(clean).toContain("<a>bad</a>");
    expect(clean).toContain('src="https://cdn.example/photo.jpg"');
    expect(clean).toContain('<td colspan="2">Cell</td>');
    expect(safeHref(" java\nscript:alert(1)")).toBeNull();
    expect(safeHref("mailto:a@b.com")).toBe("mailto:a@b.com");
  });

  it("finds tracking pixels by size, by hiding and by known trackers", () => {
    expect(isTrackingPixel([{ name: "src", value: "https://x.example/a.png" }, { name: "width", value: "1" }, { name: "height", value: "1" }])).toBe(true);
    expect(isTrackingPixel([{ name: "src", value: "https://x.example/a.png" }, { name: "style", value: "width:0px;height:0px" }])).toBe(true);
    expect(isTrackingPixel([{ name: "src", value: "https://list-manage.com/track/open.php?u=1" }])).toBe(true);
    expect(isTrackingPixel([{ name: "src", value: "https://cdn.example/sofa.jpg" }, { name: "width", value: "600" }])).toBe(false);
  });

  it("balances tags and escapes stray brackets", () => {
    expect(sanitizeEmailHtml("<div><p>One<b>two</div> 3 < 4")).toBe("<div><p>One<b>two</b></p></div> 3 &lt; 4");
  });

  it("blocks remote pictures in the reading frame until asked", () => {
    const clean = sanitizeEmailHtml('<p>Hi</p><img src="https://cdn.example/a.jpg">');
    expect(hasRemoteImages(clean)).toBe(true);
    const blocked = emailFrameDocument(clean, { showImages: false });
    expect(blocked).toContain('data-blocked-src="https://cdn.example/a.jpg"');
    expect(blocked).toContain("img-src data: cid:;");
    expect(blocked).not.toMatch(/\ssrc="https:\/\/cdn/);
    const shown = emailFrameDocument(clean, { showImages: true });
    expect(shown).toContain('src="https://cdn.example/a.jpg"');
    expect(shown).toContain("img-src data: cid: https: http:");
  });

  it("converts between text and html", () => {
    expect(htmlToText("<p>Hello&nbsp;there</p><p>Second &amp; last</p>")).toBe("Hello there\nSecond & last");
    expect(textToHtml("Hi <you>\n\nSee https://example.com/a.")).toBe('<p style="margin:0 0 14px">Hi &lt;you&gt;</p><p style="margin:0 0 14px">See <a href="https://example.com/a" class="sa-ink" style="color:#1a1714">https://example.com/a</a>.</p>');
  });
});

describe("signatures", () => {
  it("renders text and html and picks the right one", () => {
    const sig = renderSignature({ name: "Dana Reid", title: "Senior Designer", phone: "07 0000 0000", extra: "Studio hours 9 to 5", showLogo: true }, { name: "Harbour Interiors", logoUrl: "https://example.com/logo.png" });
    expect(sig.text).toBe("Dana Reid\nSenior Designer\nHarbour Interiors\n07 0000 0000\n\nStudio hours 9 to 5");
    expect(sig.html).toContain("<strong");
    expect(sig.html).toContain('src="https://example.com/logo.png"');
    const list = [
      { userId: null, name: "Studio", title: "Interior Design", phone: null },
      { userId: "u2", name: "Sam", title: null, phone: null },
    ];
    expect(chooseSignature(list, { id: "u2", name: "Sam Ng" }).name).toBe("Sam");
    expect(chooseSignature(list, { id: "u1", name: "Dana Reid" })).toMatchObject({ name: "Dana Reid", title: "Interior Design" });
    expect(chooseSignature([], { id: "u1", name: "Dana Reid" })).toMatchObject({ name: "Dana Reid" });
  });
});

describe("AI stand ins", () => {
  it("reads intent", () => {
    expect(classifyIntent("Re: Order", "The armchair is on back order, about 6 weeks.")).toBe("delivery_update");
    expect(classifyIntent("Invoice", "Please find our invoice attached")).toBe("invoice");
    expect(classifyIntent("Sofa", "The sofa arrived damaged.")).toBe("complaint");
    expect(classifyIntent("Concepts", "We love it, happy to proceed")).toBe("approval");
    expect(classifyIntent("Quick one", "Can we move the meeting?")).toBe("question");
    expect(mentionedDate("Delivery on the 20th of March")).toBe("20 Mar");
    expect(mentionedDate("ETA 3/4")).toBe("3 Apr");
    expect(mentionedLeadTime("about 4 to 6 weeks")).toBe("4 to 6 weeks");
  });

  it("drafts a short reply with a greeting, a sign off and no dashes", () => {
    const draft = mockDraftReply({ senderName: "Jordan Lee", kind: "supplier", intent: "delivery_update", projectName: "Coastal Home" });
    expect(draft.body.startsWith("Hi Jordan,\n\n")).toBe(true);
    expect(draft.body.endsWith("Kind regards,")).toBe(true);
    expect(/[\u2013\u2014]/.test(draft.body)).toBe(false);
    expect(mockDraftReply({ senderName: null, kind: "client", intent: "other", projectName: null }).body.startsWith("Hello,")).toBe(true);
  });

  it("suggests safe actions from what the email says", () => {
    const analysis = mockAnalysis({ subject: "Re: Order", text: "The Linen Armchair is on back order, about 6 weeks. Delivery now 20 March.", kind: "supplier", lines: [{ id: "line-1", productName: "Linen Armchair", status: "ordered" }], hasOrder: true });
    expect(analysis.intent).toBe("delivery_update");
    expect(analysis.actions.map((a) => a.kind)).toEqual(["mark_backordered", "delivery_date", "follow_up"]);
    expect(analysis.actions[0]).toMatchObject({ lineId: "line-1", note: "Back order, about 6 weeks" });
    expect(analysis.summary).toContain("The supplier wrote about Re: Order.");
  });

  it("summarises a thread and suggests a project", () => {
    expect(mockThreadSummary({ subject: "Sofa", messages: [{ direction: "out", fromName: "Dana", text: "Hi" }, { direction: "in", fromName: "Mia", text: "Love it. Thanks!" }] })).toBe("2 emails with Mia about Sofa. Latest: Love it.");
    const projects = [
      { id: "p1", name: "Paddington Terrace", code: "AD-0001", clientName: "Ava Stone", clientEmail: "ava@example.com", address: "1 Sample Street" },
      { id: "p2", name: "Coastal Home", code: "AD-0002", clientName: "Mia Harper", clientEmail: "mia@example.com", address: null },
    ];
    expect(mockSuggestProject({ subject: "Coastal home cushions", text: "", fromEmail: "x@example.com", fromName: null }, projects)).toMatchObject({ projectId: "p2" });
    expect(mockSuggestProject({ subject: "Hello", text: "", fromEmail: "ava@example.com", fromName: null }, projects)).toMatchObject({ projectId: "p1" });
    expect(mockSuggestProject({ subject: "Hello", text: "", fromEmail: "x@example.com", fromName: null }, projects)).toBeNull();
    expect(noDashes("Thanks \u2014 see you")).toBe("Thanks, see you");
  });
});

describe("delivery and DNS", () => {
  it("never moves a delivery status backwards", () => {
    expect(nextDeliveryStatus("sent", "delivered")).toBe("delivered");
    expect(nextDeliveryStatus("bounced", "delivered")).toBe("bounced");
    expect(nextDeliveryStatus("delivered", "complained")).toBe("complained");
    expect(nextDeliveryStatus(null, "sent")).toBe("sent");
  });

  it("lists the records a studio needs", () => {
    expect(parentZone("reply.studio.com.au")).toBe("studio.com.au");
    expect(parentZone("reply.example.com")).toBe("example.com");
    expect(relativeHost("reply.studio.com.au", "studio.com.au")).toBe("reply");
    const records = requiredRecords({ fromAddress: "projects@studio.com.au", replyDomain: "reply.studio.com.au" });
    expect(records.map((r) => `${r.type} ${r.host}`)).toEqual(["TXT resend._domainkey", "MX send", "TXT send", "TXT _dmarc", "MX reply"]);
    expect(requiredRecords({ fromAddress: null, replyDomain: null })).toEqual([]);
  });
});

describe("typed address lists", () => {
  it("finds the parts that are not addresses", async () => {
    const { invalidAddresses } = await import("@/lib/mail/address");
    expect(invalidAddresses('"Lee, Jordan" <jordan@example.com>, bob, sam@example.com;')).toEqual(["bob"]);
  });
});
