import {
  Armchair,
  Bath,
  BedDouble,
  Blinds,
  Clock,
  DoorClosed,
  Grid2x2,
  Hammer,
  Image,
  Lamp,
  LampCeiling,
  LampDesk,
  LampFloor,
  LampWallUp,
  Layers,
  LibraryBig,
  Lightbulb,
  Package,
  PaintRoller,
  Scissors,
  Shapes,
  ShowerHead,
  Sofa,
  Sprout,
  Toilet,
  Tv,
  Umbrella,
  Wallpaper,
  createLucideIcon,
  type LucideIcon,
} from "lucide-react";
import type { ItemIconKey } from "@/lib/selection/item-icons";

// Furniture lucide has no picture for, drawn on the same 24 point grid with the same round strokes so they sit
// beside the lucide ones without standing out.
const DiningTable = createLucideIcon("DiningTable", [
  ["rect", { x: "2", y: "7", width: "20", height: "3", rx: "1", key: "top" }],
  ["path", { d: "M5 10v10", key: "l" }],
  ["path", { d: "M19 10v10", key: "r" }],
]);
const CoffeeTable = createLucideIcon("CoffeeTable", [
  ["rect", { x: "2", y: "10", width: "20", height: "3", rx: "1", key: "top" }],
  ["path", { d: "M5 13v5", key: "l" }],
  ["path", { d: "M19 13v5", key: "r" }],
  ["path", { d: "M5 16h14", key: "shelf" }],
]);
const SideTable = createLucideIcon("SideTable", [
  ["rect", { x: "6", y: "5", width: "12", height: "3", rx: "1", key: "top" }],
  ["path", { d: "M8 8v12", key: "l" }],
  ["path", { d: "M16 8v12", key: "r" }],
  ["path", { d: "M8 14h8", key: "shelf" }],
]);
const ConsoleTable = createLucideIcon("ConsoleTable", [
  ["path", { d: "M2 8h20", key: "top" }],
  ["path", { d: "M4 8v12", key: "l" }],
  ["path", { d: "M20 8v12", key: "r" }],
  ["path", { d: "M4 12h16", key: "apron" }],
  ["path", { d: "M4 17h16", key: "shelf" }],
]);
const Desk = createLucideIcon("Desk", [
  ["path", { d: "M2 7h20", key: "top" }],
  ["path", { d: "M4 7v13", key: "l" }],
  ["rect", { x: "13", y: "7", width: "7", height: "13", rx: "1", key: "drawers" }],
  ["path", { d: "M13 13h7", key: "split" }],
  ["path", { d: "M16 10h1", key: "h1" }],
  ["path", { d: "M16 16h1", key: "h2" }],
]);
const Cabinet = createLucideIcon("Cabinet", [
  ["rect", { x: "3", y: "5", width: "18", height: "13", rx: "2", key: "body" }],
  ["path", { d: "M12 5v13", key: "split" }],
  ["path", { d: "M10 10v3", key: "h1" }],
  ["path", { d: "M14 10v3", key: "h2" }],
  ["path", { d: "M6 18v2", key: "l" }],
  ["path", { d: "M18 18v2", key: "r" }],
]);
const Rug = createLucideIcon("Rug", [
  ["rect", { x: "4", y: "5", width: "16", height: "14", rx: "1.5", key: "edge" }],
  ["rect", { x: "8", y: "9", width: "8", height: "6", rx: "0.5", key: "field" }],
  ["path", { d: "M2 8h2", key: "f1" }],
  ["path", { d: "M2 12h2", key: "f2" }],
  ["path", { d: "M2 16h2", key: "f3" }],
  ["path", { d: "M20 8h2", key: "f4" }],
  ["path", { d: "M20 12h2", key: "f5" }],
  ["path", { d: "M20 16h2", key: "f6" }],
]);
const Mirror = createLucideIcon("Mirror", [
  ["ellipse", { cx: "12", cy: "11", rx: "6.5", ry: "8.5", key: "glass" }],
  ["path", { d: "M9.5 8.5 12 6", key: "g1" }],
  ["path", { d: "M9.5 12.5l5-5", key: "g2" }],
  ["path", { d: "M9 22h6", key: "foot" }],
]);
const Cushion = createLucideIcon("Cushion", [
  ["path", { d: "M5 5c3 1.2 11 1.2 14 0-1.2 3-1.2 11 0 14-3-1.2-11-1.2-14 0 1.2-3 1.2-11 0-14Z", key: "body" }],
  ["path", { d: "M9 12h6", key: "seam" }],
]);
const Stool = createLucideIcon("Stool", [
  ["rect", { x: "5", y: "5", width: "14", height: "3", rx: "1.5", key: "seat" }],
  ["path", { d: "M8 8 6.5 20", key: "l" }],
  ["path", { d: "m16 8 1.5 12", key: "r" }],
  ["path", { d: "M7.3 14h9.4", key: "rung" }],
]);
const BarStool = createLucideIcon("BarStool", [
  ["rect", { x: "7", y: "2", width: "10", height: "3", rx: "1.5", key: "seat" }],
  ["path", { d: "M9 5 7.5 22", key: "l" }],
  ["path", { d: "m15 5 1.5 17", key: "r" }],
  ["path", { d: "M8.2 15h7.6", key: "rest" }],
]);
const Bench = createLucideIcon("Bench", [
  ["rect", { x: "2", y: "9", width: "20", height: "3", rx: "1", key: "seat" }],
  ["path", { d: "M4 12v7", key: "l" }],
  ["path", { d: "M20 12v7", key: "r" }],
  ["path", { d: "M4 16h16", key: "rail" }],
]);
const DiningChair = createLucideIcon("DiningChair", [
  ["path", { d: "M7 21V5a2 2 0 0 1 2-2h4", key: "back" }],
  ["path", { d: "M7 13h10v8", key: "seat" }],
  ["path", { d: "M7 8h5", key: "rail" }],
]);
const OfficeChair = createLucideIcon("OfficeChair", [
  ["rect", { x: "7", y: "2", width: "10", height: "8", rx: "2", key: "back" }],
  ["rect", { x: "5", y: "12", width: "14", height: "3", rx: "1.5", key: "seat" }],
  ["path", { d: "M12 15v4", key: "post" }],
  ["path", { d: "m7 21 5-2 5 2", key: "base" }],
]);
const Vase = createLucideIcon("Vase", [
  ["path", { d: "M9 3h6", key: "lip" }],
  ["path", { d: "M10 3v3.5C8 8 6.5 10.5 6.5 14a5.5 5.5 0 0 0 11 0c0-3.5-1.5-6-3.5-7.5V3", key: "body" }],
]);

const icons: Record<ItemIconKey, LucideIcon> = {
  sofa: Sofa,
  armchair: Armchair,
  diningChair: DiningChair,
  officeChair: OfficeChair,
  barStool: BarStool,
  stool: Stool,
  bench: Bench,
  bed: BedDouble,
  lamp: Lamp,
  floorLamp: LampFloor,
  deskLamp: LampDesk,
  pendant: Lightbulb,
  wallLight: LampWallUp,
  ceilingLight: LampCeiling,
  table: DiningTable,
  coffeeTable: CoffeeTable,
  sideTable: SideTable,
  console: ConsoleTable,
  tvConsole: Tv,
  desk: Desk,
  cabinet: Cabinet,
  bookcase: LibraryBig,
  rug: Rug,
  mirror: Mirror,
  cushion: Cushion,
  artwork: Image,
  plant: Sprout,
  curtains: Blinds,
  vase: Vase,
  clock: Clock,
  outdoor: Umbrella,
  bath: Bath,
  shower: ShowerHead,
  toilet: Toilet,
  paint: PaintRoller,
  tile: Grid2x2,
  wallpaper: Wallpaper,
  flooring: Layers,
  fabric: Scissors,
  joinery: Hammer,
  door: DoorClosed,
  decor: Shapes,
  item: Package,
};

/** The line drawing for a kind of item, sized and coloured by the caller. */
export function ItemIcon({ kind, className, strokeWidth = 1.5 }: { kind: ItemIconKey; className?: string; strokeWidth?: number }) {
  const Icon = icons[kind];
  return <Icon aria-hidden className={className} strokeWidth={strokeWidth} />;
}
