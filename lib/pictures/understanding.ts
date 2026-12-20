import { z } from "zod";
import { isProductType, PRODUCT_TYPES, productTypeName } from "@/lib/catalogue/product-types";

// What a project picture shows, as the studio keeps it: the room, its style, colours, materials and finishes, every
// piece of furniture or decor seen with its look, rough size and place, the light and the mood. For a floor plan,
// its rooms with their sizes and the openings. Pure, so the parsing and the text are unit tested.

export const PICTURE_KINDS = ["photo", "render", "panorama", "floor_plan"] as const;
export type PictureKind = (typeof PICTURE_KINDS)[number];

const pieceTypes = PRODUCT_TYPES.filter((t) => t.placeable).map((t) => t.key);

// What the model is asked for. Loose on purpose (strings, optional numbers): normalisePicture tidies it.
export const pictureSchema = z.object({
  roomType: z.string().describe("The kind of space in plain words, for example 'living room', 'kitchen', 'main bedroom', 'front garden'. For a floor plan, 'floor plan'"),
  summary: z.string().describe("Two or three plain sentences a designer would write about what the picture shows"),
  styleTags: z.array(z.string()).describe("Three to six style words, for example 'coastal', 'mid century', 'japandi'"),
  palette: z.array(z.object({ hex: z.string().describe("Six digit hex like #c8b8a2"), name: z.string().describe("Plain colour name like 'warm sand'") })).describe("The four to six main colours"),
  materials: z.array(z.string()).describe("Visible materials, for example 'oak', 'linen', 'travertine', 'brushed brass'"),
  finishes: z.array(z.string()).describe("Fixed finishes: floor, walls, ceiling, joinery, benchtops, splashback, window coverings, for example 'wide oak floorboards', 'white shaker joinery'"),
  pieces: z
    .array(
      z.object({
        type: z.string().describe(`The closest of: ${pieceTypes.join(", ")}. Use 'other' if none fits`),
        name: z.string().describe("What it is in a few words, for example 'three seater sofa'"),
        colour: z.string().describe("Its main colour in plain words"),
        material: z.string().describe("Its main material, for example 'boucle', 'oak', 'black steel'"),
        description: z.string().describe("One sentence on its shape, legs or base, details and finish"),
        widthMm: z.number().nullable().describe("Rough width in millimetres, judged from the room, or null"),
        depthMm: z.number().nullable().describe("Rough depth in millimetres, or null"),
        heightMm: z.number().nullable().describe("Rough height in millimetres, or null"),
        position: z.string().describe("Where it is in the picture or room, for example 'centre, against the back wall'"),
      }),
    )
    .describe("Every piece of furniture, lighting, rug, art and decor that can be seen, most prominent first. Up to 15"),
  lighting: z.string().describe("The light: natural or artificial, direction, warmth, light fittings"),
  mood: z.string().describe("The overall feeling in a few words"),
  planRooms: z
    .array(
      z.object({
        name: z.string().describe("The room's label on the plan"),
        lengthMm: z.number().nullable().describe("Length in millimetres from the printed dimensions, or null"),
        widthMm: z.number().nullable().describe("Width in millimetres, or null"),
      }),
    )
    .describe("Floor plans only: every room with its printed size. Empty for a photo"),
  openings: z.array(z.string()).describe("Floor plans only: doors, windows, sliding doors and openings with where they are, for example 'sliding door from living to deck'. Empty for a photo"),
});

export type RawPicture = z.infer<typeof pictureSchema>;

export type PicturePiece = {
  type: string;
  name: string;
  colour: string;
  material: string;
  description: string;
  widthMm: number | null;
  depthMm: number | null;
  heightMm: number | null;
  position: string;
};

export type PictureUnderstanding = {
  kind: PictureKind;
  roomType: string;
  summary: string;
  styleTags: string[];
  palette: { hex: string; name: string }[];
  materials: string[];
  finishes: string[];
  pieces: PicturePiece[];
  lighting: string;
  mood: string;
  planRooms: { name: string; lengthMm: number | null; widthMm: number | null }[];
  openings: string[];
};

const clean = (items: string[] | undefined, max: number) => [...new Set((items ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean))].slice(0, max);
const line = (value: string | undefined, max: number) => (value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
// A size the model judged. Anything below 50 mm or above 20 m is a guess gone wrong, so it is dropped.
const mm = (value: number | null | undefined) => (typeof value === "number" && Number.isFinite(value) && value >= 50 && value <= 20000 ? Math.round(value) : null);

/** The catalogue type for a piece's words: the type itself, its name with spaces, or 'other'. */
export function pieceType(raw: string): string {
  const key = raw.trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (isProductType(key)) return key;
  const byName = PRODUCT_TYPES.find((t) => t.name.toLowerCase() === raw.trim().toLowerCase());
  return byName?.key ?? "other";
}

export function normalisePicture(raw: RawPicture, kind: PictureKind): PictureUnderstanding {
  const plan = kind === "floor_plan";
  return {
    kind,
    roomType: plan ? "floor plan" : line(raw.roomType, 60).toLowerCase() || "room",
    summary: line(raw.summary, 1200),
    styleTags: clean(raw.styleTags, 8),
    palette: (raw.palette ?? [])
      .map((c) => ({ hex: c.hex.trim().toLowerCase(), name: line(c.name, 40).toLowerCase() }))
      .map((c) => ({ ...c, hex: /^[0-9a-f]{6}$/.test(c.hex) ? `#${c.hex}` : c.hex }))
      .filter((c) => /^#[0-9a-f]{6}$/.test(c.hex) && c.name)
      .slice(0, 6),
    materials: clean(raw.materials, 12),
    finishes: clean(raw.finishes, 12),
    pieces: (raw.pieces ?? [])
      .map((p) => ({
        type: pieceType(p.type),
        name: line(p.name, 80).toLowerCase(),
        colour: line(p.colour, 40).toLowerCase(),
        material: line(p.material, 60).toLowerCase(),
        description: line(p.description, 300),
        widthMm: mm(p.widthMm),
        depthMm: mm(p.depthMm),
        heightMm: mm(p.heightMm),
        position: line(p.position, 120),
      }))
      .filter((p) => p.name)
      .slice(0, 15),
    lighting: line(raw.lighting, 300),
    mood: line(raw.mood, 120),
    planRooms: plan ? (raw.planRooms ?? []).map((r) => ({ name: line(r.name, 60), lengthMm: mm(r.lengthMm), widthMm: mm(r.widthMm) })).filter((r) => r.name).slice(0, 30) : [],
    openings: plan ? (raw.openings ?? []).map((o) => line(o, 120)).filter(Boolean).slice(0, 30) : [],
  };
}

/** Parses what the model sent back. Throws when it is not the expected shape, so a bad answer is retried, not saved. */
export function parsePicture(value: unknown, kind: PictureKind): PictureUnderstanding {
  return normalisePicture(pictureSchema.parse(value), kind);
}

const sizeOf = (p: { widthMm: number | null; depthMm: number | null; heightMm: number | null }) =>
  [p.widthMm && `W ${p.widthMm}`, p.depthMm && `D ${p.depthMm}`, p.heightMm && `H ${p.heightMm}`].filter(Boolean).join(" ");

const metres = (value: number | null) => (value == null ? "?" : (value / 1000).toFixed(1));

/** One line for a piece, as the products' look text is written, so a piece and a product sit close in vector space. */
export function pieceText(p: PicturePiece): string {
  return [p.name, `Type: ${productTypeName(p.type)}`, p.description, `Colours: ${p.colour}`, `Materials: ${p.material}`, sizeOf(p) ? `Size: ${sizeOf(p)} mm` : null].filter(Boolean).join("\n");
}

/** The words the picture's vector is made from, and what retrieval shows the assistant. */
export function pictureText(u: PictureUnderstanding, label: string | null = null): string {
  return [
    label,
    `Room: ${u.roomType}`,
    u.summary,
    u.styleTags.length ? `Style: ${u.styleTags.join(", ")}` : null,
    u.palette.length ? `Colours: ${u.palette.map((c) => `${c.name} ${c.hex}`).join(", ")}` : null,
    u.materials.length ? `Materials: ${u.materials.join(", ")}` : null,
    u.finishes.length ? `Finishes: ${u.finishes.join(", ")}` : null,
    u.pieces.length ? `Pieces: ${u.pieces.map((p) => `${p.colour} ${p.material} ${p.name}${sizeOf(p) ? ` (${sizeOf(p)} mm)` : ""}, ${p.position}`.trim()).join("; ")}` : null,
    u.lighting ? `Light: ${u.lighting}` : null,
    u.mood ? `Mood: ${u.mood}` : null,
    u.planRooms.length ? `Rooms on the plan: ${u.planRooms.map((r) => `${r.name} ${metres(r.lengthMm)} x ${metres(r.widthMm)} m`).join(", ")}` : null,
    u.openings.length ? `Openings: ${u.openings.join("; ")}` : null,
  ]
    .filter(Boolean)
    .join("\n")
    .slice(0, 7000);
}

/** Short tags for filtering: kind, room type, styles, materials, colour names and the types of piece seen. */
export function pictureTags(u: PictureUnderstanding): string[] {
  return [
    ...new Set([
      `kind:${u.kind}`,
      `room:${u.roomType}`,
      ...u.styleTags.map((s) => `style:${s}`),
      ...u.materials.map((m) => `material:${m}`),
      ...u.palette.map((c) => `colour:${c.name}`),
      ...u.pieces.filter((p) => p.type !== "other").map((p) => `piece:${p.type}`),
    ]),
  ].slice(0, 60);
}

/** The pieces worth shopping for: of a catalogue type, biggest first by how prominent the model said they were. */
export const shoppablePieces = (u: PictureUnderstanding, max = 8) => u.pieces.filter((p) => p.type !== "other").slice(0, max);
