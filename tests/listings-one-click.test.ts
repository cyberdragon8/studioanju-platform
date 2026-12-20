import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { checkImportTicket, fromListingPictureServer, hashImportTicket, looksLikeImportTicket, newImportTicket, TICKET_MINUTES, ticketRefusal } from "@/lib/listings/import-ticket";
import { importedText, importRoute, ONE_CLICK_FEATURE, oneClickPropertyPage } from "@/lib/listings/one-click";
import { reaListingUrl } from "@/lib/listings/test-pages";
import { listingTicketSchema } from "@/lib/validation/listings";
import { importFiles, isImportPage, isImportStart, looksLikeTicket, oneClickFilePath, oneClickRequest, ONE_CLICK_FEATURE as EXTENSION_FEATURE, sentText } from "../extension/lib/one-click.js";

// Import Photos and Floor Plan on The Property: the one time ticket, the API that takes it, the extension's side and
// which way the card's button goes. The database and the signed in clipper are stand-ins. Everyone here is made up.

const STUDIO = "0b8f6c1e-2d3a-4b5c-8d7e-9f0a1b2c3d4e";
const PROJECT = "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
const LISTING = "2d3e4f5a-6b7c-4d8e-9f0a-1b2c3d4e5f6a";
const USER = "user-rowan";

const mocks = vi.hoisted(() => ({
  updateRows: [] as unknown[],
  selectRows: [] as unknown[],
  claim: vi.fn(),
  ticketForListing: vi.fn(),
  getListing: vi.fn(),
  importEverything: vi.fn(),
  createListing: vi.fn(async () => "2d3e4f5a-6b7c-4d8e-9f0a-1b2c3d4e5f6a"),
  linkTicket: vi.fn(async () => {}),
  allowRequest: vi.fn(async () => true),
  getProject: vi.fn(async () => ({ project: { id: "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f" } })),
}));

// A stand-in for the database's query chains: every chain ends with the rows set for it.
const chain = (rows: () => unknown[]) => {
  const node: Record<string, unknown> = {};
  for (const name of ["set", "where", "from", "leftJoin", "orderBy", "values"]) node[name] = () => node;
  node.returning = async () => rows();
  node.limit = async () => rows();
  return node;
};

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ db: { update: () => chain(() => mocks.updateRows), select: () => chain(() => mocks.selectRows), insert: () => chain(() => []), execute: async () => ({ rows: [{ ready: true }] }) } }));
vi.mock("@/lib/clipper/auth", () => ({
  CLIP_LIMIT: { max: 120, windowSeconds: 3600 },
  json: (_request: Request, status: number, body: unknown) => Response.json(body, { status }),
  preflight: () => new Response(null, { status: 204 }),
  authenticateClipper: async () => ({ ctx: { tokenId: "token-1", user: { id: USER, name: "Rowan Example", platformRole: null }, studio: { id: STUDIO, name: "Sample Studio" }, role: "designer", canManageProjects: true } }),
}));
vi.mock("@/lib/db/audit", () => ({ audit: async () => {} }));
vi.mock("@/lib/listings/ready", () => ({ listingsReady: async () => true }));
vi.mock("@/lib/security/rate-limit", () => ({ allowRequest: mocks.allowRequest, clientIp: async () => "203.0.113.7" }));
vi.mock("@/lib/projects/queries", () => ({ getProject: mocks.getProject, listRooms: async () => [] }));
vi.mock("@/lib/listings/store", () => ({ createListing: mocks.createListing, getListing: mocks.getListing }));
vi.mock("@/lib/listings/import", () => ({ importEverything: mocks.importEverything }));

const real = await vi.importActual<typeof import("@/lib/listings/import-tickets")>("@/lib/listings/import-tickets");
vi.mock("@/lib/listings/import-tickets", async (original) => ({ ...(await original<object>()), claimImportTicket: mocks.claim, linkTicketToListing: mocks.linkTicket, ticketForListing: mocks.ticketForListing, importTicketsReady: async () => true }));

const { POST: start } = await import("@/app/api/clipper/listing/route");
const { POST: finish } = await import("@/app/api/clipper/listing/[listingId]/finish/route");

const ticket = newImportTicket().ticket;
const facts = { ticket, url: reaListingUrl, address: "7 Pretend Parade, Exampleton NSW 2999", bedrooms: 4, bathrooms: 2, carSpaces: 2, landSizeM2: 650, files: 4 };
const post = (body: unknown) => start(new Request("https://app.example.test/api/clipper/listing", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } }));
const done = (id = LISTING) => finish(new Request(`https://app.example.test/api/clipper/listing/${id}/finish`, { method: "POST" }), { params: Promise.resolve({ listingId: id }) });

beforeEach(() => {
  mocks.claim.mockImplementation(async () => ({ ok: true, id: "ticket-1", projectId: PROJECT }));
});
afterEach(() => {
  vi.clearAllMocks();
  mocks.updateRows = [];
  mocks.selectRows = [];
  mocks.allowRequest.mockImplementation(async () => true);
});

describe("the one time import ticket", () => {
  it("is 32 random bytes with a prefix, stored only as a hash, and lasts 15 minutes", () => {
    const now = new Date("2026-12-20T01:00:00Z");
    const made = newImportTicket(now);
    expect(looksLikeImportTicket(made.ticket)).toBe(true);
    expect(made.ticket).toMatch(/^sai_[A-Za-z0-9_-]{43}$/);
    expect(made.hash).toBe(hashImportTicket(made.ticket));
    expect(made.hash).not.toContain(made.ticket.slice(4));
    expect(made.expiresAt.getTime() - now.getTime()).toBe(TICKET_MINUTES * 60_000);
    expect(TICKET_MINUTES).toBe(15);
    expect(newImportTicket(now).ticket).not.toBe(made.ticket);
    expect(looksLikeImportTicket("sac_" + made.ticket.slice(4))).toBe(false);
    expect(looksLikeImportTicket(null)).toBe(false);
  });

  it("is good once, within its time, for the person and studio it was made for", () => {
    const now = new Date("2026-12-20T01:00:00Z");
    const row = { studioId: STUDIO, projectId: PROJECT, userId: USER, expiresAt: new Date(now.getTime() + 60_000), usedAt: null };
    const who = { studioId: STUDIO, userId: USER };
    expect(checkImportTicket(row, who, now)).toBe("ok");
    expect(checkImportTicket({ ...row, usedAt: now }, who, now)).toBe("used");
    expect(checkImportTicket({ ...row, expiresAt: now }, who, now)).toBe("expired");
    expect(checkImportTicket(row, { ...who, userId: "someone-else" }, now)).toBe("not_yours");
    expect(checkImportTicket(row, { ...who, studioId: "another-studio" }, now)).toBe("not_yours");
    expect(checkImportTicket(null, who, now)).toBe("missing");
  });

  it("is used up by the first claim, and the second is told it was used", async () => {
    const who = { studioId: STUDIO, userId: USER };
    mocks.updateRows = [{ id: "ticket-1", projectId: PROJECT }];
    expect(await real.claimImportTicket(ticket, who)).toEqual({ ok: true, id: "ticket-1", projectId: PROJECT });
    mocks.updateRows = [];
    mocks.selectRows = [{ studioId: STUDIO, projectId: PROJECT, userId: USER, expiresAt: new Date(Date.now() + 60_000), usedAt: new Date() }];
    expect(await real.claimImportTicket(ticket, who)).toEqual({ ok: false, reason: "used" });
  });

  it("says why a claim was refused: run out of time, someone else's, or never made", async () => {
    const who = { studioId: STUDIO, userId: USER };
    mocks.selectRows = [{ studioId: STUDIO, projectId: PROJECT, userId: USER, expiresAt: new Date(Date.now() - 1000), usedAt: null }];
    expect(await real.claimImportTicket(ticket, who)).toEqual({ ok: false, reason: "expired" });
    mocks.selectRows = [{ studioId: STUDIO, projectId: PROJECT, userId: "someone-else", expiresAt: new Date(Date.now() + 60_000), usedAt: null }];
    expect(await real.claimImportTicket(ticket, who)).toEqual({ ok: false, reason: "not_yours" });
    mocks.selectRows = [];
    expect(await real.claimImportTicket(ticket, who)).toEqual({ ok: false, reason: "missing" });
    // Something that is not a ticket never reaches the database.
    mocks.updateRows = [{ id: "ticket-1", projectId: PROJECT }];
    expect(await real.claimImportTicket("not-a-ticket", who)).toEqual({ ok: false, reason: "missing" });
  });
});

describe("POST /api/clipper/listing with a ticket", () => {
  it("starts the listing in the ticket's project and links the two", async () => {
    const response = await post(facts);
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ listingId: LISTING, oneClick: true, path: `/projects/${PROJECT}/brief` });
    expect(mocks.claim).toHaveBeenCalledWith(ticket, { studioId: STUDIO, userId: USER });
    expect(mocks.createListing).toHaveBeenCalledWith(expect.objectContaining({ studioId: STUDIO, projectId: PROJECT, userId: USER, source: "clipper" }));
    expect(mocks.linkTicket).toHaveBeenCalledWith("ticket-1", LISTING);
  });

  it("refuses a missing, used, expired or someone else's ticket, and starts nothing", async () => {
    for (const reason of ["missing", "used", "expired", "not_yours"] as const) {
      mocks.claim.mockImplementationOnce(async () => ({ ok: false, reason }));
      const response = await post(facts);
      expect(response.status).toBe(ticketRefusal[reason].status);
      expect((await response.json()).error).toBe(ticketRefusal[reason].error);
    }
    expect(mocks.createListing).not.toHaveBeenCalled();
    expect(mocks.linkTicket).not.toHaveBeenCalled();
  });

  it("refuses a page that is not on realestate.com.au", async () => {
    const response = await post({ ...facts, url: "https://www.domain.com.au/12-sample-street-exampleton-nsw-2999-2019876543" });
    expect(response.status).toBe(400);
    expect(mocks.claim).not.toHaveBeenCalled();
  });

  it("stops trying tickets past the limit", async () => {
    mocks.allowRequest.mockImplementationOnce(async () => false);
    const response = await post(facts);
    expect(response.status).toBe(429);
    expect(mocks.claim).not.toHaveBeenCalled();
  });

  it("checks the extension sends exactly what the platform takes", () => {
    const listing = { url: reaListingUrl, address: facts.address, bedrooms: 4, bathrooms: 2, carSpaces: 2, landSizeM2: 650, photos: [{ url: "https://i2.au.reastatic.net/a/image.jpg", caption: "Kitchen" }], floorPlans: [{ url: "https://i2.au.reastatic.net/f/image.jpg", caption: null }] };
    const body = oneClickRequest(listing, ticket, importFiles(listing).length);
    expect(listingTicketSchema.parse(body)).toEqual(body);
    expect(importFiles(listing).map((f: { kind: string }) => f.kind)).toEqual(["photo", "floor_plan"]);
    expect(oneClickFilePath(LISTING, importFiles(listing)[0])).toBe(`/api/clipper/listing/${LISTING}/file?kind=photo&caption=Kitchen&from=${encodeURIComponent("https://i2.au.reastatic.net/a/image.jpg")}`);
  });
});

describe("POST /api/clipper/listing/[listingId]/finish", () => {
  const staged = { id: LISTING, projectId: PROJECT, source: "clipper", status: "staged", items: [{ key: "a" }] };

  it("imports every file of a listing started with a ticket", async () => {
    mocks.getListing.mockResolvedValue(staged);
    mocks.ticketForListing.mockResolvedValue({ id: "ticket-1" });
    mocks.importEverything.mockResolvedValue({ photos: 12, floorPlans: 1, inspiration: 0, planIds: ["plan-1"] });
    const response = await done();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ photos: 12, floorPlans: 1, path: `/projects/${PROJECT}/brief` });
    expect(mocks.importEverything).toHaveBeenCalledWith({ studioId: STUDIO, userId: USER }, staged);
  });

  it("refuses a listing with no ticket, one already imported, or one with nothing in it", async () => {
    mocks.getListing.mockResolvedValue(staged);
    mocks.ticketForListing.mockResolvedValue(null);
    expect((await done()).status).toBe(404);
    mocks.ticketForListing.mockResolvedValue({ id: "ticket-1" });
    mocks.getListing.mockResolvedValue({ ...staged, status: "imported" });
    expect((await done()).status).toBe(409);
    mocks.getListing.mockResolvedValue({ ...staged, items: [] });
    expect((await done()).status).toBe(400);
    expect((await done("not-an-id")).status).toBe(404);
    expect(mocks.importEverything).not.toHaveBeenCalled();
  });
});

describe("the Web Clipper's side of the one click import", () => {
  it("only opens a home's page or a listing on realestate.com.au, and only reads a single listing", () => {
    expect(isImportStart("https://www.realestate.com.au/property/7-pretend-pde-exampleton-nsw-2999/")).toBe(true);
    expect(isImportStart(reaListingUrl)).toBe(true);
    expect(isImportStart("https://www.realestate.com.au/sold/in-exampleton,+nsw+2999/list-1")).toBe(false);
    expect(isImportStart("http://www.realestate.com.au/property/7-pretend-pde-exampleton-nsw-2999/")).toBe(false);
    expect(isImportStart("https://www.example.com/property/7-pretend-pde/")).toBe(false);
    expect(isImportPage(reaListingUrl)).toBe(true);
    expect(isImportPage("https://www.realestate.com.au/property/7-pretend-pde-exampleton-nsw-2999/")).toBe(false);
  });

  it("takes only tickets of the right shape, names the same feature as the app, and counts what it sent", () => {
    expect(looksLikeTicket(ticket)).toBe(true);
    expect(looksLikeTicket("sai_short")).toBe(false);
    expect(EXTENSION_FEATURE).toBe(ONE_CLICK_FEATURE);
    expect(sentText(12, 1)).toBe("12 photos and 1 floor plan");
    expect(sentText(1, 0)).toBe("1 photo");
  });

  it("keeps the ticket out of the listing page: it is never put in the page's address", () => {
    const background = readFileSync("extension/background.js", "utf8");
    expect(background).not.toMatch(/#sa-import|[?&]ticket=/);
    expect(background).toContain("chrome.storage.session");
    // Nothing on the page is clicked or scrolled.
    expect(background).not.toMatch(/\.click\(|scrollTo|scrollIntoView|dispatchEvent/);
  });

  it("takes pictures only from realestate.com.au's own picture server", () => {
    expect(fromListingPictureServer("https://i2.au.reastatic.net/1600x1200-resize,extend/aaaa/image.jpg")).toBe(true);
    expect(fromListingPictureServer("http://i2.au.reastatic.net/a.jpg")).toBe(false);
    expect(fromListingPictureServer("https://reastatic.net.example.com/a.jpg")).toBe(false);
    expect(fromListingPictureServer("https://www.example.com/a.jpg")).toBe(false);
    expect(fromListingPictureServer(null)).toBe(false);
  });
});

describe("Import Photos and Floor Plan on The Property", () => {
  const page = oneClickPropertyPage("7 Pretend Parade, Exampleton NSW 2999");
  const base = { domain: false, clipperReady: true, propertyPage: page, clipper: { connected: true, features: [ONE_CLICK_FEATURE] } };

  it("opens the home's own page, never a search, and only with the full address", () => {
    expect(page).toBe("https://www.realestate.com.au/property/7-pretend-pde-exampleton-nsw-2999/");
    expect(oneClickPropertyPage("Exampleton NSW")).toBeNull();
    expect(oneClickPropertyPage(null)).toBeNull();
  });

  it("goes the right way for each state of the card", () => {
    expect(importRoute({ ...base, domain: true })).toBe("domain");
    expect(importRoute(base)).toBe("clipper");
    expect(importRoute({ ...base, clipper: undefined })).toBe("checking");
    expect(importRoute({ ...base, clipper: null })).toBe("install");
    expect(importRoute({ ...base, clipper: { connected: true } })).toBe("update");
    expect(importRoute({ ...base, clipper: { connected: false, features: [ONE_CLICK_FEATURE] } })).toBe("connect");
    expect(importRoute({ ...base, propertyPage: null })).toBe("address");
    expect(importRoute({ ...base, clipperReady: false })).toBe("off");
  });

  it("says what came in", () => {
    expect(importedText(12, 1)).toBe("12 photos and 1 floor plan imported");
    expect(importedText(1, 0)).toBe("1 photo imported");
    expect(importedText(0, 2)).toBe("2 floor plans imported");
  });

  it("shows the new button and keeps the other ways in, with no dashes", () => {
    const card = readFileSync("components/listings/the-property.tsx", "utf8");
    const button = readFileSync("components/listings/one-click-import.tsx", "utf8");
    expect(button).toContain("Import Photos and Floor Plan");
    expect(button).toContain('data-guide="property.import"');
    expect(button).toContain("/catalogue/clipper");
    expect(card).toContain("Upload Photos and Plans");
    expect(card).toContain("Paste a Domain Link");
    expect(card).not.toContain("Find on realestate.com.au");
    for (const file of ["components/listings/one-click-import.tsx", "components/listings/the-property.tsx", "lib/listings/one-click.ts", "lib/listings/import-ticket.ts", "lib/listings/import-tickets.ts", "lib/listings/import.ts", "extension/lib/one-click.js", "extension/lib/banner.js", "extension/allow.html", "extension/allow.js", "extension/background.js", "app/api/clipper/listing/[listingId]/finish/route.ts"]) expect(/[–—]/.test(readFileSync(file, "utf8")), file).toBe(false);
  });
});

describe("Import a Property Listing on Site Photos and Plans", () => {
  it("leads with the project's address and the one click import, with the link and upload as other ways in", async () => {
    const { leadFrom } = await import("@/lib/listings/one-click");
    expect(leadFrom("7 Pretend Parade, Exampleton NSW 2999", { domain: true, clipperImport: true })).toEqual({ siteAddress: "7 Pretend Parade, Exampleton NSW 2999", domainSearch: true, clipperImport: true, propertyPage: "https://www.realestate.com.au/property/7-pretend-pde-exampleton-nsw-2999/" });
    expect(leadFrom("  ", { domain: true, clipperImport: true })).toEqual({ siteAddress: null, domainSearch: false, clipperImport: true, propertyPage: null });
    expect(leadFrom("Exampleton NSW", { domain: true, clipperImport: false }).domainSearch).toBe(false);
    const card = readFileSync("components/listings/listing-import.tsx", "utf8");
    for (const words of ["Edit Address", "Save Address", "Or Paste a Listing Link", "Or Upload Files", "<OneClickImport"]) expect(card).toContain(words);
    for (const page of ["app/(app)/projects/[projectId]/photos/page.tsx", "components/plans/plan-forms.tsx"]) expect(readFileSync(page, "utf8")).toContain("lead={lead}");
  });
});
