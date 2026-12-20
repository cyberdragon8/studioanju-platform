import { isItemCategory, type ItemCategory } from "./schedule-types";

// Which picture stands for an item on the schedule before a product with a photo is chosen. Pure, so it is tested
// on its own: the item's name is read first, then the category of a product being considered, then the item's own
// category and schedule. The first rule that matches wins, so the more particular names come before the general ones.

export const itemIconKeys = [
  "sofa",
  "armchair",
  "diningChair",
  "officeChair",
  "barStool",
  "stool",
  "bench",
  "bed",
  "lamp",
  "floorLamp",
  "deskLamp",
  "pendant",
  "wallLight",
  "ceilingLight",
  "table",
  "coffeeTable",
  "sideTable",
  "console",
  "tvConsole",
  "desk",
  "cabinet",
  "bookcase",
  "rug",
  "mirror",
  "cushion",
  "artwork",
  "plant",
  "curtains",
  "vase",
  "clock",
  "outdoor",
  "bath",
  "shower",
  "toilet",
  "paint",
  "tile",
  "wallpaper",
  "flooring",
  "fabric",
  "joinery",
  "door",
  "decor",
  "item",
] as const;
export type ItemIconKey = (typeof itemIconKeys)[number];

/** Lower case words only, so "Coffee-Table (Oak)" reads as "coffee table oak". */
export const normaliseName = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

// Each rule is a list of words or phrases, each allowed a plural ending.
const words = (...list: string[]) => new RegExp(`\\b(?:${list.map((w) => w.replace(/ /g, "\\s+")).join("|")})(?:e?s)?\\b`);

const rules: [RegExp, ItemIconKey][] = [
  // Lighting first, so a table lamp is a lamp and a desk lamp is not a desk.
  [words("table lamp", "bedside lamp"), "lamp"],
  [words("floor lamp", "standing lamp", "standard lamp", "arc lamp", "floor light"), "floorLamp"],
  [words("desk lamp", "task lamp", "reading lamp", "reading light", "study lamp"), "deskLamp"],
  [words("pendant", "chandelier", "ceiling pendant", "hanging light", "hanging lamp", "ceiling light", "ceiling fan light"), "pendant"],
  [words("wall light", "wall lamp", "sconce", "wall sconce", "picture light"), "wallLight"],
  [words("downlight", "down light", "spotlight", "spot light", "track light", "track lighting", "strip light", "led strip", "batten"), "ceilingLight"],
  [words("lamp", "light", "lighting", "lampshade", "lamp shade", "bulb", "luminaire"), "lamp"],

  // Tables before the plain word, and bedside tables are side tables.
  [words("bedside", "bedside table", "nightstand", "night stand", "bedside cabinet", "bedside drawer"), "sideTable"],
  [words("tv unit", "tv console", "tv cabinet", "tv bench", "tv stand", "media unit", "media console", "media cabinet", "entertainment unit", "entertainment cabinet", "lowline"), "tvConsole"],
  [words("console", "console table", "hall table", "entry table", "hallway table", "sofa table"), "console"],
  [words("coffee table", "cocktail table", "centre table", "center table"), "coffeeTable"],
  [words("side table", "end table", "lamp table", "occasional table", "accent table", "drinks table", "nesting table", "nest of table"), "sideTable"],
  [words("office chair", "desk chair", "task chair", "study chair", "ergonomic chair", "gaming chair"), "officeChair"],
  [words("desk", "writing desk", "workstation", "study table", "study desk", "work table"), "desk"],
  [words("dining table", "kitchen table", "table", "trestle", "dining setting"), "table"],

  // Soft things before the furniture they sit on.
  [words("rug", "runner", "floor rug", "mat", "doormat", "hide"), "rug"],
  [words("cushion", "pillow", "throw", "bed linen", "linen", "bedding", "quilt", "doona", "duvet", "bedspread", "blanket", "sheet set"), "cushion"],
  [words("curtain", "drape", "sheer", "blind", "roller blind", "shutter", "blockout", "window furnishing", "pelmet", "curtain rod", "curtain track"), "curtains"],
  [words("mirror", "looking glass"), "mirror"],
  [words("artwork", "art", "wall art", "print", "painting", "canvas", "photograph", "poster", "picture frame", "wall hanging", "tapestry"), "artwork"],
  [words("plant", "planter", "pot plant", "pot", "greenery", "tree", "fig", "succulent", "faux plant", "plant stand", "terrarium"), "plant"],

  // Seats, once a bench top is known to be a surface.
  [words("bench top", "benchtop", "stone top"), "flooring"],
  [words("bar stool", "barstool", "counter stool", "kitchen stool", "island stool"), "barStool"],
  [words("stool", "ottoman", "pouf", "pouffe", "footstool", "foot stool", "footrest", "hassock"), "stool"],
  [words("bench", "banquette", "bench seat", "window seat"), "bench"],
  [words("dining chair", "kitchen chair", "side chair", "carver", "carver chair"), "diningChair"],
  [words("armchair", "arm chair", "accent chair", "lounge chair", "occasional chair", "recliner", "tub chair", "swivel chair", "rocking chair", "rocker", "egg chair", "club chair", "wing chair", "wingback", "slipper chair", "reading chair", "chaise lounge"), "armchair"],
  [words("sofa", "couch", "lounge", "sectional", "modular", "daybed", "day bed", "chaise", "settee", "loveseat", "love seat", "sofa bed"), "sofa"],
  [words("chair", "seat", "seating"), "diningChair"],
  [words("bed", "bedhead", "bed head", "headboard", "bed frame", "cot", "bunk", "bunk bed", "mattress", "bassinet"), "bed"],

  // Storage.
  [words("bookcase", "book case", "bookshelf", "book shelf", "shelving", "shelf", "shelves", "etagere", "display unit", "display cabinet", "wall shelf", "ladder shelf"), "bookcase"],
  [words("sideboard", "buffet", "credenza", "cabinet", "cupboard", "dresser", "chest", "chest of drawer", "drawer", "tallboy", "lowboy", "wardrobe", "armoire", "storage", "hutch", "bar cabinet", "shoe cabinet", "linen press"), "cabinet"],

  // Decoration and the rest.
  [words("vase", "vessel", "urn", "bowl", "jug", "carafe"), "vase"],
  [words("clock", "wall clock"), "clock"],
  [words("outdoor", "patio", "umbrella", "parasol", "sun lounger", "lounger", "deck chair", "hammock", "alfresco", "garden", "pool"), "outdoor"],
  [words("bath", "bathtub", "basin", "vanity", "tapware", "tap", "mixer", "towel rail", "towel"), "bath"],
  [words("shower", "shower screen", "shower head", "rain shower"), "shower"],
  [words("toilet", "wc", "cistern", "pan"), "toilet"],
  [words("paint", "paint colour", "paint color", "wash", "stain", "render", "limewash"), "paint"],
  [words("tile", "splashback", "mosaic", "subway tile", "feature tile"), "tile"],
  [words("wallpaper", "wall paper", "wallcovering", "wall covering", "mural"), "wallpaper"],
  [words("floor", "flooring", "timber floor", "floorboard", "laminate", "vinyl", "carpet", "engineered oak", "parquet", "benchtop", "bench top", "stone", "marble", "terrazzo", "concrete", "cladding", "panelling", "paneling"), "flooring"],
  [words("fabric", "upholstery", "leather", "textile", "boucle", "velvet", "linen fabric"), "fabric"],
  [words("joinery", "kitchen", "island", "built in", "builtin", "robe", "handle", "pull", "knob", "hardware", "hinge"), "joinery"],
  [words("door", "door handle", "doorknob", "lever"), "door"],
  [words("decor", "decoration", "object", "objet", "sculpture", "ornament", "accessory", "accessories", "candle", "candlestick", "candle holder", "tray", "book", "coffee table book", "bookend", "styling", "figurine", "diffuser", "basket", "box"), "decor"],
];

/** The picture for a name or a supplier's category, or null when nothing in it is recognised. */
export function iconForText(text: string | null | undefined): ItemIconKey | null {
  if (!text) return null;
  const name = normaliseName(text);
  if (!name) return null;
  for (const [pattern, key] of rules) if (pattern.test(name)) return key;
  return null;
}

const categoryIcons: Record<ItemCategory, ItemIconKey> = { furniture: "sofa", lighting: "lamp", fabric: "fabric", rug: "rug", finish: "paint", joinery: "joinery", window: "curtains", accessory: "decor" };
const scheduleIcons: Record<string, ItemIconKey> = { ffe: "sofa", finishes: "paint", lighting: "lamp", joinery: "joinery" };

export type IconSource = {
  name: string;
  category: string | null;
  scheduleType: string;
  /** The supplier's category of the chosen product, or of the first one being considered. */
  productCategory?: string | null;
};

/**
 * The picture for an item: from its name, then from the product's category, then from the item's own category and
 * schedule. An item that says nothing about what it is gets a plain box.
 */
export function itemIconKey(item: IconSource): ItemIconKey {
  return (
    iconForText(item.name) ??
    iconForText(item.productCategory) ??
    (isItemCategory(item.category) ? categoryIcons[item.category] : null) ??
    scheduleIcons[item.scheduleType] ??
    "item"
  );
}
