import type { PlanGeometry } from "@/lib/plans/geometry";
import type { BaseBlock, BasePalette } from "./base-render";
import { EYE_HEIGHT_MM, planYaw, type Point } from "./geometry";
import type { TourView } from "./view";

// The sample tour on the Photo Tour page before a project has its own: an invented living room, drawn with the same
// plain renderer the background job uses, in warm colours. The picture is made once by scripts/tour-sample.ts and
// kept in public/tour. Pure, so the product labels and the picture always agree.

export const SAMPLE_SRC = "/tour/sample-living-360.jpg";

export const SAMPLE_PLAN: PlanGeometry = {
  ceilingHeight: 2700,
  rooms: [
    { id: "s1", name: "Living Room", roomId: null, x: 0, y: 0, width: 6400, depth: 5200 },
    { id: "s2", name: "Dining Room", roomId: null, x: 6400, y: 0, width: 4200, depth: 5200 },
  ],
  walls: [
    { id: "w1", x1: 0, y1: 0, x2: 10600, y2: 0, thickness: 200, external: true },
    { id: "w2", x1: 10600, y1: 0, x2: 10600, y2: 5200, thickness: 200, external: true },
    { id: "w3", x1: 10600, y1: 5200, x2: 0, y2: 5200, thickness: 200, external: true },
    { id: "w4", x1: 0, y1: 5200, x2: 0, y2: 0, thickness: 200, external: true },
    { id: "w5", x1: 6400, y1: 0, x2: 6400, y2: 5200, thickness: 110, external: false },
  ],
  openings: [
    { id: "o1", wallId: "w1", type: "window", offset: 900, width: 3200, head: 2500, sill: 500 },
    { id: "o2", wallId: "w4", type: "window", offset: 1400, width: 2000, head: 2400, sill: 700 },
    { id: "o3", wallId: "w5", type: "door", offset: 1500, width: 1800, head: 2400, sill: 0 },
    { id: "o4", wallId: "w1", type: "window", offset: 7400, width: 2200, head: 2400, sill: 800 },
  ],
};

export const SAMPLE_STAND: Point = { x: 3300, y: 3300 };

export const SAMPLE_PALETTE: BasePalette = { wall: [238, 232, 223], floor: [198, 164, 124], ceiling: [249, 247, 243], outside: [222, 234, 242], frame: [122, 100, 80], block: [150, 140, 130], planks: true };

type SamplePiece = BaseBlock & { name: string; priceCents: number };

export const SAMPLE_PIECES: SamplePiece[] = [
  { name: "Halcyon Sofa", priceCents: 459000, x: 3200, y: 1150, rotation: 180, widthMm: 2400, depthMm: 980, heightMm: 820, colour: "#8f9e87" },
  { name: "Tidal Rug", priceCents: 129000, x: 3200, y: 2200, rotation: 0, widthMm: 3000, depthMm: 2000, heightMm: 14, colour: "#d9cbb2" },
  { name: "Tor Coffee Table", priceCents: 149000, x: 3200, y: 2250, rotation: 0, widthMm: 1300, depthMm: 650, heightMm: 380, colour: "#7a573c" },
  { name: "Otway Chair", priceCents: 98000, x: 5400, y: 2300, rotation: 270, widthMm: 820, depthMm: 860, heightMm: 780, colour: "#bd7a5a" },
  { name: "Ridge Sideboard", priceCents: 239000, x: 3300, y: 4950, rotation: 0, widthMm: 2000, depthMm: 450, heightMm: 760, colour: "#96704f" },
  { name: "Coil Floor Lamp", priceCents: 54000, x: 1300, y: 1000, rotation: 0, widthMm: 420, depthMm: 420, heightMm: 1600, colour: "#e8e2d6" },
];

// The sample, ready for the viewer: one room, with a label on each piece showing its name and price.
export function sampleTourView(): TourView {
  return {
    startId: "s1",
    map: null,
    rooms: [
      {
        id: "s1",
        name: "Living Room",
        src: SAMPLE_SRC,
        at: SAMPLE_STAND,
        hotspots: [],
        products: SAMPLE_PIECES.filter((p) => p.heightMm > 20).map((p) => {
          const distance = Math.hypot(p.x - SAMPLE_STAND.x, p.y - SAMPLE_STAND.y);
          return { key: p.name, name: p.name, priceCents: p.priceCents, yaw: planYaw(SAMPLE_STAND, p), pitch: Math.atan2(Math.min(p.heightMm, 900) - EYE_HEIGHT_MM, Math.max(distance, 400)) };
        }),
        items: [],
      },
    ],
  };
}
