import { autoPlacePlan } from "./auto-place-rules";
import { geometryFromExtraction, type ExtractedPlan } from "./from-extraction";
import type { PlanGeometry } from "./geometry";
import type { Piece, TrayItem } from "./layout";

// A sample home shown on Floor Plans before a project has a plan: a single level, three bedroom house, read the same
// way an uploaded plan is read, and furnished by the same automatic placing the studio uses. Nothing here is a real
// client's home.

const MM_PER_UNIT = 15;
const g = (mm: number) => mm / MM_PER_UNIT;
type Rect = [name: string, x: number, y: number, w: number, h: number];

const rooms: Rect[] = [
  ["Living and Dining", 0, 0, 10200, 5200],
  ["Kitchen", 10200, 0, 4800, 3600],
  ["Pantry", 10200, 3600, 2000, 1600],
  ["Laundry", 12200, 3600, 2800, 1600],
  ["Hall", 0, 5200, 15000, 1200],
  ["Main Bedroom", 0, 6400, 4600, 3600],
  ["Ensuite", 4600, 6400, 2200, 2000],
  ["Robe", 4600, 8400, 2200, 1600],
  ["Bathroom", 6800, 6400, 2600, 3600],
  ["Bedroom 2", 9400, 6400, 2800, 3600],
  ["Bedroom 3", 12200, 6400, 2800, 3600],
];

const openings: [type: "door" | "window", x: number, y: number, widthM: number][] = [
  ["door", 0, 5800, 1.0],
  ["door", 3000, 5200, 1.2],
  ["door", 10200, 1800, 1.6],
  ["door", 11200, 5200, 0.82],
  ["door", 13600, 5200, 0.82],
  ["door", 1200, 6400, 0.82],
  ["door", 4600, 7400, 0.72],
  ["door", 4600, 9200, 0.82],
  ["door", 8100, 6400, 0.82],
  ["door", 10000, 6400, 0.82],
  ["door", 12800, 6400, 0.82],
  ["window", 2800, 0, 3.0],
  ["window", 7600, 0, 2.4],
  ["window", 12600, 0, 1.8],
  ["window", 0, 2600, 1.8],
  ["window", 2300, 10000, 1.8],
  ["window", 8100, 10000, 1.0],
  ["window", 10800, 10000, 1.5],
  ["window", 13600, 10000, 1.5],
];

const extracted: ExtractedPlan = {
  rooms: rooms.map(([name, x, y, w, h]) => ({ name, points: [{ x: g(x), y: g(y) }, { x: g(x + w), y: g(y) }, { x: g(x + w), y: g(y + h) }, { x: g(x), y: g(y + h) }], lengthM: Math.max(w, h) / 1000, widthM: Math.min(w, h) / 1000, confidence: 0.95 })),
  openings: openings.map(([type, x, y, widthM]) => ({ type, x: g(x), y: g(y), widthM })),
  ceilingHeightM: 2.7,
  overallWidthM: null,
};

const ids = (name: string) => `demo-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;

function build(): { plan: PlanGeometry; pieces: Piece[] } {
  const { plan } = geometryFromExtraction(extracted);
  // Each space stands for a room of its own name, so the sample can be furnished.
  const linked: PlanGeometry = { ...plan, rooms: plan.rooms.map((r) => ({ ...r, roomId: ids(r.name) })) };
  const piece = (room: string, name: string, w: number, d: number, h: number, colour: string, quantity = 1): TrayItem => ({
    slotOptionId: ids(`${room}-${name}`),
    variantId: ids(`${name}-variant`),
    roomId: ids(room),
    roomName: room,
    planRoomId: null,
    name,
    productName: name,
    quantity,
    size: { widthMm: w, depthMm: d, heightMm: h, sized: true },
    colour,
    imageUrl: null,
    walkway: false,
    flat: /rug/i.test(name),
  });
  const tray: TrayItem[] = [
    piece("Living and Dining", "Sofa", 2400, 950, 780, "#cfc6b8"),
    piece("Living and Dining", "Entertainment Unit", 1800, 450, 500, "#8a6a4f"),
    piece("Living and Dining", "Coffee Table", 1200, 600, 380, "#a3815e"),
    piece("Living and Dining", "Rug", 3000, 2000, 12, "#e2dacb"),
    piece("Living and Dining", "Side Table", 500, 500, 520, "#6f5a48", 2),
    piece("Living and Dining", "Armchair", 800, 850, 780, "#8c8f7a"),
    piece("Living and Dining", "Dining Table", 2000, 1000, 750, "#a3815e"),
    piece("Living and Dining", "Dining Chair", 480, 540, 820, "#3f3a35", 6),
    piece("Living and Dining", "Sideboard", 1800, 450, 760, "#8a6a4f"),
    piece("Kitchen", "Bar Stool", 420, 420, 650, "#3f3a35", 3),
    piece("Main Bedroom", "Queen Bed", 1600, 2150, 1100, "#e9e3d9"),
    piece("Main Bedroom", "Bedside Table", 500, 400, 550, "#9c7b5c", 2),
    piece("Main Bedroom", "Rug", 2400, 1700, 12, "#d8cfbf"),
    piece("Bedroom 2", "Double Bed", 1400, 2000, 1000, "#e4e0d6"),
    piece("Bedroom 2", "Bedside Table", 450, 400, 550, "#9c7b5c", 2),
    piece("Bedroom 3", "Single Bed", 1100, 2000, 900, "#e4e0d6"),
    piece("Bedroom 3", "Desk", 1200, 600, 750, "#a3815e"),
    piece("Bedroom 3", "Desk Chair", 550, 550, 850, "#3f3a35"),
  ];
  let n = 0;
  const { pieces } = autoPlacePlan({ plan: linked, tray, pieces: [], makeId: () => `demo-piece-${n++}` });
  const materials = (name: string) => (/sofa|armchair|bed/i.test(name) ? "linen" : /rug/i.test(name) ? "wool" : /chair|stool/i.test(name) ? "oak, leather" : "oak");
  return { plan: linked, pieces: pieces.map((p) => ({ ...p, look: { hint: p.name, colour: null, materials: materials(p.name) } })) };
}

let cached: ReturnType<typeof build> | null = null;
/** The sample home and its furniture, built once. */
export function demoHome() {
  cached ??= build();
  return cached;
}
