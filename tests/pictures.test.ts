import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import { isPictureSource, kindOf, picturePageHref, pictureImageSrc, PICTURE_SOURCES, SHOPPABLE } from "@/lib/pictures/refs";
import { canSearchPictures, inScope, pictureFilter, type PictureScope } from "@/lib/pictures/scope";
import { rankForPiece, sizeCloseness, wordMatch, type ShopCandidate } from "@/lib/pictures/shop-rank";
import { normalisePicture, parsePicture, pictureTags, pictureText, pieceText, pieceType, shoppablePieces, type PicturePiece, type RawPicture } from "@/lib/pictures/understanding";

const raw: RawPicture = {
  roomType: " Living Room ",
  summary: "A bright living room with a green velvet sofa.",
  styleTags: ["Mid Century", "mid century", "Warm"],
  palette: [
    { hex: "#2F4A3A", name: "Forest Green" },
    { hex: "c8b8a2", name: "warm sand" },
    { hex: "not a colour", name: "bad" },
  ],
  materials: ["Velvet", "Walnut"],
  finishes: ["Oak floorboards"],
  pieces: [
    { type: "sofa", name: "Three Seater Sofa", colour: "Forest Green", material: "Velvet", description: "Curved back on tapered walnut legs.", widthMm: 2200, depthMm: 900, heightMm: 780, position: "centre" },
    { type: "Coffee Table", name: "round coffee table", colour: "walnut", material: "walnut", description: "Round top.", widthMm: 10, depthMm: 900, heightMm: null, position: "front" },
    { type: "lava lamp", name: "lava lamp", colour: "red", material: "glass", description: "Odd.", widthMm: null, depthMm: null, heightMm: null, position: "corner" },
    { type: "sofa", name: "  ", colour: "", material: "", description: "", widthMm: null, depthMm: null, heightMm: null, position: "" },
  ],
  lighting: "Afternoon sun.",
  mood: "Relaxed",
  planRooms: [{ name: "Living", lengthMm: 5000, widthMm: 4000 }],
  openings: ["door to hall"],
};

describe("picture description parsing", () => {
  it("tidies the model's answer", () => {
    const u = normalisePicture(raw, "photo");
    expect(u.roomType).toBe("living room");
    expect(u.styleTags).toEqual(["mid century", "warm"]);
    expect(u.palette).toEqual([
      { hex: "#2f4a3a", name: "forest green" },
      { hex: "#c8b8a2", name: "warm sand" },
    ]);
    expect(u.pieces.map((p) => p.type)).toEqual(["sofa", "coffee_table", "other"]);
    // A size under 50 mm is a guess gone wrong.
    expect(u.pieces[1].widthMm).toBeNull();
    // Plan rooms and openings belong to floor plans only.
    expect(u.planRooms).toEqual([]);
    expect(u.openings).toEqual([]);
  });

  it("keeps rooms and openings for a floor plan", () => {
    const u = normalisePicture(raw, "floor_plan");
    expect(u.roomType).toBe("floor plan");
    expect(u.planRooms).toEqual([{ name: "Living", lengthMm: 5000, widthMm: 4000 }]);
    expect(pictureText(u)).toContain("Living 5.0 x 4.0 m");
    expect(pictureText(u)).toContain("Openings: door to hall");
  });

  it("refuses an answer of the wrong shape", () => {
    expect(() => parsePicture({ summary: "Missing everything else" }, "photo")).toThrow();
    expect(parsePicture(raw, "render").kind).toBe("render");
  });

  it("maps piece words to catalogue types", () => {
    expect(pieceType("dining chair")).toBe("dining_chair");
    expect(pieceType("Pendant Light")).toBe("pendant_light");
    expect(pieceType("floor-lamp")).toBe("floor_lamp");
    expect(pieceType("spaceship")).toBe("other");
  });

  it("writes text and tags for search", () => {
    const u = normalisePicture(raw, "photo");
    const text = pictureText(u, "Listing photo, Lounge");
    expect(text.split("\n")[0]).toBe("Listing photo, Lounge");
    expect(text).toContain("forest green #2f4a3a");
    expect(text).toContain("forest green velvet three seater sofa (W 2200 D 900 H 780 mm)");
    expect(pictureTags(u)).toEqual(expect.arrayContaining(["kind:photo", "room:living room", "style:mid century", "piece:sofa", "piece:coffee_table"]));
    expect(pictureTags(u)).not.toContain("piece:other");
    expect(shoppablePieces(u).map((p) => p.type)).toEqual(["sofa", "coffee_table"]);
    expect(pieceText(u.pieces[0])).toContain("Type: Sofa");
  });
});

describe("picture kinds", () => {
  it("knows each source", () => {
    expect(PICTURE_SOURCES).toHaveLength(6);
    expect(isPictureSource("render")).toBe(true);
    expect(isPictureSource("portal")).toBe(false);
    expect(kindOf("floor_plan", "image/png")).toBe("floor_plan");
    expect(kindOf("tour_room", "image/jpeg")).toBe("panorama");
    expect(kindOf("site_photo", "application/pdf")).toBe("floor_plan");
    expect(SHOPPABLE).not.toContain("floor_plan");
    expect(pictureImageSrc("site_photo", "a")).toBe("/api/site-photos/a/image");
    expect(picturePageHref("render", "p", "r")).toBe("/projects/p/renders/r");
  });
});

describe("retrieval scoping", () => {
  const dialect = new PgDialect();
  const render = (scope: PictureScope) => dialect.sqlToQuery(pictureFilter(scope));

  it("always names the studio and only ready pictures", () => {
    const q = render({ studioId: "studio-a" });
    expect(q.sql).toContain('"project_pictures"."studio_id" = $1');
    expect(q.params).toEqual(["studio-a", "ready"]);
  });

  it("narrows to a project, room and kinds when asked", () => {
    const q = render({ studioId: "studio-a", projectId: "project-1", roomId: "room-9", sources: ["site_photo", "render"] });
    expect(q.sql).toContain('"project_pictures"."project_id" = $3');
    expect(q.sql).toContain('"project_pictures"."room_id" = $4');
    expect(q.params).toEqual(["studio-a", "ready", "project-1", "room-9", "site_photo", "render"]);
  });

  it("refuses a search without a studio", () => {
    expect(() => render({ studioId: "" })).toThrow();
  });

  it("drops anything from another studio, project or room on the second check", () => {
    const rows = [
      { id: 1, studioId: "a", projectId: "p1", roomId: "r1", source: "site_photo" as const },
      { id: 2, studioId: "b", projectId: "p1", roomId: "r1", source: "site_photo" as const },
      { id: 3, studioId: "a", projectId: "p2", roomId: null, source: "render" as const },
      { id: 4, studioId: "a", projectId: "p1", roomId: "r2", source: "floor_plan" as const },
    ];
    expect(inScope(rows, { studioId: "a" }).map((r) => r.id)).toEqual([1, 3, 4]);
    expect(inScope(rows, { studioId: "a", projectId: "p1" }).map((r) => r.id)).toEqual([1, 4]);
    expect(inScope(rows, { studioId: "a", projectId: "p1", roomId: "r1" }).map((r) => r.id)).toEqual([1]);
    expect(inScope(rows, { studioId: "a", sources: ["render"] }).map((r) => r.id)).toEqual([3]);
  });

  it("is for the studio team only, never clients", () => {
    expect(canSearchPictures({ role: "studio_admin" })).toBe(true);
    expect(canSearchPictures({ role: "designer" })).toBe(true);
    expect(canSearchPictures({ role: "client" })).toBe(false);
    expect(canSearchPictures(null)).toBe(false);
  });
});

describe("Shop This Photo ranking", () => {
  const sofa: PicturePiece = { type: "sofa", name: "three seater sofa", colour: "forest green", material: "velvet", description: "Curved back.", widthMm: 2200, depthMm: 900, heightMm: 780, position: "centre" };
  const product = (id: string, over: Partial<ShopCandidate> = {}): ShopCandidate => ({ productId: id, name: `Sofa ${id}`, colour: null, materials: null, lookDescription: null, widthMm: null, depthMm: null, heightMm: null, ...over });

  it("scores size closeness on the sides both know", () => {
    expect(sizeCloseness(sofa, { widthMm: 2200, depthMm: 900, heightMm: 780 })).toBe(1);
    expect(sizeCloseness(sofa, { widthMm: null, depthMm: null, heightMm: null })).toBeNull();
    expect(sizeCloseness(sofa, { widthMm: 1100, depthMm: 900, heightMm: 780 })!).toBeLessThan(0.9);
  });

  it("counts the piece's colour and material words", () => {
    expect(wordMatch(sofa, product("x", { colour: "Forest Green", materials: "Velvet" }))).toBe(1);
    expect(wordMatch(sofa, product("x", { colour: "grey", materials: "linen" }))).toBe(0);
  });

  it("puts a close look of the right size and colour first, and drops one far off in size", () => {
    // Nearest look first, as the vector index returns them.
    const candidates = [
      product("near-look-wrong-size", { widthMm: 900, depthMm: 400, heightMm: 780 }),
      product("near-look-grey", { colour: "grey", materials: "linen", widthMm: 2100, depthMm: 950, heightMm: 800 }),
      product("green-velvet", { colour: "forest green", materials: "velvet", widthMm: 2250, depthMm: 920, heightMm: 790 }),
      product("unknown-size"),
    ];
    const ranked = rankForPiece(sofa, candidates, 4);
    expect(ranked.map((r) => r.candidate.productId)).toEqual(["green-velvet", "near-look-grey", "unknown-size"]);
    expect(ranked[0].score).toBeGreaterThan(ranked[1].score);
  });

  it("keeps to the limit", () => {
    const many = Array.from({ length: 10 }, (_, i) => product(String(i)));
    expect(rankForPiece(sofa, many, 4)).toHaveLength(4);
    expect(rankForPiece(sofa, [], 4)).toEqual([]);
  });
});
