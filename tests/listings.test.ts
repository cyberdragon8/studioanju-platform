import { describe, expect, it } from "vitest";
import type { StagedListingItem } from "@/lib/db/schema/listings";
import { roomKindOf, suggestRoom } from "@/lib/listings/rooms";
import { applySuggestion, domainListingId, importSummaryText, initialTag, listingFacts, listingSite, planImport, roomFromCaption } from "@/lib/listings/tags";

const rooms = [
  { id: "r-kitchen", name: "Kitchen" },
  { id: "r-living", name: "Living Room" },
  { id: "r-main", name: "Main Bedroom" },
  { id: "r-bed2", name: "Bedroom 2" },
  { id: "r-bed3", name: "Bedroom 3" },
  { id: "r-bath", name: "Main Bathroom" },
  { id: "r-laundry", name: "Laundry" },
  { id: "r-alfresco", name: "Alfresco" },
];

const item = (over: Partial<StagedListingItem> = {}): StagedListingItem => ({ key: "k1", pathname: "studios/s/projects/p/listing/a.jpg", contentType: "image/jpeg", sizeBytes: 1000, tag: "interior", suggested: false, roomId: null, roomLabel: null, caption: null, ...over });

describe("room suggestions", () => {
  it("reads the kind of room from listing words", () => {
    expect(roomKindOf("Master Suite")).toBe("main_bedroom");
    expect(roomKindOf("Parents' retreat with walk-in robe")).toBe("main_bedroom");
    expect(roomKindOf("Master bathroom")).toBe("bathroom");
    expect(roomKindOf("Ensuite")).toBe("ensuite");
    expect(roomKindOf("Open plan lounge")).toBe("living");
    expect(roomKindOf("Alfresco entertaining")).toBe("outdoor");
    expect(roomKindOf("Butler's pantry")).toBe("butlers_pantry");
    expect(roomKindOf("Kids' bedroom")).toBe("kids_bedroom");
    expect(roomKindOf("A sunny spot")).toBeNull();
    expect(roomKindOf("")).toBeNull();
  });

  it("matches an exact room name first, ignoring case", () => {
    expect(suggestRoom("kitchen", rooms)).toBe("r-kitchen");
    expect(suggestRoom("BEDROOM 3", rooms)).toBe("r-bed3");
  });

  it("matches a room of the same kind, and the same number when there is one", () => {
    expect(suggestRoom("lounge", rooms)).toBe("r-living");
    expect(suggestRoom("master bedroom", rooms)).toBe("r-main");
    expect(suggestRoom("second bedroom", rooms)).toBe("r-bed2");
    expect(suggestRoom("bedroom three", rooms)).toBe("r-bed3");
    expect(suggestRoom("guest room", rooms)).toBe("r-bed2");
    expect(suggestRoom("deck", rooms)).toBe("r-alfresco");
  });

  it("falls back to a close kind of room", () => {
    expect(suggestRoom("ensuite", rooms)).toBe("r-bath");
    expect(suggestRoom("family room", rooms)).toBe("r-living");
    expect(suggestRoom("dining", rooms)).toBe("r-kitchen");
    expect(suggestRoom("kids bedroom", rooms)).toBe("r-bed2");
  });

  it("suggests nothing when no room fits", () => {
    expect(suggestRoom("garage", rooms)).toBeNull();
    expect(suggestRoom("study", rooms)).toBeNull();
    expect(suggestRoom("kitchen", [])).toBeNull();
    expect(suggestRoom(null, rooms)).toBeNull();
  });
});

describe("listing tags", () => {
  it("starts PDFs and floor plan files as floor plans, outside words as exterior, and the rest as interior", () => {
    expect(initialTag({ contentType: "application/pdf" })).toBe("floor_plan");
    expect(initialTag({ contentType: "image/png", name: "12 Example St floor_plan.png" })).toBe("floor_plan");
    expect(initialTag({ contentType: "image/jpeg", floorPlan: true })).toBe("floor_plan");
    expect(initialTag({ contentType: "image/jpeg", caption: "Street frontage" })).toBe("exterior");
    expect(initialTag({ contentType: "image/jpeg", caption: "Open plan living" })).toBe("interior");
    expect(initialTag({ contentType: "image/jpeg", name: "IMG_2041.jpg" })).toBe("interior");
  });

  it("takes a room from a caption before anything is looked at", () => {
    expect(roomFromCaption(item({ caption: "Kitchen" }), rooms)).toMatchObject({ roomId: "r-kitchen", roomLabel: "Kitchen" });
    expect(roomFromCaption(item({ caption: "Morning light" }), rooms).roomId).toBeNull();
    expect(roomFromCaption(item({ tag: "exterior", caption: "Kitchen" }), rooms).roomId).toBeNull();
  });

  it("applies what was seen, keeping a PDF a floor plan and a room only for interiors", () => {
    expect(applySuggestion(item(), { tag: "interior", roomLabel: "Main Bedroom" }, rooms)).toMatchObject({ tag: "interior", roomId: "r-main", roomLabel: "Main Bedroom", suggested: true });
    expect(applySuggestion(item({ roomId: "r-kitchen" }), { tag: "exterior", roomLabel: "kitchen" }, rooms)).toMatchObject({ tag: "exterior", roomId: null, roomLabel: null });
    expect(applySuggestion(item({ contentType: "application/pdf", tag: "floor_plan" }), { tag: "interior", roomLabel: "Kitchen" }, rooms)).toMatchObject({ tag: "floor_plan", suggested: true });
    expect(applySuggestion(item(), { tag: "interior", roomLabel: "Wine cellar" }, rooms)).toMatchObject({ roomId: null, roomLabel: "Wine cellar" });
  });

  it("plans an import: chosen photos kept, floor plans named, the rest thrown away", () => {
    const items = [item({ key: "a" }), item({ key: "b", tag: "exterior" }), item({ key: "c", contentType: "application/pdf", tag: "floor_plan" }), item({ key: "d" }), item({ key: "e", contentType: "image/png" })];
    const plan = planImport(
      items,
      [
        { key: "a", tag: "interior", roomId: "r-kitchen", inspiration: true },
        { key: "b", tag: "exterior", roomId: "r-kitchen", inspiration: false },
        // A PDF is a floor plan whatever tag is sent.
        { key: "c", tag: "interior", roomId: null, inspiration: true },
        { key: "e", tag: "floor_plan", roomId: null, inspiration: false },
        // Not in this listing.
        { key: "zzz", tag: "interior", roomId: null, inspiration: false },
      ],
      new Set(rooms.map((r) => r.id)),
    );
    expect(plan.photos.map((p) => [p.item.key, p.tag, p.roomId, p.inspiration])).toEqual([
      ["a", "interior", "r-kitchen", true],
      ["b", "exterior", null, false],
    ]);
    expect(plan.floorPlans.map((f) => [f.item.key, f.name])).toEqual([
      ["c", "Floor Plan 1"],
      ["e", "Floor Plan 2"],
    ]);
    expect(plan.discard.map((d) => d.key)).toEqual(["d"]);
  });

  it("drops a room that is not in the project and names a single floor plan plainly", () => {
    const plan = planImport([item({ key: "a" }), item({ key: "b", tag: "floor_plan" })], [{ key: "a", tag: "interior", roomId: "someone-elses-room", inspiration: false }, { key: "b", tag: "floor_plan", roomId: null, inspiration: false }], new Set(["r-kitchen"]));
    expect(plan.photos[0].roomId).toBeNull();
    expect(plan.floorPlans[0].name).toBe("Floor Plan");
  });

  it("says what was imported in one line", () => {
    expect(importSummaryText({ photos: 24, floorPlans: 1 })).toBe("24 photos added to Site Photos, 1 floor plan sent to Plans");
    expect(importSummaryText({ photos: 1, floorPlans: 0, inspiration: 2 })).toBe("1 photo added to Site Photos, 2 photos also saved to Inspiration");
    expect(importSummaryText({ photos: 0, floorPlans: 2 })).toBe("2 floor plans sent to Plans");
    expect(importSummaryText({ photos: 0, floorPlans: 0 })).toBe("Nothing was imported");
  });

  it("describes the home in a short line", () => {
    expect(listingFacts({ bedrooms: 4, bathrooms: 2, carSpaces: 2, landSizeM2: 1250 })).toBe("4 bed, 2 bath, 2 car, 1,250 m² land");
    expect(listingFacts({ bedrooms: 3 })).toBe("3 bed");
    expect(listingFacts({})).toBe("");
  });

  it("knows the two listing sites and reads Domain's listing id", () => {
    expect(listingSite("https://www.realestate.com.au/property-house-nsw-exampleton-123456789")).toBe("realestate");
    expect(listingSite("https://www.domain.com.au/12-sample-street-exampleton-nsw-2000-2019876543")).toBe("domain");
    expect(listingSite("https://notdomain.com.au/x")).toBeNull();
    expect(listingSite("not a link")).toBeNull();
    expect(domainListingId("https://www.domain.com.au/12-sample-street-exampleton-nsw-2000-2019876543")).toBe("2019876543");
    expect(domainListingId("https://www.domain.com.au/12-sample-street-exampleton-nsw-2000-2019876543/?topspot=1")).toBe("2019876543");
    expect(domainListingId("https://www.domain.com.au/sale/exampleton-nsw-2000/")).toBeNull();
    expect(domainListingId("https://www.realestate.com.au/property-house-nsw-exampleton-2019876543")).toBeNull();
  });
});
