// Creates or refreshes "Studio Anju Demo" (slug learn-demo): a separate studio full of invented content, so the
// screenshots in the Learn hub show every screen with real looking figures. Safe to run again: each run wipes the
// demo studio's own data (and its files under studios/<demoStudioId>/ in the file store) and builds it afresh.
// It never reads or changes any other studio.
//
// Usage: pnpm tsx scripts/learn-demo-seed.ts
// Or from another script: const { seedLearnDemo } = await import("./learn-demo-seed"); const demo = await seedLearnDemo();
//
// Everything here is made up: people, addresses, suppliers and products. Client and supplier addresses use the
// reserved example.com domain and phone numbers come from the ranges kept aside for fiction, so nothing can reach
// a real person. The two demo team members sign in as learn-demo@demo.studioanju.test and
// learn-designer@demo.studioanju.test (not @studioanju.test, which the e2e teardown removes).
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { config } from "dotenv";
import type { PlanGeometry } from "../lib/plans/geometry";
import type { AgreementContent, ProposalType } from "../lib/proposals/types";

config({ path: ".env.local" });

export const DEMO_SLUG = "learn-demo";
export const DEMO_NAME = "Studio Anju Demo";
export const DEMO_ADMIN_EMAIL = "learn-demo@demo.studioanju.test";
export const DEMO_DESIGNER_EMAIL = "learn-designer@demo.studioanju.test";
const IMAGE_DIR = path.join(process.cwd(), "public", "learn", "demo");

export type LearnDemo = {
  studioId: string;
  adminEmail: string;
  designerEmail: string;
  ids: {
    projectId: string;
    roomId: string;
    leadId: string;
    agreementId: string;
    presentationId: string;
    renderId: string;
    supplierId: string;
    productId: string;
    clientId: string;
    planId: string;
    orderId: string;
    invoiceId: string;
    // Extra ids that may help: the hero project's signed agreement, the new website enquiry, a scheme, a task,
    // a mail thread and a variation.
    signedAgreementId: string;
    enquiryLeadId: string;
    schemeId: string;
    taskId: string;
    mailThreadId: string;
    // An email from someone new, on no project, for Make a Lead.
    enquiryThreadId: string;
    variationId: string;
    draftOrderId: string;
    inspirationItemId: string;
    // Project Setup Wizard drafts, one saved at each step, so each step of the wizard can be pictured.
    setupClient: string;
    setupProject: string;
    setupRooms: string;
    setupBrief: string;
    setupReview: string;
  };
};

// ----- Project Setup Wizard drafts -----

const SETUP_STEPS = ["client", "project", "rooms", "brief", "review"] as const;

/** Wizard answers as far as one step, for a made up new client. */
function setupDataUpTo(step: (typeof SETUP_STEPS)[number], designerId: string) {
  const reached = (k: (typeof SETUP_STEPS)[number]) => SETUP_STEPS.indexOf(k) < SETUP_STEPS.indexOf(step) || k === step;
  const after = (k: (typeof SETUP_STEPS)[number]) => SETUP_STEPS.indexOf(k) < SETUP_STEPS.indexOf(step);
  return {
    start: "fresh",
    leadId: null,
    client: { existingId: null, dismissedMatch: null, name: "Ellis and Noor Fairweather", email: "ellis.fairweather@example.com", phone: "0491 570 156", suburb: "Fernhill" },
    project: reached("project")
      ? { name: "Fairweather Family Home", nameEdited: true, address: "8 Paperbark Close, Fernhill", type: "", timing: "", budget: "52000", gstInclusive: true, targetMargin: "25" }
      : { name: "", nameEdited: false, address: "", type: "", timing: "", budget: "", gstInclusive: true, targetMargin: "25" },
    rooms: reached("rooms")
      ? [
          { name: "Living Room", length: "6.2", width: "4.4", budget: "" },
          { name: "Dining Room", length: "", width: "", budget: "" },
          { name: "Kitchen", length: "", width: "", budget: "" },
        ]
      : [],
    brief: reached("brief") ? { text: "A calm family home with warm timber, soft linen and room for the kids to spread out. The living room should feel open and bright.", pinterestUrl: "" } : { text: "", pinterestUrl: "" },
    team: { assignedTo: designerId, invite: "later" },
    next: after("brief") ? "start" : null,
  };
}

async function seedSetups(studioId: string, adminId: string, designerId: string) {
  const { db } = await import("../lib/db");
  const s = await import("../lib/db/schema");
  const out: Record<string, string> = {};
  for (const [i, step] of SETUP_STEPS.entries()) {
    const [row] = await db
      .insert(s.projectSetups)
      .values({ studioId, createdBy: adminId, step, data: setupDataUpTo(step, designerId), updatedAt: new Date(Date.now() - (SETUP_STEPS.length - i) * 60_000) })
      .returning({ id: s.projectSetups.id });
    out[step] = row.id;
  }
  return out;
}

async function setupIds(studioId: string) {
  const { db } = await import("../lib/db");
  const s = await import("../lib/db/schema");
  const { eq } = await import("drizzle-orm");
  const rows = await db.select({ id: s.projectSetups.id, step: s.projectSetups.step }).from(s.projectSetups).where(eq(s.projectSetups.studioId, studioId));
  const find = (step: string) => {
    const row = rows.find((r) => r.step === step);
    if (!row) throw new Error(`The demo studio has no wizard draft at ${step}. Run the seed again.`);
    return row.id;
  };
  return { setupClient: find("client"), setupProject: find("project"), setupRooms: find("rooms"), setupBrief: find("brief"), setupReview: find("review") };
}

// ----- Dates -----

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date();
const at = (days: number, hours = 0) => new Date(NOW.getTime() + days * DAY + hours * 60 * 60 * 1000);
// A calendar day in Brisbane time, as YYYY-MM-DD.
const day = (days: number) => new Date(NOW.getTime() + days * DAY + 10 * 60 * 60 * 1000).toISOString().slice(0, 10);
const token = () => randomBytes(24).toString("base64url");
const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

// ----- Pictures -----
// sharp is not a direct dependency, but Next.js brings it in for image work, so it is loaded from there.

type SharpLike = (input: Buffer) => { webp(options: { quality: number }): { toBuffer(): Promise<Buffer> } };
let sharpInstance: SharpLike | null = null;
function sharp(): SharpLike {
  if (!sharpInstance) {
    const fromRoot = createRequire(path.join(process.cwd(), "package.json"));
    sharpInstance = createRequire(fromRoot.resolve("next/package.json"))("sharp") as SharpLike;
  }
  return sharpInstance;
}
const toWebp = (svg: string, quality = 82) => sharp()(Buffer.from(svg)).webp({ quality }).toBuffer();

function shade(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const channel = (c: number) => Math.max(0, Math.min(255, Math.round(amount >= 0 ? c + (255 - c) * amount : c * (1 + amount))));
  const r = channel((n >> 16) & 255);
  const g = channel((n >> 8) & 255);
  const b = channel(n & 255);
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

const WOOD = "#a77d55";

// A flat drawing of each kind of product, on a 600 by 600 canvas, standing on y = 465.
function productShape(type: string, c: string): string {
  const dark = shade(c, -0.22);
  const light = shade(c, 0.18);
  const leg = (x: number, y = 448, h = 18) => `<rect x="${x}" y="${y}" width="12" height="${h}" rx="3" fill="${WOOD}"/>`;
  switch (type) {
    case "sofa":
    case "modular_sofa": {
      const seams = type === "modular_sofa" ? `<line x1="246" y1="335" x2="246" y2="420" stroke="${dark}" stroke-width="3"/><line x1="354" y1="335" x2="354" y2="420" stroke="${dark}" stroke-width="3"/>` : "";
      return `<rect x="95" y="245" width="410" height="120" rx="34" fill="${dark}"/><rect x="85" y="300" width="72" height="150" rx="30" fill="${c}"/><rect x="443" y="300" width="72" height="150" rx="30" fill="${c}"/><rect x="140" y="335" width="320" height="85" rx="20" fill="${light}"/><rect x="150" y="415" width="300" height="34" rx="8" fill="${c}"/>${seams}${leg(110)}${leg(478)}`;
    }
    case "armchair":
      return `<rect x="190" y="215" width="220" height="150" rx="40" fill="${dark}"/><rect x="170" y="300" width="64" height="150" rx="28" fill="${c}"/><rect x="366" y="300" width="64" height="150" rx="28" fill="${c}"/><rect x="225" y="340" width="150" height="80" rx="18" fill="${light}"/><rect x="230" y="415" width="140" height="34" rx="8" fill="${c}"/>${leg(185)}${leg(403)}`;
    case "ottoman":
      return `<rect x="180" y="340" width="240" height="115" rx="48" fill="${c}"/><rect x="200" y="345" width="200" height="30" rx="15" fill="${light}"/>`;
    case "coffee_table":
      return `<rect x="262" y="360" width="76" height="92" rx="8" fill="${dark}"/><ellipse cx="300" cy="458" rx="95" ry="12" fill="${dark}"/><ellipse cx="300" cy="360" rx="200" ry="42" fill="${c}"/><ellipse cx="300" cy="352" rx="200" ry="38" fill="${light}"/>`;
    case "side_table":
      return `<rect x="290" y="300" width="20" height="155" fill="${dark}"/><ellipse cx="300" cy="458" rx="70" ry="10" fill="${dark}"/><ellipse cx="300" cy="300" rx="100" ry="24" fill="${c}"/><ellipse cx="300" cy="294" rx="100" ry="20" fill="${light}"/>`;
    case "dining_table":
      return `<rect x="110" y="320" width="26" height="140" rx="4" fill="${dark}"/><rect x="464" y="320" width="26" height="140" rx="4" fill="${dark}"/><rect x="200" y="320" width="20" height="120" rx="4" fill="${dark}" opacity="0.6"/><rect x="380" y="320" width="20" height="120" rx="4" fill="${dark}" opacity="0.6"/><rect x="75" y="292" width="450" height="32" rx="6" fill="${c}"/><rect x="75" y="292" width="450" height="10" rx="5" fill="${light}"/>`;
    case "dining_chair":
      return `<rect x="225" y="160" width="150" height="150" rx="22" fill="${c}"/><rect x="240" y="175" width="120" height="120" rx="14" fill="${light}" opacity="0.5"/><rect x="230" y="300" width="14" height="160" rx="4" fill="${WOOD}"/><rect x="356" y="300" width="14" height="160" rx="4" fill="${WOOD}"/><rect x="205" y="325" width="190" height="34" rx="9" fill="${dark}"/><rect x="215" y="359" width="14" height="100" rx="4" fill="${WOOD}"/><rect x="371" y="359" width="14" height="100" rx="4" fill="${WOOD}"/>`;
    case "sideboard":
      return `<rect x="90" y="245" width="420" height="185" rx="10" fill="${c}"/><line x1="195" y1="258" x2="195" y2="418" stroke="${dark}" stroke-width="3"/><line x1="300" y1="258" x2="300" y2="418" stroke="${dark}" stroke-width="3"/><line x1="405" y1="258" x2="405" y2="418" stroke="${dark}" stroke-width="3"/><rect x="90" y="245" width="420" height="12" rx="6" fill="${light}"/>${leg(110, 430, 30)}${leg(478, 430, 30)}`;
    case "bed":
      return `<rect x="110" y="190" width="380" height="170" rx="26" fill="${dark}"/><rect x="88" y="325" width="424" height="80" rx="14" fill="#f4f1ea"/><rect x="140" y="300" width="130" height="50" rx="18" fill="#fbf9f4"/><rect x="330" y="300" width="130" height="50" rx="18" fill="#fbf9f4"/><rect x="88" y="365" width="424" height="70" rx="14" fill="${c}"/><rect x="88" y="430" width="424" height="24" rx="6" fill="${dark}"/>`;
    case "bedside_table":
      return `<rect x="195" y="275" width="210" height="175" rx="12" fill="${c}"/><line x1="207" y1="345" x2="393" y2="345" stroke="${dark}" stroke-width="3"/><circle cx="300" cy="312" r="7" fill="${dark}"/><circle cx="300" cy="395" r="7" fill="${dark}"/><rect x="195" y="275" width="210" height="10" rx="5" fill="${light}"/>${leg(210, 448, 16)}${leg(378, 448, 16)}`;
    case "desk":
      return `<rect x="330" y="300" width="160" height="66" rx="6" fill="${dark}"/><rect x="105" y="300" width="16" height="160" rx="4" fill="${dark}"/><rect x="474" y="300" width="16" height="160" rx="4" fill="${dark}"/><rect x="85" y="276" width="430" height="28" rx="6" fill="${c}"/><circle cx="410" cy="333" r="6" fill="${light}"/>`;
    case "console_table":
      return `<rect x="125" y="300" width="14" height="158" rx="4" fill="${dark}"/><rect x="461" y="300" width="14" height="158" rx="4" fill="${dark}"/><rect x="130" y="398" width="340" height="14" rx="4" fill="${dark}"/><rect x="105" y="282" width="390" height="22" rx="6" fill="${c}"/>`;
    case "pendant_light":
      return `<line x1="300" y1="0" x2="300" y2="215" stroke="#5b5650" stroke-width="4"/><path d="M160 340 Q300 160 440 340 Z" fill="${c}"/><path d="M190 330 Q300 200 410 330 Z" fill="${light}" opacity="0.35"/><ellipse cx="300" cy="342" rx="46" ry="12" fill="#fff3cf"/>`;
    case "floor_lamp":
      return `<ellipse cx="300" cy="458" rx="80" ry="12" fill="${dark}"/><rect x="296" y="185" width="8" height="275" fill="${dark}"/><path d="M215 195 L385 195 L352 85 L248 85 Z" fill="${c}"/><path d="M215 195 L385 195 L380 180 L220 180 Z" fill="${light}"/>`;
    case "table_lamp":
      return `<ellipse cx="300" cy="392" rx="72" ry="66" fill="${c}"/><rect x="285" y="300" width="30" height="40" fill="${dark}"/><path d="M205 305 L395 305 L355 190 L245 190 Z" fill="${light}"/>`;
    case "wall_light":
      return `<rect x="110" y="190" width="44" height="130" rx="10" fill="${dark}"/><path d="M154 255 Q250 250 300 230" stroke="${dark}" stroke-width="8" fill="none"/><path d="M220 330 Q300 190 380 330 Z" fill="${c}"/><ellipse cx="300" cy="332" rx="30" ry="9" fill="#fff3cf"/>`;
    case "cushion":
      return `<rect x="150" y="190" width="300" height="270" rx="80" fill="${c}"/><rect x="170" y="210" width="260" height="230" rx="65" fill="none" stroke="${dark}" stroke-width="3" stroke-dasharray="8 7"/><rect x="190" y="225" width="120" height="40" rx="20" fill="${light}" opacity="0.6"/>`;
    case "throw":
    case "bedding": {
      const second = type === "bedding" ? "#f7f4ee" : dark;
      return `<rect x="130" y="290" width="340" height="62" rx="12" fill="${c}"/><rect x="130" y="350" width="340" height="62" rx="12" fill="${second}"/><rect x="130" y="410" width="340" height="44" rx="12" fill="${light}"/>${type === "throw" ? Array.from({ length: 9 }, (_, i) => `<line x1="${150 + i * 37}" y1="454" x2="${150 + i * 37}" y2="472" stroke="${dark}" stroke-width="3"/>`).join("") : ""}`;
    }
    case "rug":
      return `<polygon points="60,450 540,450 470,295 130,295" fill="${c}"/><polygon points="100,430 500,430 445,312 155,312" fill="none" stroke="${light}" stroke-width="6"/><polygon points="140,410 460,410 420,330 180,330" fill="${dark}" opacity="0.25"/>${Array.from({ length: 16 }, (_, i) => `<line x1="${70 + i * 30}" y1="450" x2="${70 + i * 30}" y2="466" stroke="${light}" stroke-width="3"/>`).join("")}`;
    case "mirror":
      return `<circle cx="300" cy="275" r="175" fill="${c}"/><circle cx="300" cy="275" r="152" fill="#e8ecee"/><path d="M200 210 Q260 150 330 140" stroke="#ffffff" stroke-width="14" fill="none" opacity="0.7"/>`;
    case "vase":
      return `<path d="M255 455 C190 405 200 300 268 238 L268 175 L332 175 L332 238 C400 300 410 405 345 455 Z" fill="${c}"/><path d="M268 175 L332 175 L332 190 L268 190 Z" fill="${dark}"/><path d="M235 330 C240 290 255 265 272 250" stroke="${light}" stroke-width="10" fill="none" opacity="0.6"/>`;
    default:
      return `<path d="M140 340 Q300 520 460 340 Z" fill="${c}"/><ellipse cx="300" cy="340" rx="160" ry="20" fill="${dark}"/>`;
  }
}

function productSvg(type: string, colour: string, background: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600" viewBox="0 0 600 600"><defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${shade(background, 0.35)}"/><stop offset="1" stop-color="${background}"/></linearGradient></defs><rect width="600" height="600" fill="url(#bg)"/><ellipse cx="300" cy="468" rx="230" ry="20" fill="#000" opacity="0.07"/>${productShape(type, colour)}</svg>`;
}

type ScenePalette = { wall: string; floor: string; accent: string; soft: string; timber: string };
type SceneKind = "living" | "dining" | "bedroom" | "arch" | "shelf" | "textiles" | "empty" | "study";

// A soft, simple interior: wall, floor, window light and the room's main pieces. Used for renders and inspiration.
function sceneSvg(kind: SceneKind, p: ScenePalette, width: number, height: number): string {
  const W = 1600;
  const H = 1000;
  const floorY = 700;
  const sky = `<rect x="1060" y="140" width="380" height="470" rx="6" fill="url(#sky)"/><line x1="1250" y1="140" x2="1250" y2="610" stroke="${shade(p.wall, 0.5)}" stroke-width="10"/><line x1="1060" y1="370" x2="1440" y2="370" stroke="${shade(p.wall, 0.5)}" stroke-width="10"/><polygon points="1060,1000 1500,1000 1440,700 1060,700" fill="#fffbe9" opacity="0.18"/>`;
  const plant = `<rect x="1480" y="600" width="70" height="100" rx="10" fill="${shade(p.soft, -0.3)}"/>${[0, 1, 2, 3, 4].map((i) => `<ellipse cx="${1490 + i * 14}" cy="${520 + (i % 2) * 30}" rx="26" ry="70" fill="#6f7f5e" opacity="0.9" transform="rotate(${-30 + i * 15} ${1515} 600)"/>`).join("")}`;
  const pendant = `<line x1="700" y1="0" x2="700" y2="190" stroke="#4d4843" stroke-width="4"/><path d="M610 260 Q700 150 790 260 Z" fill="${p.accent}"/><ellipse cx="700" cy="262" rx="30" ry="8" fill="#fff3cf"/>`;
  const art = `<rect x="240" y="200" width="300" height="210" fill="${shade(p.soft, 0.6)}" stroke="${p.timber}" stroke-width="10"/><circle cx="350" cy="290" r="55" fill="${p.accent}" opacity="0.8"/><rect x="380" y="300" width="120" height="80" fill="${shade(p.soft, -0.15)}"/>`;
  let body = "";
  if (kind === "living") {
    body = `${art}${pendant}<ellipse cx="700" cy="860" rx="560" ry="110" fill="${shade(p.soft, 0.25)}"/><rect x="260" y="470" width="760" height="190" rx="50" fill="${shade(p.soft, -0.2)}"/><rect x="230" y="560" width="110" height="200" rx="40" fill="${p.soft}"/><rect x="940" y="560" width="110" height="200" rx="40" fill="${p.soft}"/><rect x="320" y="600" width="640" height="120" rx="28" fill="${shade(p.soft, 0.15)}"/><rect x="390" y="510" width="150" height="110" rx="30" fill="${p.accent}" opacity="0.85"/><rect x="760" y="520" width="140" height="100" rx="30" fill="${shade(p.accent, 0.3)}"/><ellipse cx="660" cy="840" rx="220" ry="46" fill="${p.timber}"/><ellipse cx="660" cy="828" rx="220" ry="40" fill="${shade(p.timber, 0.2)}"/><rect x="1110" y="610" width="170" height="210" rx="70" fill="${p.accent}" opacity="0.7"/>${plant}`;
  } else if (kind === "dining") {
    body = `${art}<line x1="560" y1="0" x2="560" y2="200" stroke="#4d4843" stroke-width="4"/><circle cx="560" cy="250" r="55" fill="${p.accent}" opacity="0.85"/><line x1="860" y1="0" x2="860" y2="200" stroke="#4d4843" stroke-width="4"/><circle cx="860" cy="250" r="55" fill="${p.accent}" opacity="0.85"/>${[380, 560, 740, 920].map((x) => `<rect x="${x}" y="520" width="110" height="140" rx="20" fill="${shade(p.timber, -0.15)}"/>`).join("")}<rect x="300" y="640" width="840" height="34" rx="6" fill="${p.timber}"/><rect x="340" y="674" width="30" height="200" fill="${shade(p.timber, -0.25)}"/><rect x="1070" y="674" width="30" height="200" fill="${shade(p.timber, -0.25)}"/>${[360, 600, 840].map((x) => `<rect x="${x}" y="700" width="120" height="40" rx="10" fill="${shade(p.soft, -0.1)}"/>`).join("")}<ellipse cx="720" cy="630" rx="40" ry="16" fill="${shade(p.soft, 0.4)}"/>${plant}`;
  } else if (kind === "bedroom") {
    body = `<rect x="320" y="380" width="760" height="300" rx="40" fill="${shade(p.soft, -0.25)}"/><rect x="290" y="600" width="820" height="170" rx="20" fill="#f6f3ec"/><rect x="380" y="560" width="250" height="80" rx="30" fill="#fbf9f4"/><rect x="770" y="560" width="250" height="80" rx="30" fill="#fbf9f4"/><rect x="290" y="680" width="820" height="150" rx="20" fill="${p.accent}" opacity="0.85"/><rect x="140" y="600" width="130" height="150" rx="12" fill="${p.timber}"/><rect x="1130" y="600" width="130" height="150" rx="12" fill="${p.timber}"/><path d="M160 600 L250 600 L230 520 L180 520 Z" fill="${shade(p.soft, 0.4)}"/><path d="M1150 600 L1240 600 L1220 520 L1170 520 Z" fill="${shade(p.soft, 0.4)}"/><rect x="500" y="200" width="400" height="140" fill="${shade(p.soft, 0.55)}" stroke="${p.timber}" stroke-width="8"/>`;
  } else if (kind === "study") {
    body = `${art}<rect x="360" y="560" width="700" height="28" rx="6" fill="${p.timber}"/><rect x="380" y="588" width="24" height="230" fill="${shade(p.timber, -0.25)}"/><rect x="1016" y="588" width="24" height="230" fill="${shade(p.timber, -0.25)}"/><rect x="600" y="480" width="200" height="80" rx="6" fill="${shade(p.soft, -0.35)}"/><rect x="620" y="640" width="160" height="170" rx="30" fill="${p.accent}" opacity="0.8"/>${plant}`;
  } else if (kind === "arch") {
    body = `<path d="M560 ${floorY} L560 360 Q800 130 1040 360 L1040 ${floorY} Z" fill="${shade(p.wall, -0.12)}"/><rect x="640" y="520" width="320" height="24" fill="${p.timber}"/><path d="M740 520 C700 480 705 420 750 390 L750 360 L790 360 L790 390 C835 420 840 480 800 520 Z" fill="${p.accent}"/><circle cx="890" cy="490" r="30" fill="${shade(p.soft, -0.2)}"/>`;
  } else if (kind === "shelf") {
    body = `${[260, 430, 600].map((y) => `<rect x="300" y="${y}" width="1000" height="22" fill="${p.timber}"/>`).join("")}${[340, 520, 760, 980, 1150].map((x, i) => `<rect x="${x}" y="${200 + (i % 3) * 170 - 0}" width="${60 + (i % 2) * 40}" height="60" rx="${i % 2 ? 30 : 6}" fill="${i % 2 ? p.accent : shade(p.soft, -0.2)}"/>`).join("")}<ellipse cx="800" cy="900" rx="500" ry="60" fill="${shade(p.soft, 0.2)}"/>`;
  } else if (kind === "textiles") {
    body = `${[0, 1, 2, 3, 4, 5].map((i) => `<rect x="${200 + i * 200}" y="${180 + (i % 2) * 40}" width="180" height="${620 - (i % 2) * 40}" rx="16" fill="${[p.soft, p.accent, shade(p.soft, -0.2), shade(p.accent, 0.35), p.timber, shade(p.soft, 0.3)][i]}"/>`).join("")}`;
  } else {
    body = `<rect x="200" y="${floorY - 12}" width="1200" height="12" fill="${shade(p.wall, -0.2)}"/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="wall" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${shade(p.wall, 0.25)}"/><stop offset="1" stop-color="${shade(p.wall, -0.08)}"/></linearGradient><linearGradient id="floor" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${shade(p.floor, 0.1)}"/><stop offset="1" stop-color="${shade(p.floor, -0.12)}"/></linearGradient><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#eef4f6"/><stop offset="1" stop-color="#fdf6e6"/></linearGradient></defs><rect width="${W}" height="${floorY}" fill="url(#wall)"/><rect y="${floorY}" width="${W}" height="${H - floorY}" fill="url(#floor)"/>${kind === "textiles" || kind === "shelf" ? "" : sky}${body}</svg>`;
}

const PALETTES: Record<string, ScenePalette> = {
  coastal: { wall: "#e9e2d6", floor: "#c9ab86", accent: "#b9a58a", soft: "#d9cfc0", timber: "#b48a5e" },
  earthy: { wall: "#e6d9c8", floor: "#a9825f", accent: "#b5653f", soft: "#cdb79b", timber: "#8c6343" },
  sculptural: { wall: "#ece8e1", floor: "#d2c2ab", accent: "#8f9a85", soft: "#e2dbd0", timber: "#c4a27c" },
  dusk: { wall: "#ddd6cf", floor: "#9b7d64", accent: "#6f6a8a", soft: "#c9bfb5", timber: "#7d5a40" },
  sage: { wall: "#e3e5dc", floor: "#c4a98a", accent: "#7e8f73", soft: "#d6d8cb", timber: "#a88663" },
};

// ----- Invented catalogue -----

type SupplierDef = { key: string; name: string; contactName: string; orderEmail: string; phone: string; accountNumber: string; discountBps: number; leadTimeDays: number; freightNote: string; notes: string; website: string };
const SUPPLIERS: SupplierDef[] = [
  { key: "kt", name: "Kindred Timber Co", contactName: "Rosalind Achterberg", orderEmail: "orders.kindredtimber@example.com", phone: "07 5550 1182", accountNumber: "SAD-1041", discountBps: 3000, leadTimeDays: 42, freightNote: "Free metro delivery on orders over $3,000. Regional freight quoted per order.", notes: "Solid oak and walnut pieces made to order in their own workshop. Ask for finish samples before ordering.", website: "https://kindredtimber.example" },
  { key: "hh", name: "Hearth and Hollow Upholstery", contactName: "Declan Morrow", orderEmail: "trade.hearthhollow@example.com", phone: "07 5550 2047", accountNumber: "HH-88310", discountBps: 3000, leadTimeDays: 70, freightNote: "White glove delivery and placement included within 50 km.", notes: "Made to order sofas and chairs. 50% deposit on custom fabrics.", website: "https://hearthandhollow.example" },
  { key: "sb", name: "Saltbush Lighting", contactName: "Mina Okafor-Reid", orderEmail: "orders.saltbushlighting@example.com", phone: "07 5550 3391", accountNumber: "SBL-2207", discountBps: 2500, leadTimeDays: 21, freightNote: "Flat $45 freight per order.", notes: "Linen and hand blown glass lighting. Pendants come with a 3 m cord as standard.", website: "https://saltbushlighting.example" },
  { key: "ll", name: "Linen and Loom", contactName: "Harriet Vane-Ashby", orderEmail: "studio.linenandloom@example.com", phone: "07 5550 4418", accountNumber: "LL-5512", discountBps: 3500, leadTimeDays: 14, freightNote: "Free freight on trade orders over $500.", notes: "Stonewashed linen cushions, throws and bedding. Swatch cards on request.", website: "https://linenandloom.example" },
  { key: "rr", name: "Riverstone Rugs", contactName: "Theo Lindqvist", orderEmail: "trade.riverstonerugs@example.com", phone: "07 5550 5560", accountNumber: "RR-0931", discountBps: 4000, leadTimeDays: 28, freightNote: "Rugs ship rolled. Free freight over $1,500.", notes: "Hand loomed wool and jute. Custom sizes in six to eight weeks.", website: "https://riverstonerugs.example" },
  { key: "wc", name: "Wren and Clay Objects", contactName: "Saskia Brennan-Holt", orderEmail: "hello.wrenandclay@example.com", phone: "07 5550 6623", accountNumber: "WC-3304", discountBps: 4500, leadTimeDays: 10, freightNote: "Fragile items packed by hand. $25 freight per order.", notes: "Small batch ceramics, mirrors and objects for styling.", website: "https://wrenandclay.example" },
];

type VariantDef = { name: string; retail: number; trade?: number; sku: string };
type ProductDef = {
  key: string;
  supplier: string;
  name: string;
  type: string;
  category: string;
  size: [number, number, number];
  materials: string;
  colour: string;
  tint: string;
  tags: string[];
  look: string;
  description: string;
  variants: VariantDef[];
};
// Prices are whole dollars including GST, turned into cents below.
const PRODUCTS: ProductDef[] = [
  { key: "halcyon-sofa", supplier: "hh", name: "Halcyon 3 Seater Sofa", type: "sofa", category: "Sofas", size: [2300, 980, 780], materials: "Stonewashed linen, kiln dried hardwood frame, feather wrapped foam", colour: "Oatmeal", tint: "#d8ccb8", tags: ["coastal", "relaxed", "contemporary"], look: "A low, deep three seater with soft rounded arms in oatmeal linen.", description: "Deep seated with loose feather wrapped cushions and a slip cover that comes off for cleaning.", variants: [{ name: "3 Seater / Oatmeal Linen", retail: 4890, sku: "HH-HAL3-OAT" }, { name: "3 Seater / Sage Boucle", retail: 5290, sku: "HH-HAL3-SAG" }] },
  { key: "ember-sofa", supplier: "hh", name: "Ember Curved Sofa", type: "sofa", category: "Sofas", size: [2400, 1050, 760], materials: "Wool boucle, hardwood frame", colour: "Ivory", tint: "#e9e3d7", tags: ["sculptural", "modern"], look: "A sweeping curved sofa in ivory boucle with a low back.", description: "A curved form that suits open living spaces and sits well away from the wall.", variants: [{ name: "Ivory Boucle", retail: 5990, sku: "HH-EMB-IVY" }] },
  { key: "marlow-modular", supplier: "hh", name: "Marlow Modular Sofa", type: "modular_sofa", category: "Sofas", size: [3200, 1000, 740], materials: "Performance linen blend, hardwood frame", colour: "Sand", tint: "#cdb99c", tags: ["family", "relaxed"], look: "A four piece modular sofa in sand with square arms.", description: "Four modules that rearrange into a corner or a long run.", variants: [{ name: "4 Piece / Sand", retail: 7450, sku: "HH-MAR4-SND" }] },
  { key: "juniper-chair", supplier: "hh", name: "Juniper Armchair", type: "armchair", category: "Armchairs", size: [820, 860, 780], materials: "Linen, hardwood frame", colour: "Oatmeal", tint: "#d4c6ae", tags: ["coastal", "classic"], look: "A rounded armchair with a tight back in oatmeal linen.", description: "A compact reading chair with a generous seat.", variants: [{ name: "Oatmeal Linen", retail: 1890, sku: "HH-JUN-OAT" }, { name: "Rust Velvet", retail: 2090, sku: "HH-JUN-RST" }] },
  { key: "otway-chair", supplier: "hh", name: "Otway Lounge Chair", type: "armchair", category: "Armchairs", size: [760, 820, 740], materials: "Solid oak frame, cotton canvas cushions", colour: "Natural Oak and Cream", tint: "#e2d6c2", tags: ["mid century", "natural"], look: "An open oak frame lounge chair with cream cushions.", description: "A light timber frame with loose seat and back cushions.", variants: [{ name: "Natural Oak / Cream", retail: 2350, sku: "HH-OTW-NAT" }] },
  { key: "pebble-ottoman", supplier: "hh", name: "Pebble Ottoman", type: "ottoman", category: "Ottomans", size: [900, 650, 420], materials: "Wool boucle", colour: "Stone", tint: "#cfc6b8", tags: ["sculptural"], look: "A soft pebble shaped ottoman in stone boucle.", description: "Doubles as extra seating or a footrest.", variants: [{ name: "Stone Boucle", retail: 690, sku: "HH-PEB-STN" }] },
  { key: "fernhill-table", supplier: "kt", name: "Fernhill Dining Table", type: "dining_table", category: "Dining Tables", size: [2400, 1000, 750], materials: "Solid European oak, hardwax oil finish", colour: "Natural Oak", tint: "#c09a6b", tags: ["natural", "contemporary"], look: "A long solid oak dining table with chunky square legs.", description: "Made to order in solid oak. Seats eight comfortably.", variants: [{ name: "2400 / Natural Oak", retail: 5400, trade: 3780, sku: "KT-FERN-2400" }, { name: "2000 / Natural Oak", retail: 4600, trade: 3220, sku: "KT-FERN-2000" }] },
  { key: "arden-chair", supplier: "kt", name: "Arden Dining Chair", type: "dining_chair", category: "Dining Chairs", size: [480, 530, 790], materials: "Solid oak, woven paper cord seat", colour: "Natural Oak", tint: "#b8946a", tags: ["natural", "scandinavian"], look: "An oak dining chair with a curved back and woven cord seat.", description: "Light and strong, with a hand woven seat.", variants: [{ name: "Oak / Woven Seat", retail: 590, trade: 413, sku: "KT-ARD-OAK" }] },
  { key: "coastal-coffee", supplier: "kt", name: "Coastal Round Coffee Table", type: "coffee_table", category: "Coffee Tables", size: [1000, 1000, 380], materials: "Solid oak", colour: "Natural Oak", tint: "#c4a079", tags: ["coastal", "natural"], look: "A round oak coffee table on a wide pedestal base.", description: "A round top on a solid pedestal, easy to walk around.", variants: [{ name: "Natural Oak", retail: 1650, trade: 1155, sku: "KT-CST-RND" }] },
  { key: "tor-coffee", supplier: "kt", name: "Tor Travertine Coffee Table", type: "coffee_table", category: "Coffee Tables", size: [1200, 700, 350], materials: "Honed travertine", colour: "Travertine", tint: "#ddcdb3", tags: ["earthy", "sculptural"], look: "A low oval coffee table in honed travertine.", description: "Each top is unique, with natural pitting and veining.", variants: [{ name: "Honed Travertine", retail: 2250, trade: 1575, sku: "KT-TOR-TRV" }] },
  { key: "willow-side", supplier: "kt", name: "Willow Side Table", type: "side_table", category: "Side Tables", size: [450, 450, 520], materials: "Solid oak", colour: "Natural Oak", tint: "#c7a47c", tags: ["natural"], look: "A small round oak side table on a single stem.", description: "Fits beside an armchair or at the end of a sofa.", variants: [{ name: "Oak", retail: 520, trade: 364, sku: "KT-WIL-OAK" }] },
  { key: "kestrel-side", supplier: "kt", name: "Kestrel Side Table", type: "side_table", category: "Side Tables", size: [500, 500, 500], materials: "Solid American walnut", colour: "Walnut", tint: "#7a5a43", tags: ["mid century", "earthy"], look: "A round walnut side table with a tapered stem.", description: "Rich walnut with an oiled finish.", variants: [{ name: "Walnut", retail: 640, trade: 448, sku: "KT-KES-WAL" }] },
  { key: "ridge-sideboard", supplier: "kt", name: "Ridge Sideboard", type: "sideboard", category: "Sideboards", size: [2000, 450, 780], materials: "Solid oak, fluted doors", colour: "Natural Oak", tint: "#bd9a70", tags: ["contemporary", "natural"], look: "A long oak sideboard with four fluted doors.", description: "Four doors with adjustable shelves behind.", variants: [{ name: "2000 / Oak", retail: 3950, trade: 2765, sku: "KT-RDG-2000" }] },
  { key: "laurel-bed", supplier: "kt", name: "Laurel Bed", type: "bed", category: "Beds", size: [1690, 2150, 1100], materials: "Solid oak frame, upholstered linen bedhead", colour: "Natural Oak and Flax", tint: "#cdb894", tags: ["calm", "natural"], look: "An oak bed with a tall upholstered linen bedhead.", description: "Slatted base, no box spring needed.", variants: [{ name: "Queen / Oak", retail: 3200, trade: 2240, sku: "KT-LAU-Q" }, { name: "King / Oak", retail: 3600, trade: 2520, sku: "KT-LAU-K" }] },
  { key: "laurel-bedside", supplier: "kt", name: "Laurel Bedside Table", type: "bedside_table", category: "Bedside Tables", size: [500, 420, 560], materials: "Solid oak", colour: "Natural Oak", tint: "#c3a077", tags: ["natural"], look: "A two drawer oak bedside table with rounded edges.", description: "Two soft close drawers.", variants: [{ name: "Oak", retail: 780, trade: 546, sku: "KT-LAU-BS" }] },
  { key: "banksia-desk", supplier: "kt", name: "Banksia Writing Desk", type: "desk", category: "Desks", size: [1400, 650, 750], materials: "Solid oak", colour: "Natural Oak", tint: "#c29d72", tags: ["natural", "classic"], look: "An oak writing desk with a single drawer on the right.", description: "Cable cut out at the back for a tidy desk.", variants: [{ name: "Oak", retail: 2150, trade: 1505, sku: "KT-BNK-DSK" }] },
  { key: "calder-console", supplier: "kt", name: "Calder Console", type: "console_table", category: "Console Tables", size: [1400, 380, 800], materials: "Solid walnut", colour: "Walnut", tint: "#7f5d45", tags: ["mid century"], look: "A slim walnut console with a low shelf.", description: "Narrow enough for most entries.", variants: [{ name: "Walnut", retail: 1890, trade: 1323, sku: "KT-CAL-WAL" }] },
  { key: "dune-pendant", supplier: "sb", name: "Dune Pendant", type: "pendant_light", category: "Pendant Lights", size: [600, 600, 380], materials: "Linen shade, brass fittings", colour: "Natural Linen", tint: "#e0d3bd", tags: ["coastal", "soft"], look: "A wide domed linen pendant with a soft glow.", description: "Takes an E27 LED globe. 3 m cord as standard.", variants: [{ name: "Large / Natural Linen", retail: 890, sku: "SB-DUN-L" }, { name: "Small / Natural Linen", retail: 620, sku: "SB-DUN-S" }] },
  { key: "orb-pendant", supplier: "sb", name: "Orb Glass Pendant", type: "pendant_light", category: "Pendant Lights", size: [350, 350, 350], materials: "Hand blown glass, brushed brass", colour: "Smoke", tint: "#9c948a", tags: ["modern", "earthy"], look: "A round smoked glass pendant on a brass cord grip.", description: "Hand blown, so each one varies slightly.", variants: [{ name: "Smoke", retail: 740, sku: "SB-ORB-SMK" }] },
  { key: "coil-floor-lamp", supplier: "sb", name: "Coil Floor Lamp", type: "floor_lamp", category: "Floor Lamps", size: [450, 450, 1600], materials: "Powder coated steel, linen shade", colour: "Bronze and Linen", tint: "#cbb79a", tags: ["contemporary"], look: "A slim bronze floor lamp with a tapered linen shade.", description: "Foot switch on the cord.", variants: [{ name: "Bronze / Linen", retail: 980, sku: "SB-COIL-FL" }] },
  { key: "hollow-lamp", supplier: "sb", name: "Hollow Table Lamp", type: "table_lamp", category: "Table Lamps", size: [380, 380, 560], materials: "Glazed ceramic base, linen shade", colour: "Sand Glaze", tint: "#c9ae8c", tags: ["earthy", "soft"], look: "A round sand glazed ceramic lamp with a linen shade.", description: "In line dimmer on the cord.", variants: [{ name: "Sand Glaze", retail: 420, sku: "SB-HOL-SND" }] },
  { key: "arc-wall-light", supplier: "sb", name: "Arc Wall Light", type: "wall_light", category: "Wall Lights", size: [300, 320, 280], materials: "Brushed brass, linen shade", colour: "Brass", tint: "#c8a865", tags: ["classic"], look: "A brass wall light with a curved arm and small linen shade.", description: "Hard wired. Needs an electrician to install.", variants: [{ name: "Brushed Brass", retail: 360, sku: "SB-ARC-BR" }] },
  { key: "linen-cushion", supplier: "ll", name: "Stonewashed Linen Cushion", type: "cushion", category: "Cushions", size: [500, 500, 150], materials: "Stonewashed linen, feather insert", colour: "Oatmeal", tint: "#d6c8b0", tags: ["coastal", "relaxed"], look: "A square stonewashed linen cushion.", description: "50 by 50 cm with a feather insert.", variants: [{ name: "Oatmeal", retail: 129, sku: "LL-CUS-OAT" }, { name: "Rust", retail: 129, sku: "LL-CUS-RST" }, { name: "Sage", retail: 129, sku: "LL-CUS-SAG" }] },
  { key: "waffle-throw", supplier: "ll", name: "Waffle Throw", type: "throw", category: "Throws", size: [1300, 1800, 10], materials: "Cotton waffle weave", colour: "Clay", tint: "#c08f72", tags: ["relaxed"], look: "A clay coloured waffle weave throw with fringed ends.", description: "Soft cotton waffle, machine washable.", variants: [{ name: "Clay", retail: 189, sku: "LL-WAF-CLY" }] },
  { key: "linen-quilt", supplier: "ll", name: "Linen Quilt Cover Set", type: "bedding", category: "Bedding", size: [2100, 2100, 20], materials: "Stonewashed linen", colour: "Natural", tint: "#d9ccb6", tags: ["calm", "natural"], look: "A natural stonewashed linen quilt cover with two pillowcases.", description: "Quilt cover and two standard pillowcases.", variants: [{ name: "Queen / Natural", retail: 349, sku: "LL-QLT-Q" }, { name: "King / Natural", retail: 399, sku: "LL-QLT-K" }] },
  { key: "tidal-rug", supplier: "rr", name: "Tidal Wool Rug", type: "rug", category: "Rugs", size: [3000, 2000, 15], materials: "Hand loomed New Zealand wool", colour: "Oat", tint: "#dccfba", tags: ["coastal", "calm"], look: "A large oat wool rug with a subtle tonal border.", description: "Hand loomed, with a tonal border.", variants: [{ name: "3000 x 2000 / Oat", retail: 2450, sku: "RR-TID-3020" }, { name: "3500 x 2500 / Oat", retail: 3290, sku: "RR-TID-3525" }] },
  { key: "ochre-jute-rug", supplier: "rr", name: "Ochre Jute Rug", type: "rug", category: "Rugs", size: [3500, 2500, 12], materials: "Jute and wool blend", colour: "Ochre", tint: "#c79a5b", tags: ["earthy", "textured"], look: "A chunky ochre jute and wool rug.", description: "Hard wearing, good for busy rooms.", variants: [{ name: "2500 x 3500 / Ochre", retail: 1390, sku: "RR-OJT-2535" }] },
  { key: "shoreline-mirror", supplier: "wc", name: "Shoreline Round Mirror", type: "mirror", category: "Mirrors", size: [900, 40, 900], materials: "Solid oak frame, bevelled glass", colour: "Natural Oak", tint: "#bf9b70", tags: ["coastal", "natural"], look: "A round mirror with a wide oak frame.", description: "Hangs from a single cleat.", variants: [{ name: "900 / Oak", retail: 690, sku: "WC-SHR-900" }] },
  { key: "ripple-vase", supplier: "wc", name: "Ripple Ceramic Vase", type: "vase", category: "Vases", size: [220, 220, 360], materials: "Glazed stoneware", colour: "Sea Salt", tint: "#d7d9d0", tags: ["coastal", "handmade"], look: "A tall rippled stoneware vase in a sea salt glaze.", description: "Hand thrown, watertight.", variants: [{ name: "Sea Salt", retail: 149, sku: "WC-RIP-SS" }] },
  { key: "glaze-bowl", supplier: "wc", name: "Tidepool Glaze Bowl", type: "decor_object", category: "Decor", size: [380, 380, 120], materials: "Glazed stoneware", colour: "Moss", tint: "#8f9a7a", tags: ["earthy", "handmade"], look: "A wide shallow bowl in a moss green glaze.", description: "For keys at the door or fruit on the bench.", variants: [{ name: "Moss", retail: 95, sku: "WC-TDP-MS" }] },
];

const BACKGROUNDS = ["#ece6dc", "#e8e4dd", "#efe9e1", "#e6e1d8", "#ebe5dd"];

// Writes the product pictures under public/learn/demo the first time. They are committed, so later runs only read them.
export async function ensureProductImages(): Promise<{ file: string; bytes: number }[]> {
  mkdirSync(IMAGE_DIR, { recursive: true });
  const out: { file: string; bytes: number }[] = [];
  for (const [i, p] of PRODUCTS.entries()) {
    const file = path.join(IMAGE_DIR, `${p.key}.webp`);
    if (!existsSync(file)) writeFileSync(file, await toWebp(productSvg(p.type, p.tint, BACKGROUNDS[i % BACKGROUNDS.length]), 80));
    out.push({ file, bytes: readFileSync(file).byteLength });
  }
  return out;
}

// ----- The seed -----

export async function seedLearnDemo(): Promise<LearnDemo> {
  const { db } = await import("../lib/db");
  const s = await import("../lib/db/schema");
  const { and, eq, inArray, ne } = await import("drizzle-orm");
  const { del, list, put } = await import("@vercel/blob");
  const { defaultProposalSettings, defaultTerms, defaultTypes } = await import("../lib/proposals/defaults");
  const { libraryToSave, proposalSettingsFrom } = await import("../lib/proposals/settings");
  const { newAgreementContent, renderAgreement } = await import("../lib/proposals/render");
  const { suggestFee } = await import("../lib/proposals/fees");
  const { documentHash } = await import("../lib/signatures/document");

  if (!process.env.BLOB_READ_WRITE_TOKEN) throw new Error("BLOB_READ_WRITE_TOKEN is not set");

  // 1. The two demo team members. Same ids across runs.
  async function upsertUser(email: string, name: string): Promise<string> {
    const [existing] = await db.select({ id: s.users.id }).from(s.users).where(eq(s.users.email, email)).limit(1);
    if (existing) {
      await db.update(s.users).set({ name, emailVerified: true, updatedAt: new Date() }).where(eq(s.users.id, existing.id));
      return existing.id;
    }
    const id = randomUUID();
    await db.insert(s.users).values({ id, email, name, emailVerified: true });
    return id;
  }
  const adminId = await upsertUser(DEMO_ADMIN_EMAIL, "Avery Demo");
  const designerId = await upsertUser(DEMO_DESIGNER_EMAIL, "Jordan Demo");

  // 2. Find the demo studio, and stop if the demo people belong anywhere else.
  const [existingStudio] = await db.select({ id: s.studios.id }).from(s.studios).where(eq(s.studios.slug, DEMO_SLUG)).limit(1);
  const studioId = existingStudio?.id ?? randomUUID();
  const elsewhere = await db
    .select({ studioId: s.memberships.studioId })
    .from(s.memberships)
    .where(and(inArray(s.memberships.userId, [adminId, designerId]), ne(s.memberships.studioId, studioId)));
  if (elsewhere.length) throw new Error("A demo user belongs to a studio other than the demo studio. Not touching it: sort that out by hand first.");

  // 3. Wipe the demo studio: its files first, then the studio row, which removes everything that hangs off it.
  if (existingStudio) {
    const prefix = `studios/${studioId}/`;
    let cursor: string | undefined;
    do {
      const page = await list({ prefix, cursor, limit: 1000 });
      const urls = page.blobs.filter((b) => b.pathname.startsWith(prefix)).map((b) => b.url);
      if (urls.length) await del(urls);
      cursor = page.hasMore ? page.cursor : undefined;
    } while (cursor);
    await db.delete(s.studios).where(and(eq(s.studios.id, studioId), eq(s.studios.slug, DEMO_SLUG)));
  }

  // 4. The studio again, with the same id, and its settings.
  await db.insert(s.studios).values({ id: studioId, name: DEMO_NAME, slug: DEMO_SLUG, createdAt: at(-400) });
  await db.insert(s.studioBranding).values({ studioId, logoUrl: "/brand/studio-anju-logo.png", logoOnDarkUrl: "/brand/studio-anju-logo-white.png", markUrl: "/brand/studio-anju-mark.png" });
  await db.insert(s.memberships).values([
    { studioId, userId: adminId, role: "studio_admin", createdAt: at(-400) },
    { studioId, userId: designerId, role: "designer", createdAt: at(-300) },
  ]);
  const people = { [adminId]: "Avery Demo", [designerId]: "Jordan Demo" };

  const studioParty = {
    legalName: "Studio Anju Demo Pty Ltd",
    abn: "12 345 678 901",
    address: "Level 2, 8 Paperbark Arcade, Fernhill QLD",
    phone: "07 5550 0100",
    email: "hello@studioanjudemo.example",
    website: "studioanjudemo.example",
    contactLines: ["Avery Demo, Principal Designer, 0491 570 156", "Jordan Demo, Interior Designer, 0491 570 157"],
    signatories: ["Avery Demo"],
  };
  const feeRules = defaultProposalSettings.feeRules;
  const [proposalRow] = await db
    .insert(s.studioProposalSettings)
    .values({
      studioId,
      studio: studioParty,
      hourlyRateCents: 180_00,
      revisionRounds: 2,
      expiryDays: 14,
      // No signing reminders, so nothing is ever emailed about the demo proposals.
      feeRules: { ...feeRules, terms: defaultTerms, depositBps: 5000, balanceBusinessDays: 10, sending: { message: "", reminderDays: 0 }, setup: { fees: true, payment: true, types: true, terms: true } } as typeof feeRules,
      projectText: defaultProposalSettings.projectText,
      feeText: defaultProposalSettings.feeText,
      clauses: libraryToSave(defaultProposalSettings.clauses),
      types: defaultTypes,
      updatedBy: adminId,
    })
    .returning();
  const proposalSettings = proposalSettingsFrom(proposalRow);
  await db.insert(s.studioFinanceSettings).values({ studioId, gstRegistered: true, basPeriod: "quarterly", paymentTermsDays: 14, depositPercentBps: 5000, updatedBy: adminId });
  await db.insert(s.studioTimeSettings).values({ studioId, hourlyRateCents: 180_00, revisionRoundsIncluded: 2, updatedBy: adminId });
  await db.insert(s.studioCashflowSettings).values({ studioId, openingBalanceCents: 48_250_00, openingBalanceDate: day(-1), updatedBy: adminId });
  // Project codes SA-0001 to SA-0004 are used below, so new projects carry on from 5. No AI drafted replies.
  await db.insert(s.studioMailSettings).values({ studioId, codePrefix: "SA", nextCodeNumber: 5, aiDrafts: false, updatedBy: adminId });

  // Every address in the demo studio is unsubscribed from optional messages, as a second guard on top of the
  // invented addresses, so no reminder or summary is ever sent from it.
  const quietAddresses = [DEMO_ADMIN_EMAIL, DEMO_DESIGNER_EMAIL, "harper.whitfield@example.com", "imogen.thrale@example.com", "nadia.brennick@example.com", "oskar.valtonen@example.com", "priya.castellan@example.com", "tobias.fenwick@example.com", "ashdown.family@example.com", "elodie.marsh@example.com"];
  await db.insert(s.messagePreferences).values(quietAddresses.map((address) => ({ studioId, channel: "email", address, kind: "*", subscribed: false, method: "studio", changedBy: adminId })));

  // 5. Suppliers and the catalogue.
  const supplierIds = new Map<string, string>();
  await db.insert(s.suppliers).values(
    SUPPLIERS.map((sup) => {
      const id = randomUUID();
      supplierIds.set(sup.key, id);
      return { id, studioId, name: sup.name, website: sup.website, contactName: sup.contactName, orderEmail: sup.orderEmail, phone: sup.phone, accountNumber: sup.accountNumber, notes: sup.notes, defaultDiscountBps: sup.discountBps, leadTimeDays: sup.leadTimeDays, freightNote: sup.freightNote, createdAt: at(-380) };
    }),
  );
  await db.insert(s.pricingRules).values({ studioId, supplierId: supplierIds.get("hh")!, matchType: "category", matchValue: "Armchairs", discountBps: 3500 });

  await ensureProductImages();
  type Variant = { id: string; productId: string; name: string; retail: number; trade: number | null; cost: number; sku: string };
  const productIds = new Map<string, string>();
  const variants = new Map<string, Variant[]>();
  const productRows: (typeof s.products.$inferInsert)[] = [];
  const variantRows: (typeof s.productVariants.$inferInsert)[] = [];
  for (const [i, p] of PRODUCTS.entries()) {
    const id = randomUUID();
    productIds.set(p.key, id);
    const sup = SUPPLIERS.find((x) => x.key === p.supplier)!;
    const discount = p.supplier === "hh" && p.category === "Armchairs" ? 3500 : sup.discountBps;
    const created = at(-360 + i * 7);
    productRows.push({
      id,
      studioId,
      supplierId: supplierIds.get(p.supplier)!,
      externalId: p.key,
      name: p.name,
      brand: sup.name,
      category: p.category,
      description: p.description,
      imageUrl: `/learn/demo/${p.key}.webp`,
      imageBlobPathname: `studios/${studioId}/products/${id}.webp`,
      imageContentType: "image/webp",
      // Marked as already copied and described, so no background job tries to fetch or describe these.
      imageCheckedAt: created,
      sizeCheckedAt: created,
      widthMm: p.size[0],
      depthMm: p.size[1],
      heightMm: p.size[2],
      materials: p.materials,
      colour: p.colour,
      source: "manual",
      lastSeenAt: at(-2),
      productType: p.type,
      placeable: true,
      styleTags: p.tags,
      lookDescription: p.look,
      lookedAt: created,
      createdAt: created,
      updatedAt: at(-30 + (i % 20)),
    });
    const list: Variant[] = p.variants.map((v) => {
      const retail = v.retail * 100;
      const trade = v.trade != null ? v.trade * 100 : null;
      const cost = trade ?? Math.round((retail * (10_000 - discount)) / 10_000);
      return { id: randomUUID(), productId: id, name: v.name, retail, trade, cost, sku: v.sku };
    });
    variants.set(p.key, list);
    for (const v of list) variantRows.push({ id: v.id, studioId, productId: id, externalId: v.sku, sku: v.sku, name: v.name, retailCents: v.retail, tradeCents: v.trade, available: true, updatedAt: at(-30 + (i % 20)) });
  }
  await db.insert(s.products).values(productRows);
  await db.insert(s.productVariants).values(variantRows);
  await db.insert(s.priceSnapshots).values(variantRows.map((v) => ({ studioId, variantId: v.id!, retailCents: v.retailCents, tradeCents: v.tradeCents, source: "manual" as const, capturedAt: at(-90) })));
  // The product pictures go into the private store, which is how the app serves its own copies everywhere.
  await Promise.all(
    PRODUCTS.map((p) =>
      put(`studios/${studioId}/products/${productIds.get(p.key)}.webp`, readFileSync(path.join(IMAGE_DIR, `${p.key}.webp`)), { access: "private", contentType: "image/webp", addRandomSuffix: false, allowOverwrite: true }),
    ),
  );
  const v = (key: string, index = 0) => {
    const found = variants.get(key)?.[index];
    if (!found) throw new Error(`No variant ${key} ${index}`);
    return found;
  };
  const productName = (key: string) => PRODUCTS.find((p) => p.key === key)!.name;
  const supplierOf = (key: string) => SUPPLIERS.find((x) => x.key === PRODUCTS.find((p) => p.key === key)!.supplier)!;

  // 6. Clients and projects.
  const ids = {
    whitfield: randomUUID(),
    thrale: randomUUID(),
    brennick: randomUUID(),
    valtonen: randomUUID(),
    hero: randomUUID(),
    saltwater: randomUUID(),
    banksia: randomUUID(),
    ironbark: randomUUID(),
  };
  await db.insert(s.clients).values([
    { id: ids.whitfield, studioId, name: "Harper and Lee Whitfield", email: "harper.whitfield@example.com", phone: "0491 570 313", address: "12 Wattlebird Lane, Fernhill QLD", notes: "Two young kids and a greyhound called Biscuit. Harper prefers email, Lee prefers a call after 5pm.", createdAt: at(-60) },
    { id: ids.thrale, studioId, name: "Imogen Thrale", email: "imogen.thrale@example.com", phone: "0491 570 737", address: "3 Saltwater Point Road, Saltwater Point QLD", notes: "Holiday house, mostly used on weekends. Wants it finished before Easter.", createdAt: at(-6) },
    { id: ids.brennick, studioId, name: "Nadia and Sol Brennick", email: "nadia.brennick@example.com", phone: "0491 571 266", address: "Unit 14, 40 Banksia Rise, Banksia Rise QLD", notes: "Downsizing from a family home. Keeping their walnut dining chairs.", createdAt: at(-35) },
    { id: ids.valtonen, studioId, name: "Oskar Valtonen", email: "oskar.valtonen@example.com", phone: "0491 571 491", address: "27 Ironbark Ridge, Ironbark Ridge QLD", notes: "Works from home three days a week.", createdAt: at(-120) },
  ]);
  await db.insert(s.projects).values([
    {
      id: ids.hero,
      studioId,
      clientId: ids.whitfield,
      name: "Wattlebird Lane Residence",
      stage: "presentation",
      siteAddress: "12 Wattlebird Lane, Fernhill QLD",
      brief:
        "Furnish and style the ground floor of a newly renovated 1950s weatherboard home for a family of four. The living and dining rooms open onto a north facing deck, so the clients want the inside to feel like an extension of the garden: warm timber, soft natural linens and nothing too precious. They entertain often and want the dining table to seat eight. The main bedroom should feel calm and hotel like.",
      scope: "Living room, dining room, main bedroom, study and entry. Furniture, lighting, rugs, soft furnishings and styling. Joinery and paint colours were finished by the builder and are out of scope.",
      constraints: "Kid and dog friendly fabrics in the living room. Dining table must arrive before the family's Christmas lunch on 20 December next year. Existing timber floors stay. No glass coffee tables.",
      budgetCents: 68_000_00,
      gstInclusive: true,
      targetMarginBps: 2800,
      sellPolicy: "retail",
      startDate: day(-45),
      targetDate: day(75),
      code: "SA-0003",
      createdBy: adminId,
      assignedTo: designerId,
      createdAt: at(-45),
      updatedAt: at(-1),
    },
    { id: ids.saltwater, studioId, clientId: ids.thrale, name: "Saltwater Point Cottage", stage: "brief", siteAddress: "3 Saltwater Point Road, Saltwater Point QLD", brief: "A relaxed holiday cottage that sleeps six. Light, durable and easy to clean after a day at the beach.", scope: "Open plan kitchen and living, main bedroom and bunk room.", constraints: "Salt air: avoid raw brass and untreated steel outdoors.", budgetCents: 42_000_00, targetMarginBps: 2500, startDate: day(-5), targetDate: day(110), code: "SA-0004", createdBy: adminId, assignedTo: designerId, createdAt: at(-5), updatedAt: at(-2) },
    { id: ids.banksia, studioId, clientId: ids.brennick, name: "Banksia Rise Apartment", stage: "selection", siteAddress: "Unit 14, 40 Banksia Rise, Banksia Rise QLD", brief: "A two bedroom apartment for empty nesters. Warm, a little moody, with room for grandchildren to visit.", scope: "Living, dining and guest bedroom.", constraints: "Lift is 2.1 m deep, so sofas must come in sections.", budgetCents: 36_000_00, targetMarginBps: 2500, startDate: day(-30), targetDate: day(60), code: "SA-0002", createdBy: adminId, assignedTo: adminId, createdAt: at(-30), updatedAt: at(-3) },
    { id: ids.ironbark, studioId, clientId: ids.valtonen, name: "Ironbark Ridge Terrace", stage: "ordering", siteAddress: "27 Ironbark Ridge, Ironbark Ridge QLD", brief: "Living room and main bedroom refresh in a terrace house, plus a proper home office.", scope: "Living room and main bedroom furniture, rugs and lighting.", constraints: "Narrow stair: check every large piece fits.", budgetCents: 28_000_00, targetMarginBps: 2500, startDate: day(-110), targetDate: day(20), code: "SA-0001", createdBy: adminId, assignedTo: designerId, createdAt: at(-110), updatedAt: at(-4) },
  ]);
  await db.insert(s.projectFeeSettings).values([
    { projectId: ids.hero, studioId, designFeeCents: 8_000_00, hoursAllowedMinutes: 48 * 60, hourlyRateCents: 180_00, revisionRoundsIncluded: 2, updatedBy: adminId },
    { projectId: ids.ironbark, studioId, designFeeCents: 4_500_00, hoursAllowedMinutes: 28 * 60, hourlyRateCents: 180_00, revisionRoundsIncluded: 2, updatedBy: adminId },
  ]);
  await db.insert(s.projectCashflowPlans).values([
    { projectId: ids.hero, studioId, stillToInvoiceDate: day(30), designFeeBalanceDate: day(18), updatedBy: adminId },
    { projectId: ids.ironbark, studioId, stillToInvoiceDate: day(21), designFeeSettled: true, updatedBy: adminId },
  ]);

  // 7. Rooms.
  type RoomDef = { id: string; projectId: string; name: string; type: string; size: [number, number, number]; budget: number; notes?: string };
  const room = (projectId: string, name: string, type: string, size: [number, number, number], budget: number, notes?: string): RoomDef => ({ id: randomUUID(), projectId, name, type, size, budget, notes });
  const living = room(ids.hero, "Living Room", "Living", [6200, 4800, 2700], 24_000, "North facing, opens to the deck through double doors. TV on the west wall.");
  const dining = room(ids.hero, "Dining Room", "Dining", [4800, 4200, 2700], 16_000, "Seats eight. Pendants centred over the table.");
  const bedroom = room(ids.hero, "Main Bedroom", "Bedroom", [4200, 3900, 2700], 12_000, "Queen bed, morning sun.");
  const study = room(ids.hero, "Study", "Study", [3200, 3000, 2700], 6_000);
  const entry = room(ids.hero, "Entry", "Entry", [2400, 1800, 2700], 4_500);
  const swLiving = room(ids.saltwater, "Kitchen and Living", "Living", [7800, 5200, 2600], 22_000);
  const swBed = room(ids.saltwater, "Main Bedroom", "Bedroom", [3800, 3600, 2600], 9_000);
  const swBunk = room(ids.saltwater, "Bunk Room", "Bedroom", [3400, 3000, 2600], 6_000);
  const bkLiving = room(ids.banksia, "Living Room", "Living", [5200, 4200, 2550], 16_000);
  const bkDining = room(ids.banksia, "Dining", "Dining", [3600, 3200, 2550], 8_000);
  const bkGuest = room(ids.banksia, "Guest Bedroom", "Bedroom", [3300, 3100, 2550], 6_000);
  const ibLiving = room(ids.ironbark, "Living Room", "Living", [5000, 4100, 2900], 15_000);
  const ibBed = room(ids.ironbark, "Main Bedroom", "Bedroom", [4000, 3600, 2900], 9_000);
  const allRooms = [living, dining, bedroom, study, entry, swLiving, swBed, swBunk, bkLiving, bkDining, bkGuest, ibLiving, ibBed];
  await db.insert(s.rooms).values(
    allRooms.map((r) => ({ id: r.id, studioId, projectId: r.projectId, name: r.name, type: r.type, lengthMm: r.size[0], widthMm: r.size[1], heightMm: r.size[2], budgetCents: r.budget * 100, notes: r.notes ?? null, sortOrder: allRooms.filter((x) => x.projectId === r.projectId).indexOf(r) })),
  );

  // 8. Selections.
  type Opt = { key: string; index?: number; selected?: boolean; fit?: number; reason?: string };
  type SlotDef = { id: string; room: RoomDef; name: string; quantity: number; scheduleType: string; category: string; code: string; options: Opt[]; searchTerms?: string; notes?: string };
  const slots: SlotDef[] = [];
  const slot = (r: RoomDef, name: string, quantity: number, scheduleType: string, category: string, code: string, options: Opt[], extra: { searchTerms?: string; notes?: string } = {}) => {
    const def = { id: randomUUID(), room: r, name, quantity, scheduleType, category, code, options, ...extra };
    slots.push(def);
    return def;
  };
  const sofaSlot = slot(living, "Sofa", 1, "ffe", "furniture", "FF-01", [{ key: "halcyon-sofa", selected: true, fit: 92, reason: "Deep, forgiving seat in a washable linen that suits the kids and the dog." }, { key: "ember-sofa", fit: 74, reason: "Beautiful shape but boucle will not love the dog." }, { key: "marlow-modular", fit: 68 }], { notes: "Slip cover so it can be washed." });
  const armchairSlot = slot(living, "Armchair", 2, "ffe", "furniture", "FF-02", [{ key: "juniper-chair", selected: true, fit: 88, reason: "Matches the sofa linen and tucks into the reading corner." }, { key: "otway-chair", fit: 80 }]);
  const coffeeSlot = slot(living, "Coffee Table", 1, "ffe", "furniture", "FF-03", [{ key: "coastal-coffee", selected: true, fit: 90, reason: "Round, so no sharp corners at toddler height." }, { key: "tor-coffee", fit: 72 }]);
  slot(living, "Side Table", 1, "ffe", "furniture", "FF-04", [{ key: "willow-side", fit: 84 }, { key: "kestrel-side", fit: 76 }], { notes: "Client deciding between oak and walnut." });
  const livingRug = slot(living, "Rug", 1, "ffe", "rug", "RG-01", [{ key: "tidal-rug", selected: true, fit: 89, reason: "Large enough for all front legs to sit on it." }, { key: "ochre-jute-rug", fit: 70 }]);
  const livingPendant = slot(living, "Pendant Light", 1, "lighting", "lighting", "LT-01", [{ key: "dune-pendant", selected: true, fit: 91 }]);
  slot(living, "Floor Lamp", 1, "lighting", "lighting", "LT-02", [], { searchTerms: "linen shade floor lamp bronze", notes: "Reading light beside the armchairs." });
  const cushionSlot = slot(living, "Cushions", 4, "ffe", "accessory", "AC-01", [{ key: "linen-cushion", selected: true, fit: 85 }]);
  const throwSlot = slot(living, "Throw", 1, "ffe", "accessory", "AC-02", [{ key: "waffle-throw", selected: true, fit: 82 }]);
  const tableSlot = slot(dining, "Dining Table", 1, "ffe", "furniture", "FF-05", [{ key: "fernhill-table", selected: true, fit: 94, reason: "Seats eight, solid oak that can be sanded back in ten years." }, { key: "fernhill-table", index: 1, fit: 78 }], { notes: "Made to order. Must arrive before Christmas lunch." });
  const chairSlot = slot(dining, "Dining Chair", 8, "ffe", "furniture", "FF-06", [{ key: "arden-chair", selected: true, fit: 90 }]);
  const diningPendant = slot(dining, "Pendant Light", 2, "lighting", "lighting", "LT-03", [{ key: "orb-pendant", selected: true, fit: 86 }, { key: "dune-pendant", index: 1, fit: 74 }]);
  slot(dining, "Sideboard", 1, "ffe", "furniture", "FF-07", [{ key: "ridge-sideboard", fit: 83 }], { notes: "Waiting on the client to measure the wall between the windows." });
  const bedSlot = slot(bedroom, "Bed", 1, "ffe", "furniture", "FF-08", [{ key: "laurel-bed", selected: true, fit: 90 }, { key: "laurel-bed", index: 1, fit: 70 }]);
  const bedsideSlot = slot(bedroom, "Bedside Table", 2, "ffe", "furniture", "FF-09", [{ key: "laurel-bedside", selected: true, fit: 88 }]);
  const lampSlot = slot(bedroom, "Table Lamp", 2, "lighting", "lighting", "LT-04", [{ key: "hollow-lamp", selected: true, fit: 86 }]);
  slot(bedroom, "Rug", 1, "ffe", "rug", "RG-02", [{ key: "ochre-jute-rug", fit: 71 }, { key: "tidal-rug", index: 1, fit: 82 }]);
  slot(bedroom, "Quilt Cover Set", 1, "ffe", "accessory", "AC-03", [{ key: "linen-quilt", selected: true, fit: 84 }]);
  slot(study, "Writing Desk", 1, "ffe", "furniture", "FF-10", [{ key: "banksia-desk", selected: true, fit: 87 }]);
  slot(study, "Desk Chair", 1, "ffe", "furniture", "FF-11", [], { searchTerms: "upholstered desk chair oak", notes: "Needs to be comfortable for a full working day." });
  slot(study, "Wall Light", 1, "lighting", "lighting", "LT-05", [{ key: "arc-wall-light", selected: true, fit: 80 }]);
  slot(entry, "Console", 1, "ffe", "furniture", "FF-12", [{ key: "calder-console", selected: true, fit: 85 }]);
  slot(entry, "Round Mirror", 1, "ffe", "accessory", "AC-04", [{ key: "shoreline-mirror", selected: true, fit: 88 }]);
  slot(entry, "Vase", 1, "ffe", "accessory", "AC-05", [{ key: "ripple-vase", selected: true, fit: 80 }, { key: "glaze-bowl", fit: 70 }]);
  // The other projects.
  slot(bkLiving, "Sofa", 1, "ffe", "furniture", "FF-01", [{ key: "ember-sofa", selected: true, fit: 88 }, { key: "marlow-modular", fit: 66 }], { notes: "Comes in two sections for the lift." });
  slot(bkLiving, "Armchair", 1, "ffe", "furniture", "FF-02", [{ key: "juniper-chair", index: 1, selected: true, fit: 84 }]);
  slot(bkLiving, "Rug", 1, "ffe", "rug", "RG-01", [{ key: "ochre-jute-rug", selected: true, fit: 86 }]);
  slot(bkDining, "Dining Table", 1, "ffe", "furniture", "FF-03", [{ key: "fernhill-table", index: 1, fit: 80 }]);
  slot(bkDining, "Pendant Light", 1, "lighting", "lighting", "LT-01", [{ key: "orb-pendant", fit: 82 }]);
  slot(bkGuest, "Bed", 1, "ffe", "furniture", "FF-04", [{ key: "laurel-bed", selected: true, fit: 80 }]);
  const ibSofa = slot(ibLiving, "Sofa", 1, "ffe", "furniture", "FF-01", [{ key: "marlow-modular", selected: true, fit: 90 }]);
  const ibChair = slot(ibLiving, "Lounge Chair", 2, "ffe", "furniture", "FF-02", [{ key: "otway-chair", selected: true, fit: 88 }]);
  slot(ibLiving, "Coffee Table", 1, "ffe", "furniture", "FF-03", [{ key: "tor-coffee", selected: true, fit: 84 }]);
  slot(ibLiving, "Rug", 1, "ffe", "rug", "RG-01", [{ key: "tidal-rug", index: 1, selected: true, fit: 86 }]);
  slot(ibLiving, "Floor Lamp", 1, "lighting", "lighting", "LT-01", [{ key: "coil-floor-lamp", selected: true, fit: 85 }]);
  slot(ibBed, "Bed", 1, "ffe", "furniture", "FF-04", [{ key: "laurel-bed", index: 1, selected: true, fit: 88 }]);
  slot(ibBed, "Bedside Table", 2, "ffe", "furniture", "FF-05", [{ key: "laurel-bedside", selected: true, fit: 86 }]);

  const slotRows: (typeof s.roomSlots.$inferInsert)[] = [];
  const optionRows: (typeof s.slotOptions.$inferInsert)[] = [];
  for (const def of slots) {
    const sortOrder = slots.filter((x) => x.room === def.room).indexOf(def);
    slotRows.push({ id: def.id, studioId, projectId: def.room.projectId, roomId: def.room.id, name: def.name, searchTerms: def.searchTerms ?? null, quantity: def.quantity, notes: def.notes ?? null, sortOrder, scheduleType: def.scheduleType, category: def.category, docCode: def.code, revision: "A", createdAt: at(-30 + sortOrder) });
    for (const o of def.options) optionRows.push({ studioId, slotId: def.id, variantId: v(o.key, o.index).id, fitScore: o.fit ?? 75, reason: o.reason ?? null, source: "manual", selected: Boolean(o.selected), locked: Boolean(o.selected && def === sofaSlot), createdAt: at(-28) });
  }
  await db.insert(s.roomSlots).values(slotRows);
  await db.insert(s.slotOptions).values(optionRows);
  const chosen = (def: SlotDef) => {
    const o = def.options.find((x) => x.selected)!;
    return { variant: v(o.key, o.index), key: o.key };
  };

  // 9. Inspiration, style profile, moodboard.
  const inspirationDefs: { title: string; note: string; room: RoomDef | null; kind: SceneKind; palette: keyof typeof PALETTES; source: "upload" | "photo"; tags: string[]; mood: string }[] = [
    { title: "Linen and Oak Living", note: "Client loves the low sofa and the round coffee table.", room: living, kind: "living", palette: "coastal", source: "upload", tags: ["coastal", "relaxed", "natural"], mood: "Calm and sunlit" },
    { title: "Long Table Dinners", note: "The feeling they want for Christmas lunch.", room: dining, kind: "dining", palette: "sage", source: "upload", tags: ["natural", "entertaining"], mood: "Warm and generous" },
    { title: "Hotel Calm Bedroom", note: "Upholstered bedhead, soft lamps, nothing on the walls.", room: bedroom, kind: "bedroom", palette: "sculptural", source: "upload", tags: ["calm", "minimal"], mood: "Quiet and restful" },
    { title: "Plaster Arch Niche", note: "Shape idea for the entry styling.", room: entry, kind: "arch", palette: "earthy", source: "upload", tags: ["earthy", "sculptural"], mood: "Grounded" },
    { title: "Styled Oak Shelves", note: "For the study joinery styling.", room: study, kind: "shelf", palette: "coastal", source: "upload", tags: ["natural", "styled"], mood: "Collected" },
    { title: "Linen Swatches", note: "Fabric direction: oatmeal, clay and sage.", room: null, kind: "textiles", palette: "earthy", source: "upload", tags: ["textural", "natural"], mood: "Tactile" },
    { title: "Evening Living Room", note: "Lighting mood for the evenings.", room: living, kind: "living", palette: "dusk", source: "upload", tags: ["moody", "layered lighting"], mood: "Cosy" },
    { title: "Living Room Today", note: "Site photo taken at the first visit.", room: living, kind: "empty", palette: "coastal", source: "photo", tags: ["existing"], mood: "Empty" },
  ];
  const inspirationIds: string[] = [];
  const inspirationRows: (typeof s.inspirationItems.$inferInsert)[] = [];
  await Promise.all(
    inspirationDefs.map(async (d, i) => {
      const id = randomUUID();
      inspirationIds[i] = id;
      const bytes = await toWebp(sceneSvg(d.kind, PALETTES[d.palette], 1200, 900), 80);
      const pathname = `studios/${studioId}/projects/${ids.hero}/inspiration/${id}.webp`;
      await put(pathname, bytes, { access: "private", contentType: "image/webp", addRandomSuffix: false, allowOverwrite: true });
      const p = PALETTES[d.palette];
      inspirationRows[i] = {
        id,
        studioId,
        projectId: ids.hero,
        roomId: d.room?.id ?? null,
        source: d.source,
        title: d.title,
        note: d.note,
        blobPathname: pathname,
        contentType: "image/webp",
        sizeBytes: bytes.byteLength,
        onMoodboard: d.source !== "photo",
        status: "analysed",
        analysis: {
          description: `${d.title}: ${d.note}`,
          styleTags: d.tags,
          palette: [
            { hex: p.wall, name: "Warm White" },
            { hex: p.soft, name: "Oatmeal" },
            { hex: p.accent, name: "Accent" },
            { hex: p.timber, name: "Oak" },
          ],
          materials: ["Linen", "Oak", "Wool"],
          mood: d.mood,
        },
        createdBy: designerId,
        createdAt: at(-40 + i * 2),
      };
    }),
  );
  await db.insert(s.inspirationItems).values(inspirationRows);
  await db.insert(s.styleProfiles).values({
    studioId,
    projectId: ids.hero,
    roomId: null,
    content: {
      summary: "Relaxed coastal warmth: low, deep upholstery in washable linen, solid oak with a soft oiled finish, and layered natural textures. Calm by day, cosy by lamplight, and tough enough for two kids and a dog.",
      keywords: ["Relaxed", "Coastal", "Natural Oak", "Linen", "Layered", "Family Friendly"],
      palette: [
        { hex: "#efe9df", name: "Warm White" },
        { hex: "#d8ccb8", name: "Oatmeal" },
        { hex: "#c08f72", name: "Clay" },
        { hex: "#8f9a7a", name: "Sage" },
        { hex: "#b48a5e", name: "Oak" },
      ],
      materials: ["Stonewashed Linen", "Solid Oak", "Wool", "Glazed Ceramic", "Jute"],
      avoid: ["Glass coffee tables", "High gloss finishes", "Delicate boucle in the living room"],
    },
    updatedBy: designerId,
    updatedAt: at(-20),
  });
  const swatch = (id: string, x: number, y: number, colour: string, z: number) => ({ id, kind: "swatch" as const, refId: null, x, y, w: 90, h: 90, rotation: 0, z, colour });
  await db.insert(s.moodboardLayouts).values({
    studioId,
    projectId: ids.hero,
    roomId: null,
    name: "Wattlebird Lane Moodboard",
    aspect: "landscape",
    background: "#f6f2ec",
    items: [
      { id: "m1", kind: "inspiration", refId: inspirationIds[0], x: 30, y: 30, w: 420, h: 315, rotation: 0, z: 1 },
      { id: "m2", kind: "inspiration", refId: inspirationIds[1], x: 470, y: 30, w: 260, h: 195, rotation: 0, z: 2 },
      { id: "m3", kind: "inspiration", refId: inspirationIds[2], x: 470, y: 240, w: 260, h: 195, rotation: 0, z: 3 },
      { id: "m4", kind: "inspiration", refId: inspirationIds[5], x: 750, y: 30, w: 220, h: 165, rotation: 0, z: 4 },
      { id: "m5", kind: "product", refId: productIds.get("halcyon-sofa")!, x: 30, y: 370, w: 200, h: 200, rotation: 0, z: 5 },
      { id: "m6", kind: "product", refId: productIds.get("fernhill-table")!, x: 245, y: 370, w: 200, h: 200, rotation: 0, z: 6 },
      { id: "m7", kind: "product", refId: productIds.get("dune-pendant")!, x: 470, y: 455, w: 160, h: 160, rotation: 0, z: 7 },
      { id: "m8", kind: "product", refId: productIds.get("tidal-rug")!, x: 645, y: 455, w: 160, h: 160, rotation: 0, z: 8 },
      swatch("m9", 760, 220, "#d8ccb8", 9),
      swatch("m10", 860, 220, "#c08f72", 10),
      swatch("m11", 760, 320, "#8f9a7a", 11),
      swatch("m12", 860, 320, "#b48a5e", 12),
      { id: "m13", kind: "text", refId: null, x: 820, y: 470, w: 160, h: 140, rotation: 0, z: 13, text: "Relaxed coastal warmth. Linen, oak and soft light." },
    ],
    updatedBy: designerId,
    createdAt: at(-22),
    updatedAt: at(-18),
  });

  // 10. Floor plan, drawn rather than uploaded, so there is no source file.
  const planId = randomUUID();
  const wall = (id: string, x1: number, y1: number, x2: number, y2: number, external = true) => ({ id, x1, y1, x2, y2, thickness: external ? 200 : 100, external });
  const geometry: PlanGeometry = {
    ceilingHeight: 2700,
    walls: [
      wall("w1", 0, 0, 11000, 0),
      wall("w2", 11000, 0, 11000, 9000),
      wall("w3", 11000, 9000, 0, 9000),
      wall("w4", 0, 9000, 0, 0),
      wall("w5", 6200, 0, 6200, 4800, false),
      wall("w6", 0, 4800, 11000, 4800, false),
      wall("w7", 4200, 4800, 4200, 9000, false),
      wall("w8", 7400, 4800, 7400, 9000, false),
    ],
    openings: [
      { id: "o1", wallId: "w1", type: "window", offset: 1200, width: 2400, head: 2400, sill: 600 },
      { id: "o2", wallId: "w1", type: "door", offset: 7400, width: 1800, head: 2400, sill: 0 },
      { id: "o3", wallId: "w5", type: "door", offset: 1600, width: 1600, head: 2400, sill: 0 },
      { id: "o4", wallId: "w3", type: "window", offset: 7800, width: 1800, head: 2200, sill: 900 },
      { id: "o5", wallId: "w6", type: "door", offset: 2000, width: 820, head: 2100, sill: 0 },
      { id: "o6", wallId: "w6", type: "door", offset: 8200, width: 820, head: 2100, sill: 0 },
      { id: "o7", wallId: "w2", type: "window", offset: 1200, width: 1500, head: 2200, sill: 900 },
    ],
    rooms: [
      { id: "r1", name: "Living Room", roomId: living.id, x: 0, y: 0, width: 6200, depth: 4800 },
      { id: "r2", name: "Dining Room", roomId: dining.id, x: 6200, y: 0, width: 4800, depth: 4800 },
      { id: "r3", name: "Main Bedroom", roomId: bedroom.id, x: 0, y: 4800, width: 4200, depth: 4200 },
      { id: "r4", name: "Entry", roomId: entry.id, x: 4200, y: 4800, width: 3200, depth: 4200 },
      { id: "r5", name: "Study", roomId: study.id, x: 7400, y: 4800, width: 3600, depth: 4200 },
    ],
  };
  await db.insert(s.floorPlans).values({ id: planId, studioId, projectId: ids.hero, name: "Ground Floor", status: "ready", geometry, scaleConfirmed: "yes", createdBy: designerId, createdAt: at(-25), updatedAt: at(-12) });
  await db.insert(s.planVersions).values([
    { studioId, planId, geometry: { ...geometry, openings: geometry.openings.slice(0, 4) }, createdBy: designerId, createdAt: at(-25) },
    { studioId, planId, geometry, createdBy: designerId, createdAt: at(-12) },
  ]);

  // 11. Schemes for the living room: one batch of three, each with its pieces, swaps and a render.
  const batchId = randomUUID();
  type PieceDef = { name: string; type: string; quantity: number; key: string; index?: number; alts: string[]; reason: string };
  const schemeDefs: { name: string; description: string; palette: keyof typeof PALETTES; colours: { hex: string; name: string }[]; materials: string[]; lookFor: string; pieces: PieceDef[] }[] = [
    {
      name: "Warm Coastal Calm",
      description: "Soft oatmeal linen, round oak and a pale wool rug. Light and easy, with nothing to worry about when the kids climb on it.",
      palette: "coastal",
      colours: [
        { hex: "#efe9df", name: "Warm White" },
        { hex: "#d8ccb8", name: "Oatmeal" },
        { hex: "#b48a5e", name: "Oak" },
      ],
      materials: ["Linen", "Oak", "Wool"],
      lookFor: "Low linen upholstery, round natural oak, pale textured wool.",
      pieces: [
        { name: "Sofa", type: "sofa", quantity: 1, key: "halcyon-sofa", alts: ["marlow-modular"], reason: "Deep and washable." },
        { name: "Armchair", type: "armchair", quantity: 2, key: "juniper-chair", alts: ["otway-chair"], reason: "Matches the sofa linen." },
        { name: "Coffee Table", type: "coffee_table", quantity: 1, key: "coastal-coffee", alts: ["tor-coffee"], reason: "Round and soft edged." },
        { name: "Side Table", type: "side_table", quantity: 1, key: "willow-side", alts: ["kestrel-side"], reason: "Same oak as the coffee table." },
        { name: "Rug", type: "rug", quantity: 1, key: "tidal-rug", alts: ["ochre-jute-rug"], reason: "Pale and soft underfoot." },
        { name: "Pendant Light", type: "pendant_light", quantity: 1, key: "dune-pendant", alts: ["orb-pendant"], reason: "Linen glow over the seating." },
      ],
    },
    {
      name: "Earthy Modern",
      description: "A sweeping curved sofa, travertine and walnut, warmed with an ochre jute rug. A little more grown up, and lovely at night.",
      palette: "earthy",
      colours: [
        { hex: "#e6d9c8", name: "Sandstone" },
        { hex: "#b5653f", name: "Terracotta" },
        { hex: "#7a5a43", name: "Walnut" },
      ],
      materials: ["Boucle", "Travertine", "Walnut", "Jute"],
      lookFor: "Curved forms, honed stone, dark timber, chunky natural fibre.",
      pieces: [
        { name: "Sofa", type: "sofa", quantity: 1, key: "ember-sofa", alts: ["halcyon-sofa"], reason: "The curve softens the long wall." },
        { name: "Armchair", type: "armchair", quantity: 2, key: "otway-chair", alts: ["juniper-chair"], reason: "An open frame keeps it light." },
        { name: "Coffee Table", type: "coffee_table", quantity: 1, key: "tor-coffee", alts: ["coastal-coffee"], reason: "Travertine to anchor the curve." },
        { name: "Side Table", type: "side_table", quantity: 1, key: "kestrel-side", alts: ["willow-side"], reason: "Walnut picks up the chair frames." },
        { name: "Rug", type: "rug", quantity: 1, key: "ochre-jute-rug", alts: ["tidal-rug"], reason: "Warmth and hard wearing texture." },
        { name: "Pendant Light", type: "pendant_light", quantity: 1, key: "orb-pendant", alts: ["dune-pendant"], reason: "Smoked glass for an evening glow." },
      ],
    },
    {
      name: "Soft Sculptural",
      description: "A long modular sofa for the whole family, rust velvet accents and a pale travertine table. Relaxed but considered.",
      palette: "sculptural",
      colours: [
        { hex: "#ece8e1", name: "Chalk" },
        { hex: "#8f9a85", name: "Sage" },
        { hex: "#a8543a", name: "Rust" },
      ],
      materials: ["Linen Blend", "Velvet", "Travertine"],
      lookFor: "Generous modular seating, sage and rust accents, pale stone.",
      pieces: [
        { name: "Sofa", type: "modular_sofa", quantity: 1, key: "marlow-modular", alts: ["halcyon-sofa"], reason: "Seats the whole family for movie night." },
        { name: "Armchair", type: "armchair", quantity: 1, key: "juniper-chair", index: 1, alts: ["otway-chair"], reason: "One rust velvet chair as the accent." },
        { name: "Coffee Table", type: "coffee_table", quantity: 1, key: "tor-coffee", alts: ["coastal-coffee"], reason: "Pale stone against the sand sofa." },
        { name: "Rug", type: "rug", quantity: 1, key: "tidal-rug", index: 1, alts: ["ochre-jute-rug"], reason: "The larger size suits the modular." },
        { name: "Pendant Light", type: "pendant_light", quantity: 1, key: "dune-pendant", index: 1, alts: ["orb-pendant"], reason: "A smaller shade keeps it quiet." },
        { name: "Ottoman", type: "ottoman", quantity: 1, key: "pebble-ottoman", alts: [], reason: "Extra seat and a footrest." },
      ],
    },
  ];
  const schemeIds: string[] = [];
  const pieceRows: (typeof s.schemePieces.$inferInsert)[] = [];
  const pieceOptionRows: (typeof s.schemePieceOptions.$inferInsert)[] = [];
  for (const def of schemeDefs) {
    const id = randomUUID();
    schemeIds.push(id);
    for (const [i, piece] of def.pieces.entries()) {
      const pieceId = randomUUID();
      pieceRows.push({ id: pieceId, studioId, schemeId: id, name: piece.name, productType: piece.type, quantity: piece.quantity, variantId: v(piece.key, piece.index).id, locked: false, reason: piece.reason, sortOrder: i });
      for (const [j, alt] of piece.alts.entries()) pieceOptionRows.push({ studioId, pieceId, variantId: v(alt).id, fitScore: 78 - j * 6, reason: "A close match in look and size." });
    }
  }
  await db.insert(s.roomSchemes).values(
    schemeDefs.map((def, position) => ({ id: schemeIds[position], studioId, projectId: ids.hero, roomId: living.id, batchId, position, name: def.name, description: def.description, palette: def.colours, materials: def.materials, lookFor: def.lookFor, direction: "Family friendly, warm and natural", status: "ready" as const, createdBy: designerId, createdAt: at(-3, position) })),
  );
  await db.insert(s.schemePieces).values(pieceRows);
  if (pieceOptionRows.length) await db.insert(s.schemePieceOptions).values(pieceOptionRows);

  // 12. Renders: one for each scheme and three finished room renders.
  const renderPrompt = "Photorealistic interior render of the room with the listed products, soft natural daylight, eye level view.";
  async function storeRender(id: string, kind: SceneKind, palette: ScenePalette) {
    const bytes = await toWebp(sceneSvg(kind, palette, 1600, 1000), 80);
    const pathname = `studios/${studioId}/projects/${ids.hero}/renders/${id}.webp`;
    await put(pathname, bytes, { access: "private", contentType: "image/webp", addRandomSuffix: false, allowOverwrite: true });
    return pathname;
  }
  const refsFor = (pieces: { name: string; key: string; index?: number }[]) => pieces.map((p) => ({ label: p.name, productName: productName(p.key), supplierName: supplierOf(p.key).name, variantId: v(p.key, p.index).id, used: true }));
  const renderRows: (typeof s.renders.$inferInsert)[] = [];
  await Promise.all(
    schemeDefs.map(async (def, i) => {
      const id = randomUUID();
      renderRows.push({ id, studioId, projectId: ids.hero, roomId: living.id, schemeId: schemeIds[i], baseKind: "none", notes: def.name, prompt: renderPrompt, model: "demo", references: refsFor(def.pieces), resultPathname: await storeRender(id, "living", PALETTES[def.palette]), resultContentType: "image/webp", status: "ready", createdBy: designerId, createdAt: at(-3, i + 1) });
    }),
  );
  const heroRenders = [
    { roomDef: living, kind: "living" as const, palette: PALETTES.coastal, notes: "Living room with the chosen selections.", pieces: [sofaSlot, armchairSlot, coffeeSlot, livingRug, livingPendant] },
    { roomDef: dining, kind: "dining" as const, palette: PALETTES.sage, notes: "Dining room for the presentation.", pieces: [tableSlot, chairSlot, diningPendant] },
    { roomDef: bedroom, kind: "bedroom" as const, palette: PALETTES.sculptural, notes: "Main bedroom, morning light.", pieces: [bedSlot, bedsideSlot, lampSlot] },
  ];
  const heroRenderIds: string[] = [];
  await Promise.all(
    heroRenders.map(async (r, i) => {
      const id = randomUUID();
      heroRenderIds[i] = id;
      const refs = r.pieces.map((p) => {
        const c = chosen(p);
        return { label: p.name, productName: productName(c.key), supplierName: supplierOf(c.key).name, variantId: c.variant.id, used: true };
      });
      renderRows.push({ id, studioId, projectId: ids.hero, roomId: r.roomDef.id, baseKind: "none", notes: r.notes, prompt: renderPrompt, model: "demo", references: refs, resultPathname: await storeRender(id, r.kind, r.palette), resultContentType: "image/webp", status: "ready", createdBy: designerId, createdAt: at(-9 + i, 2) });
    }),
  );
  await db.insert(s.renders).values(renderRows);

  // 13. Presentations: one published with the client's responses, one still a draft.
  const presentationId = randomUUID();
  const draftPresentationId = randomUUID();
  await db.insert(s.presentations).values([
    {
      id: presentationId,
      studioId,
      projectId: ids.hero,
      title: "Living and Dining Presentation",
      intro: "Harper and Lee, here is the design for your living and dining rooms. Take your time, approve what you love and tell us what you would like changed.",
      status: "published",
      publishedAt: at(-6),
      // Marked as reminded, so the daily reminder never emails anyone about it.
      reminderSentAt: at(-3),
      createdBy: designerId,
      createdAt: at(-8),
      updatedAt: at(-6),
    },
    { id: draftPresentationId, studioId, projectId: ids.hero, title: "Bedroom, Study and Entry", intro: "The quieter rooms of the house.", status: "draft", createdBy: designerId, createdAt: at(-2), updatedAt: at(-1) },
  ]);
  const sec = { welcome: randomUUID(), look: randomUUID(), livingRender: randomUUID(), livingItems: randomUUID(), diningRender: randomUUID(), diningItems: randomUUID(), bedRender: randomUUID(), bedItems: randomUUID() };
  await db.insert(s.presentationSections).values([
    { id: sec.welcome, studioId, presentationId, kind: "note", title: "Welcome", body: "Thank you for trusting us with your home. This presentation covers the living and dining rooms. Each room has a render, the pieces we have chosen and their prices. Approve each room, or leave a comment on anything you would like to talk through.", sortOrder: 0 },
    { id: sec.look, studioId, presentationId, kind: "moodboard", title: "The Look", body: "Relaxed coastal warmth: linen, oak and soft light.", sortOrder: 1 },
    { id: sec.livingRender, studioId, presentationId, kind: "render", title: "Living Room", body: "Low, deep seating facing the garden, with a round oak table in the middle.", roomId: living.id, renderId: heroRenderIds[0], sortOrder: 2 },
    { id: sec.livingItems, studioId, presentationId, kind: "items", title: "Living Room Selections", roomId: living.id, sortOrder: 3 },
    { id: sec.diningRender, studioId, presentationId, kind: "render", title: "Dining Room", body: "Seats eight for long lunches.", roomId: dining.id, renderId: heroRenderIds[1], sortOrder: 4 },
    { id: sec.diningItems, studioId, presentationId, kind: "items", title: "Dining Room Selections", roomId: dining.id, sortOrder: 5 },
    { id: sec.bedRender, studioId, presentationId: draftPresentationId, kind: "render", title: "Main Bedroom", roomId: bedroom.id, renderId: heroRenderIds[2], sortOrder: 0 },
    { id: sec.bedItems, studioId, presentationId: draftPresentationId, kind: "items", title: "Main Bedroom Selections", roomId: bedroom.id, sortOrder: 1 },
  ]);
  await db.insert(s.presentationEvents).values([
    { studioId, presentationId, kind: "opened", viewerName: "Harper Whitfield", createdAt: at(-6, 3) },
    { studioId, presentationId, kind: "opened", viewerName: "Lee Whitfield", createdAt: at(-5, 1) },
    { studioId, presentationId, kind: "commented", viewerName: "Harper Whitfield", createdAt: at(-5, 2) },
    { studioId, presentationId, kind: "approved", viewerName: "Harper Whitfield", createdAt: at(-4, 2) },
    { studioId, presentationId, kind: "opened", viewerName: "Harper Whitfield", createdAt: at(-1, 4) },
  ]);
  await db.insert(s.presentationComments).values([
    { studioId, presentationId, sectionId: sec.livingRender, authorName: "Harper Whitfield", fromStudio: "no", body: "We love this. Could the rug be a touch lighter so it does not show Biscuit's hair?", createdAt: at(-5, 2) },
    { studioId, presentationId, sectionId: sec.livingRender, authorName: "Jordan Demo", fromStudio: "yes", userId: designerId, body: "Good thinking. The Tidal rug also comes in a paler oat, so we will swap it and show you the sample at the next visit.", createdAt: at(-5, 5) },
    { studioId, presentationId, sectionId: sec.diningItems, authorName: "Lee Whitfield", fromStudio: "no", body: "Are the chair seats comfortable for a long lunch? Could we try one before we order?", createdAt: at(-1, 4) },
  ]);
  const decision = (sectionId: string, def: SlotDef | null, outcome: "approved" | "declined", by: string, days: number, note: string | null = null) => {
    const c = def ? chosen(def) : null;
    return { studioId, presentationId, sectionId, slotId: def?.id ?? null, decision: outcome, note, decidedByName: by, variantId: c?.variant.id ?? null, productName: c ? productName(c.key) : null, clientPriceCents: c?.variant.retail ?? null, createdAt: at(days) };
  };
  await db.insert(s.presentationDecisions).values([
    decision(sec.look, null, "approved", "Harper Whitfield", -5),
    decision(sec.livingRender, null, "approved", "Harper Whitfield", -4),
    decision(sec.livingItems, sofaSlot, "approved", "Harper Whitfield", -4),
    decision(sec.livingItems, armchairSlot, "approved", "Harper Whitfield", -4),
    decision(sec.livingItems, coffeeSlot, "approved", "Lee Whitfield", -4),
    decision(sec.livingItems, livingRug, "declined", "Harper Whitfield", -4, "A lighter colour, please."),
    decision(sec.livingItems, cushionSlot, "approved", "Harper Whitfield", -4),
    decision(sec.livingItems, throwSlot, "approved", "Harper Whitfield", -4),
    decision(sec.diningItems, tableSlot, "approved", "Lee Whitfield", -3),
    decision(sec.diningItems, diningPendant, "approved", "Lee Whitfield", -3),
  ]);

  // 14. Leads and proposals.
  const leadIds = { whitfield: randomUUID(), castellan: randomUUID(), fenwick: randomUUID(), ashdown: randomUUID(), marsh: randomUUID() };
  await db.insert(s.leads).values([
    { id: leadIds.whitfield, studioId, clientName: "Harper and Lee Whitfield", contactName: "Harper Whitfield", email: "harper.whitfield@example.com", phone: "0491 570 313", siteAddress: "12 Wattlebird Lane, Fernhill QLD", source: "referral", proposalType: "full_interior_design", rooms: ["Living Room", "Dining Room", "Main Bedroom", "Study", "Entry"], budgetCents: 68_000_00, notes: "Referred by the Valtonens. Renovation finishing in six weeks.", status: "signed", clientId: ids.whitfield, projectId: ids.hero, convertedAt: at(-45), createdBy: adminId, createdAt: at(-60), updatedAt: at(-45) },
    { id: leadIds.castellan, studioId, clientName: "Priya Castellan", email: "priya.castellan@example.com", phone: "0491 572 549", siteAddress: "8 Lilly Pilly Crescent, Banksia Rise QLD", source: "referral", proposalType: "full_interior_design", rooms: ["Living Room", "Kitchen", "Study"], budgetCents: 60_000_00, notes: "New build, handover in March. Wants help with lighting and furniture, and a calm home office.", status: "proposal_sent", createdBy: adminId, createdAt: at(-12), updatedAt: at(-3) },
    { id: leadIds.fenwick, studioId, clientName: "Tobias Fenwick", email: "tobias.fenwick@example.com", phone: "0491 572 665", siteAddress: "51 Paperbark Street, Fernhill QLD", source: "instagram", proposalType: "furniture_styling", rooms: ["Main Bedroom", "Guest Bedroom"], budgetCents: 18_000_00, notes: "Saw the Ironbark Ridge project on Instagram. Bedrooms only for now.", status: "proposal_drafted", createdBy: designerId, createdAt: at(-6), updatedAt: at(-2) },
    { id: leadIds.ashdown, studioId, clientName: "Marlowe and Quinn Ashdown", contactName: "Quinn Ashdown", email: "ashdown.family@example.com", phone: "0491 573 770", siteAddress: "19 Greenhood Avenue, Saltwater Point QLD", source: "website", proposalType: "full_interior_design", rooms: ["Living Room", "Dining Room", "Main Bedroom"], budgetCents: 45_000_00, notes: "From the website form: We have just bought a 1970s brick home and would love help making it feel warm and modern. Happy to start after the school holidays.", status: "new", createdAt: at(-1, -3), updatedAt: at(-1, -3) },
    { id: leadIds.marsh, studioId, clientName: "Elodie Marsh", email: "elodie.marsh@example.com", phone: "0491 573 087", siteAddress: "2 Coastal Banksia Way, Saltwater Point QLD", source: "website", proposalType: "furniture_styling", rooms: ["Living Room"], budgetCents: 12_000_00, notes: "Styling for sale.", status: "lost", lostReason: "Went with the selling agent's stylist.", createdBy: adminId, createdAt: at(-50), updatedAt: at(-38) },
  ]);
  // A website enquiry is recognised by this audit entry (lib/leads/enquiry.ts ENQUIRY_ACTION).
  await db.insert(s.auditLog).values({ studioId, action: "lead.enquiry_received", targetType: "lead", targetId: leadIds.ashdown, meta: { source: "website" }, createdAt: at(-1, -3) });

  const startContent = (type: ProposalType, facts: { clientName: string; contactName: string; email: string; phone: string; siteAddress: string; rooms: string[]; budgetCents: number }, summary: string) => {
    const fee = suggestFee({ rules: proposalSettings.feeRules, type, roomCount: facts.rooms.length, budgetCents: facts.budgetCents });
    const content: AgreementContent = newAgreementContent({ settings: proposalSettings, type, facts, gstRegistered: true, depositBps: 5000, feeCents: fee.cents });
    content.projectText = `${content.projectText.trim()}\n\n${summary}`;
    return { content, feeBasis: fee.basis };
  };
  const agreementIds = { whitfield: randomUUID(), castellan: randomUUID(), fenwick: randomUUID() };
  const whitfield = startContent(
    "full_interior_design",
    { clientName: "Harper and Lee Whitfield", contactName: "Harper Whitfield", email: "harper.whitfield@example.com", phone: "0491 570 313", siteAddress: "12 Wattlebird Lane, Fernhill QLD", rooms: ["Living Room", "Dining Room", "Main Bedroom", "Study", "Entry"], budgetCents: 68_000_00 },
    "The clients are finishing a renovation of their 1950s home and want the ground floor furnished and styled as one calm, family friendly space that opens to the garden.",
  );
  whitfield.content.date = day(-47);
  whitfield.content.fee = { ...whitfield.content.fee, exGstCents: 8_000_00 };
  const castellan = startContent(
    "full_interior_design",
    { clientName: "Priya Castellan", contactName: "", email: "priya.castellan@example.com", phone: "0491 572 549", siteAddress: "8 Lilly Pilly Crescent, Banksia Rise QLD", rooms: ["Living Room", "Kitchen", "Study"], budgetCents: 60_000_00 },
    "A new build with handover in March. Priya wants a warm, layered home with good lighting and a calm study she can work from every day.",
  );
  castellan.content.date = day(-3);
  const fenwick = startContent(
    "furniture_styling",
    { clientName: "Tobias Fenwick", contactName: "", email: "tobias.fenwick@example.com", phone: "0491 572 665", siteAddress: "51 Paperbark Street, Fernhill QLD", rooms: ["Main Bedroom", "Guest Bedroom"], budgetCents: 18_000_00 },
    "Two bedrooms in a recently bought terrace. Tobias wants them restful and finished before family visit in autumn.",
  );
  await db.insert(s.agreements).values([
    { id: agreementIds.whitfield, studioId, leadId: leadIds.whitfield, projectId: ids.hero, type: "full_interior_design", content: whitfield.content, status: "signed", version: 1, feeBasis: whitfield.feeBasis, signedAt: at(-46), createdBy: adminId, createdAt: at(-50), updatedAt: at(-46) },
    { id: agreementIds.castellan, studioId, leadId: leadIds.castellan, type: "full_interior_design", content: castellan.content, status: "sent", version: 1, feeBasis: castellan.feeBasis, createdBy: adminId, createdAt: at(-5), updatedAt: at(-3) },
    { id: agreementIds.fenwick, studioId, leadId: leadIds.fenwick, type: "furniture_styling", content: fenwick.content, status: "draft", version: 1, feeBasis: fenwick.feeBasis, createdBy: designerId, createdAt: at(-2), updatedAt: at(-2) },
  ]);
  const whitfieldDoc = renderAgreement(whitfield.content, "full_interior_design");
  const castellanDoc = renderAgreement(castellan.content, "full_interior_design");
  const signedRequestId = randomUUID();
  const sentRequestId = randomUUID();
  await db.insert(s.signatureRequests).values([
    { id: signedRequestId, studioId, projectId: ids.hero, kind: "agreement", targetId: agreementIds.whitfield, title: `${whitfieldDoc.title}: ${whitfieldDoc.typeLabel}`.slice(0, 200), documentHash: documentHash(whitfieldDoc), snapshot: whitfieldDoc, status: "signed", recipientName: "Harper Whitfield", recipientEmail: "harper.whitfield@example.com", tokenHash: null, respondedAt: at(-46), sentBy: adminId, sentAt: at(-47), firstViewedAt: at(-47, 2), lastViewedAt: at(-46), expiresAt: at(-33), updatedAt: at(-46) },
    // Expires in eleven days. The studio has signing reminders off and the address is unsubscribed, so no reminder goes.
    { id: sentRequestId, studioId, kind: "agreement", targetId: agreementIds.castellan, title: `${castellanDoc.title}: ${castellanDoc.typeLabel}`.slice(0, 200), documentHash: documentHash(castellanDoc), snapshot: castellanDoc, status: "sent", recipientName: "Priya Castellan", recipientEmail: "priya.castellan@example.com", tokenHash: sha256(token()), sentBy: adminId, sentAt: at(-3), firstViewedAt: at(-2, 5), lastViewedAt: at(-1, 2), expiresAt: at(11), updatedAt: at(-3) },
  ]);
  await db.insert(s.signatures).values({ studioId, requestId: signedRequestId, signerName: "Harper Whitfield", signerEmail: "harper.whitfield@example.com", typedName: "Harper Whitfield", agreedText: "I have read this agreement and agree to its terms. Typing my name is my signature.", ipAddress: "203.0.113.24", userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1", signedAt: at(-46) });
  // Recorded as already reminded, a third guard against the signing reminder.
  await db.insert(s.auditLog).values([
    { studioId, userId: adminId, action: "agreement.sent", targetType: "agreement", targetId: agreementIds.castellan, meta: { to: "priya.castellan@example.com", days: 14 }, createdAt: at(-3) },
    { studioId, userId: null, action: "agreement.reminded", targetType: "agreement", targetId: agreementIds.castellan, meta: { requestId: sentRequestId }, createdAt: at(-3) },
  ]);

  // 15. Supplier orders: one sent order with a reply and delivery dates, one draft, and a sent order on Ironbark Ridge.
  const orderId = randomUUID();
  const draftOrderId = randomUUID();
  const ironbarkOrderId = randomUUID();
  const kt = SUPPLIERS.find((x) => x.key === "kt")!;
  const sb = SUPPLIERS.find((x) => x.key === "sb")!;
  const hh = SUPPLIERS.find((x) => x.key === "hh")!;
  await db.insert(s.supplierRequests).values([
    { id: orderId, studioId, projectId: ids.hero, supplierId: supplierIds.get("kt")!, kind: "order", status: "sent", poNumber: "PO-1042", subject: "Purchase Order PO-1042: Wattlebird Lane Residence", body: `Hi Rosalind,\n\nPlease supply the items below for the Wattlebird Lane Residence (SA-0003). Delivery to site at 12 Wattlebird Lane, Fernhill. The dining table must arrive before 18 December.\n\nThanks,\nJordan Demo\n${DEMO_NAME}`, toEmail: kt.orderEmail, replyToken: token(), sentAt: at(-4), createdBy: designerId, createdAt: at(-5), updatedAt: at(-2) },
    { id: draftOrderId, studioId, projectId: ids.hero, supplierId: supplierIds.get("sb")!, kind: "order", status: "draft", poNumber: "PO-1043", subject: "Purchase Order PO-1043: Wattlebird Lane Residence", body: "Hi Mina,\n\nPlease supply the lighting below for the Wattlebird Lane Residence (SA-0003).\n\nThanks,\nJordan Demo", toEmail: sb.orderEmail, replyToken: token(), createdBy: designerId, createdAt: at(-1), updatedAt: at(-1) },
    { id: ironbarkOrderId, studioId, projectId: ids.ironbark, supplierId: supplierIds.get("hh")!, kind: "order", status: "sent", poNumber: "PO-1038", subject: "Purchase Order PO-1038: Ironbark Ridge Terrace", body: "Hi Declan,\n\nPlease supply the upholstery below for Ironbark Ridge Terrace (SA-0001).\n\nThanks,\nJordan Demo", toEmail: hh.orderEmail, replyToken: token(), sentAt: at(-60), createdBy: designerId, createdAt: at(-61), updatedAt: at(-10) },
  ]);
  type LineDef = { id: string; requestId: string; def: SlotDef; status: "ordered" | "requested" | "backordered" | "delivered"; eta?: number; note?: string };
  const lines: LineDef[] = [
    { id: randomUUID(), requestId: orderId, def: tableSlot, status: "ordered", eta: 12 },
    { id: randomUUID(), requestId: orderId, def: chairSlot, status: "ordered", eta: 12 },
    { id: randomUUID(), requestId: orderId, def: coffeeSlot, status: "backordered", eta: 26, note: "Oak top re-machined. New date confirmed by supplier." },
    { id: randomUUID(), requestId: draftOrderId, def: livingPendant, status: "requested" },
    { id: randomUUID(), requestId: draftOrderId, def: diningPendant, status: "requested" },
    { id: randomUUID(), requestId: draftOrderId, def: lampSlot, status: "requested" },
    { id: randomUUID(), requestId: ironbarkOrderId, def: ibSofa, status: "ordered", eta: 5 },
    { id: randomUUID(), requestId: ironbarkOrderId, def: ibChair, status: "delivered", eta: -6 },
  ];
  await db.insert(s.supplierRequestLines).values(
    lines.map((l) => {
      const c = chosen(l.def);
      return { id: l.id, studioId, requestId: l.requestId, slotId: l.def.id, roomName: l.def.room.name, itemName: l.def.name, productName: `${productName(c.key)} (${c.variant.name})`, sku: c.variant.sku, quantity: l.def.quantity, unitCostCents: c.variant.cost, status: l.status, note: l.note ?? null };
    }),
  );
  const lineTotal = (requestId: string) => lines.filter((l) => l.requestId === requestId).reduce((sum, l) => sum + chosen(l.def).variant.cost * l.def.quantity, 0);
  await db.insert(s.lineDeliveries).values(
    lines
      .filter((l) => l.eta != null)
      .map((l) => ({ lineId: l.id, studioId, projectId: l.def.room.projectId, expectedShipDate: day(l.eta! - 3), expectedDeliveryDate: day(l.eta!), destination: "site", destinationAddress: l.def.room.projectId === ids.hero ? "12 Wattlebird Lane, Fernhill QLD" : "27 Ironbark Ridge, Ironbark Ridge QLD", bookedDate: l.def === tableSlot || l.def === chairSlot ? day(l.eta!) : null, bookedFrom: l.def === tableSlot || l.def === chairSlot ? "09:00" : null, bookedTo: l.def === tableSlot || l.def === chairSlot ? "11:00" : null, updatedBy: designerId })),
  );
  const backordered = lines.find((l) => l.status === "backordered")!;
  await db.insert(s.lineEtaChanges).values({ studioId, lineId: backordered.id, previousDate: day(12), newDate: day(26), reason: "Supplier re-machining the oak top.", changedBy: designerId, changedAt: at(-2) });
  const delivered = lines.find((l) => l.status === "delivered")!;
  await db.insert(s.lineReceipts).values({ studioId, projectId: ids.ironbark, lineId: delivered.id, quantity: delivered.def.quantity, receivedOn: day(-6), location: "site", condition: "good", notes: "Both chairs unwrapped and checked on site.", receivedBy: designerId });
  await db.insert(s.emailMessages).values([
    { studioId, requestId: orderId, direction: "out", fromAddress: "orders@studioanjudemo.example", toAddress: kt.orderEmail, subject: "Purchase Order PO-1042: Wattlebird Lane Residence", bodyText: "Please supply the items listed for the Wattlebird Lane Residence. Delivery to site before 18 December.", createdAt: at(-4) },
    { studioId, requestId: orderId, direction: "in", fromAddress: kt.orderEmail, toAddress: "orders@studioanjudemo.example", subject: "Re: Purchase Order PO-1042: Wattlebird Lane Residence", bodyText: "Hi Jordan, thanks for the order. The table and chairs are booked into the workshop and will be ready to deliver in about twelve days. The round coffee table top needs re-machining, so that one is about two weeks behind. Invoice for the 50% deposit attached. Rosalind", createdAt: at(-2) },
  ]);
  await db.insert(s.orderDeposits).values({ requestId: orderId, studioId, projectId: ids.hero, customOrder: true, depositKind: "percent", depositBps: 5000, depositAmountCents: Math.round(lineTotal(orderId) / 2), depositPaidCents: Math.round(lineTotal(orderId) / 2), depositPaidOn: day(-2), depositReference: "KT-INV-88213", balanceDueWhen: "before_dispatch", updatedBy: adminId });
  await db.insert(s.calendarEvents).values([
    { studioId, projectId: ids.hero, kind: "delivery", title: "Dining table and chairs delivery", eventDate: day(12), startTime: "09:00", endTime: "11:00", location: "12 Wattlebird Lane, Fernhill QLD", notes: "Two person delivery. Clear the dining room first.", responsibleUserId: designerId, status: "confirmed", requestId: orderId, createdBy: designerId },
    { studioId, projectId: ids.hero, kind: "trade", title: "Electrician: dining pendants", eventDate: day(9), startTime: "13:00", endTime: "15:00", location: "12 Wattlebird Lane, Fernhill QLD", notes: "Install two pendants centred over the table position.", responsibleUserId: designerId, status: "planned", tradeName: "Callum Reyes", tradeCompany: "Brightline Electrical", tradeEmail: "callum.brightline@example.com", tradePhone: "0491 574 118", createdBy: designerId },
    { studioId, projectId: ids.hero, kind: "install", title: "Install and styling day", eventDate: day(28), startTime: "08:30", endTime: "16:00", location: "12 Wattlebird Lane, Fernhill QLD", notes: "Place furniture, hang the mirror, style shelves and beds.", responsibleUserId: adminId, status: "planned", createdBy: adminId },
    { studioId, projectId: ids.hero, kind: "access", title: "Site access: keys with neighbour", eventDate: day(11), location: "14 Wattlebird Lane", notes: "Collect keys from the neighbour at number 14.", status: "confirmed", createdBy: designerId },
    { studioId, projectId: ids.ironbark, kind: "delivery", title: "Marlow modular sofa delivery", eventDate: day(5), startTime: "10:00", endTime: "12:00", location: "27 Ironbark Ridge, Ironbark Ridge QLD", notes: "Check it fits the stair before unwrapping.", responsibleUserId: designerId, status: "confirmed", requestId: ironbarkOrderId, createdBy: designerId },
    { studioId, projectId: ids.ironbark, kind: "install", title: "Final styling", eventDate: day(16), startTime: "09:00", endTime: "13:00", location: "27 Ironbark Ridge, Ironbark Ridge QLD", responsibleUserId: designerId, status: "planned", createdBy: designerId },
  ]);

  // 16. Money: client invoices, a supplier bill and a payment.
  const invoiceIds = { heroDeposit: randomUUID(), heroSelections: randomUUID(), ibDeposit: randomUUID(), ibSelections: randomUUID(), ibFinal: randomUUID() };
  const selectionsDue = [sofaSlot, armchairSlot, coffeeSlot, tableSlot, chairSlot].reduce((sum, d) => sum + chosen(d).variant.retail * d.quantity, 0);
  const selectionsDeposit = Math.round(selectionsDue / 2);
  await db.insert(s.invoices).values([
    { id: invoiceIds.heroDeposit, studioId, projectId: ids.hero, clientId: ids.whitfield, kind: "deposit", status: "paid", title: "Design Fee Deposit", issueDate: day(-45), dueDate: day(-38), totalCents: 4_400_00, amountPaidCents: 4_400_00, xeroNumber: "INV-0131", createdBy: adminId, createdAt: at(-45), updatedAt: at(-40) },
    { id: invoiceIds.heroSelections, studioId, projectId: ids.hero, clientId: ids.whitfield, kind: "progress", status: "in_xero", title: "Selections Deposit: Living and Dining", issueDate: day(-18), dueDate: day(-4), totalCents: selectionsDeposit, amountPaidCents: 0, xeroNumber: "INV-0142", createdBy: adminId, createdAt: at(-18), updatedAt: at(-18) },
    { id: invoiceIds.ibDeposit, studioId, projectId: ids.ironbark, clientId: ids.valtonen, kind: "deposit", status: "paid", title: "Design Fee", issueDate: day(-108), dueDate: day(-101), totalCents: 4_950_00, amountPaidCents: 4_950_00, xeroNumber: "INV-0118", createdBy: adminId, createdAt: at(-108), updatedAt: at(-100) },
    { id: invoiceIds.ibSelections, studioId, projectId: ids.ironbark, clientId: ids.valtonen, kind: "progress", status: "paid", title: "Selections Deposit", issueDate: day(-64), dueDate: day(-50), totalCents: 8_640_00, amountPaidCents: 8_640_00, xeroNumber: "INV-0124", createdBy: adminId, createdAt: at(-64), updatedAt: at(-52) },
    { id: invoiceIds.ibFinal, studioId, projectId: ids.ironbark, clientId: ids.valtonen, kind: "final", status: "draft", title: "Final Invoice", issueDate: day(0), dueDate: day(14), totalCents: 9_315_00, amountPaidCents: 0, createdBy: adminId, createdAt: at(-1), updatedAt: at(-1) },
  ]);
  await db.insert(s.invoiceLines).values([
    { studioId, invoiceId: invoiceIds.heroDeposit, description: "Interior design fee: 50% deposit", quantity: 1, unitCents: 4_400_00, offSchedule: true, sortOrder: 0 },
    ...[sofaSlot, armchairSlot, coffeeSlot, tableSlot, chairSlot].map((d, i) => ({ studioId, invoiceId: invoiceIds.heroSelections, slotId: d.id, description: `${d.room.name}: ${productName(chosen(d).key)} (50% deposit)`, quantity: d.quantity, unitCents: Math.round(chosen(d).variant.retail / 2), sortOrder: i })),
    { studioId, invoiceId: invoiceIds.ibDeposit, description: "Interior design fee", quantity: 1, unitCents: 4_950_00, offSchedule: true, sortOrder: 0 },
    { studioId, invoiceId: invoiceIds.ibSelections, description: "Selections deposit: living room and main bedroom", quantity: 1, unitCents: 8_640_00, sortOrder: 0 },
    { studioId, invoiceId: invoiceIds.ibFinal, description: "Selections balance", quantity: 1, unitCents: 8_640_00, sortOrder: 0 },
    { studioId, invoiceId: invoiceIds.ibFinal, description: "Additional design hours (3.75 hours)", quantity: 1, unitCents: 675_00, offSchedule: true, sortOrder: 1 },
  ]);
  await db.insert(s.payments).values([
    { studioId, invoiceId: invoiceIds.heroDeposit, xeroPaymentId: "demo-payment-0131", paidOn: day(-40), amountCents: 4_400_00 },
    { studioId, invoiceId: invoiceIds.ibDeposit, xeroPaymentId: "demo-payment-0118", paidOn: day(-100), amountCents: 4_950_00 },
    { studioId, invoiceId: invoiceIds.ibSelections, xeroPaymentId: "demo-payment-0124", paidOn: day(-52), amountCents: 8_640_00 },
  ]);
  await db.insert(s.receivableExpectations).values({ studioId, invoiceId: invoiceIds.heroSelections, expectedDate: day(4), likelihood: "likely", updatedBy: adminId });
  await db.insert(s.bills).values([
    { studioId, projectId: ids.hero, supplierId: supplierIds.get("kt")!, requestId: orderId, status: "approved", supplierReference: "KT-INV-88213", issueDate: day(-2), dueDate: day(12), totalCents: lineTotal(orderId), amountPaidCents: Math.round(lineTotal(orderId) / 2), createdBy: adminId, createdAt: at(-2) },
    { studioId, projectId: ids.ironbark, supplierId: supplierIds.get("hh")!, requestId: ironbarkOrderId, status: "paid", supplierReference: "HH-30551", issueDate: day(-58), dueDate: day(-30), totalCents: lineTotal(ironbarkOrderId), amountPaidCents: lineTotal(ironbarkOrderId), createdBy: adminId, createdAt: at(-58) },
  ]);

  // 17. Time, a variation and the design fee use.
  const entry_ = (projectId: string, userId: string, days: number, minutes: number, category: string, note: string, billable = false) => ({ studioId, projectId, userId, entryDate: day(days), minutes, category, note, billable, createdAt: at(days), updatedAt: at(days) });
  await db.insert(s.timeEntries).values([
    entry_(ids.hero, adminId, -44, 120, "client_meeting", "Briefing meeting on site with Harper and Lee"),
    entry_(ids.hero, designerId, -40, 180, "site_visit", "Measure up and photos"),
    entry_(ids.hero, designerId, -33, 300, "design", "Concept and moodboard"),
    entry_(ids.hero, designerId, -26, 360, "sourcing", "Sourcing living and dining pieces"),
    entry_(ids.hero, designerId, -19, 240, "design", "Floor plan and furniture layout"),
    entry_(ids.hero, adminId, -9, 150, "design", "Renders and presentation review"),
    entry_(ids.hero, adminId, -6, 90, "client_meeting", "Presentation walk through"),
    entry_(ids.hero, designerId, -4, 120, "admin", "Purchase orders and delivery bookings"),
    entry_(ids.hero, designerId, -1, 75, "revision", "Rug alternatives after client feedback"),
    entry_(ids.ironbark, designerId, -20, 225, "additional_work", "Extra home office layout options", true),
    entry_(ids.banksia, adminId, -3, 180, "sourcing", "Curved sofa options that fit the lift"),
    entry_(ids.saltwater, adminId, -2, 90, "client_meeting", "First meeting with Imogen"),
  ]);
  await db.insert(s.revisionRounds).values({ studioId, projectId: ids.hero, roundDate: day(-1), note: "Living room rug: paler option requested after the presentation.", createdBy: designerId });
  const variationId = randomUUID();
  await db.insert(s.variations).values({ id: variationId, studioId, projectId: ids.hero, number: 1, title: "Study Joinery Styling", reason: "Harper and Lee asked us to style the new study shelving, which was not in the original scope.", status: "draft", gstRegistered: true, subtotalExGstCents: 540_00, gstCents: 54_00, totalCents: 594_00, createdBy: designerId, createdAt: at(-1), updatedAt: at(-1) });
  await db.insert(s.variationLines).values({ studioId, variationId, kind: "design_hours", description: "Styling the study shelving and sourcing objects", quantity: 1, unitCents: 0, minutes: 180, rateCents: 180_00, roomId: study.id, sortOrder: 0 });

  // 18. Tasks.
  const phaseIds = { brief: randomUUID(), concept: randomUUID(), selection: randomUUID(), presentation: randomUUID(), ordering: randomUUID() };
  await db.insert(s.projectPhases).values([
    { id: phaseIds.brief, studioId, projectId: ids.hero, name: "Brief", stage: "brief", plannedStart: day(-45), plannedEnd: day(-38), sortOrder: 0 },
    { id: phaseIds.concept, studioId, projectId: ids.hero, name: "Concept", stage: "concept", plannedStart: day(-38), plannedEnd: day(-25), sortOrder: 1 },
    { id: phaseIds.selection, studioId, projectId: ids.hero, name: "Selections", stage: "selection", plannedStart: day(-25), plannedEnd: day(-8), sortOrder: 2 },
    { id: phaseIds.presentation, studioId, projectId: ids.hero, name: "Presentation", stage: "presentation", plannedStart: day(-8), plannedEnd: day(5), sortOrder: 3 },
    { id: phaseIds.ordering, studioId, projectId: ids.hero, name: "Ordering and Install", stage: "ordering", plannedStart: day(5), plannedEnd: day(30), sortOrder: 4 },
  ]);
  const task = (title: string, phaseId: string, ownerId: string | null, status: "todo" | "in_progress" | "waiting" | "done", due: number, priority: "low" | "normal" | "high" = "normal", notes: string | null = null, owner?: string) => ({
    id: randomUUID(),
    studioId,
    projectId: ids.hero,
    title,
    notes,
    owner: owner ?? (ownerId ? people[ownerId] : null),
    ownerUserId: ownerId,
    assignedAt: ownerId ? at(due - 7) : null,
    assignedBy: ownerId ? adminId : null,
    startDate: day(due - 5),
    dueDate: day(due),
    priority,
    status,
    phaseId,
    done: status === "done",
    doneAt: status === "done" ? at(due) : null,
    createdBy: adminId,
    createdAt: at(Math.min(due - 7, -1)),
    updatedAt: at(Math.min(due, -1)),
  });
  const tasks = [
    task("Briefing meeting on site", phaseIds.brief, adminId, "done", -44),
    task("Measure up and site photos", phaseIds.brief, designerId, "done", -40),
    task("Concept moodboard", phaseIds.concept, designerId, "done", -30),
    task("Furniture layout on the floor plan", phaseIds.selection, designerId, "done", -18),
    task("Send rug samples in paler oat", phaseIds.presentation, designerId, "in_progress", 2, "high", "Harper asked for a lighter rug in the presentation comments."),
    task("Chase deposit for selections invoice", phaseIds.presentation, adminId, "todo", -1, "high", "INV-0142 is four days overdue."),
    task("Book a chair trial for Lee", phaseIds.presentation, designerId, "todo", 4, "normal", "Lee wants to sit in an Arden chair before ordering more."),
    task("Confirm sideboard wall measurement", phaseIds.presentation, null, "waiting", 6, "normal", null, "Client"),
    task("Send lighting order PO-1043", phaseIds.ordering, designerId, "todo", 7),
    task("Install and styling day", phaseIds.ordering, adminId, "todo", 28, "normal", "Bring steamer, hooks and the styling kit."),
  ];
  await db.insert(s.projectTasks).values(tasks.map((t, i) => ({ ...t, sortOrder: i })));
  const rugTask = tasks[4];
  await db.insert(s.taskSubtasks).values([
    { studioId, taskId: rugTask.id, title: "Request oat sample from Riverstone Rugs", done: true, sortOrder: 0 },
    { studioId, taskId: rugTask.id, title: "Drop sample at Wattlebird Lane", done: false, sortOrder: 1 },
    { studioId, taskId: rugTask.id, title: "Update the schedule once approved", done: false, sortOrder: 2 },
  ]);
  const commentId = randomUUID();
  await db.insert(s.taskComments).values({ id: commentId, studioId, taskId: rugTask.id, authorId: designerId, authorName: "Jordan Demo", body: "Avery, sample arrives Monday. Could you take it to the site on your way to the Banksia Rise meeting?", createdAt: at(-1, 2) });
  await db.insert(s.taskMentions).values({ studioId, taskId: rugTask.id, commentId, userId: adminId, createdAt: at(-1, 2) });
  await db.insert(s.taskLinks).values({ studioId, taskId: rugTask.id, targetType: "selection_item", targetId: livingRug.id, label: "RG-01 Rug", createdBy: designerId });
  await db.insert(s.taskActivity).values([
    { studioId, taskId: rugTask.id, projectId: ids.hero, userId: adminId, userName: "Avery Demo", action: "created", detail: "Created the task", createdAt: at(-4) },
    { studioId, taskId: rugTask.id, projectId: ids.hero, userId: designerId, userName: "Jordan Demo", action: "status", detail: "Moved to In Progress", createdAt: at(-2) },
    { studioId, taskId: rugTask.id, projectId: ids.hero, userId: designerId, userName: "Jordan Demo", action: "comment", detail: "Commented", createdAt: at(-1, 2) },
  ]);

  // 19. The client's portal thread and project mail.
  await db.insert(s.projectMessages).values([
    { studioId, projectId: ids.hero, authorName: "Harper Whitfield", fromStudio: false, body: "Hi team, the builder says the floors are sealed on Friday. Is the dining table still on track?", createdAt: at(-3), readByStudioAt: at(-3, 1) },
    { studioId, projectId: ids.hero, authorUserId: designerId, authorName: "Jordan Demo", fromStudio: true, body: "Hi Harper, yes. Kindred Timber confirmed it this week and delivery is booked for the morning. We will be there to check it.", createdAt: at(-3, 2), readByClientAt: at(-3, 4) },
    { studioId, projectId: ids.hero, authorName: "Lee Whitfield", fromStudio: false, body: "Great. One more thing: can we see the paler rug before we approve it?", createdAt: at(-1, 5) },
  ]);
  const clientThreadId = randomUUID();
  const tradeThreadId = randomUUID();
  const enquiryThreadId = randomUUID();
  await db.insert(s.mailThreads).values([
    { id: clientThreadId, studioId, projectId: ids.hero, subject: "[SA-0003] Window furnishings for the living room", kind: "client", status: "needs_reply", assignedTo: designerId, token: token(), lastMessageAt: at(-1, 3), lastInboundAt: at(-1, 3), createdBy: designerId, createdAt: at(-4), updatedAt: at(-1, 3) },
    { id: enquiryThreadId, studioId, projectId: null, subject: "Help with our new home in Banksia Rise", kind: "other", status: "needs_reply", token: token(), lastMessageAt: at(0, -2), lastInboundAt: at(0, -2), createdAt: at(0, -2), updatedAt: at(0, -2) },
    { id: tradeThreadId, studioId, projectId: ids.hero, subject: "[SA-0003] Pendant install over the dining table", kind: "trade", status: "waiting", assignedTo: designerId, token: token(), lastMessageAt: at(-2), lastInboundAt: at(-3), followUpAt: at(3), createdBy: designerId, createdAt: at(-3), updatedAt: at(-2) },
  ]);
  await db.insert(s.mailMessages).values([
    { studioId, threadId: clientThreadId, direction: "out", fromAddress: "jordan@studioanjudemo.example", fromName: "Jordan Demo", toAddresses: ["harper.whitfield@example.com"], subject: "[SA-0003] Window furnishings for the living room", bodyText: "Hi Harper,\n\nWould you like us to include sheer linen curtains for the living room? They would soften the afternoon light on the deck side. I can bring two samples next week.\n\nJordan", deliveryStatus: "delivered", sentBy: designerId, sentAt: at(-4), createdAt: at(-4), updatedAt: at(-4) },
    { studioId, threadId: clientThreadId, direction: "in", fromAddress: "harper.whitfield@example.com", fromName: "Harper Whitfield", toAddresses: ["jordan@studioanjudemo.example"], subject: "Re: [SA-0003] Window furnishings for the living room", bodyText: "Hi Jordan,\n\nYes please! Something that lets the light through but stops the glare on the TV. Could we also get a price for blinds in the main bedroom?\n\nThanks, Harper", createdAt: at(-1, 3), updatedAt: at(-1, 3) },
    { studioId, threadId: enquiryThreadId, direction: "in", fromAddress: "noa.bellweather@example.com", fromName: "Noa Bellweather", toAddresses: ["hello@studioanjudemo.example"], subject: "Help with our new home in Banksia Rise", bodyText: "Hi there,\n\nWe have just moved into a new four bedroom home in Banksia Rise and would love help furnishing the living room, dining room and main bedroom. Our budget is around $35,000 and we would like to start in February.\n\nYou can reach me on 0491 575 204.\n\nThanks, Noa", createdAt: at(0, -2), updatedAt: at(0, -2) },
    { studioId, threadId: tradeThreadId, direction: "in", fromAddress: "callum.brightline@example.com", fromName: "Callum Reyes", toAddresses: ["jordan@studioanjudemo.example"], subject: "[SA-0003] Pendant install over the dining table", bodyText: "Hi Jordan, happy to do the two pendants. Can you confirm the table centre point so I can set out the ceiling roses?", createdAt: at(-3), updatedAt: at(-3) },
    { studioId, threadId: tradeThreadId, direction: "out", fromAddress: "jordan@studioanjudemo.example", fromName: "Jordan Demo", toAddresses: ["callum.brightline@example.com"], subject: "Re: [SA-0003] Pendant install over the dining table", bodyText: "Hi Callum, the table centre is 2.4 m from the north wall and 2.1 m from the kitchen bench. Pendants 900 mm apart, 750 mm above the table top. Plan attached in the portal.", deliveryStatus: "delivered", sentBy: designerId, sentAt: at(-2), createdAt: at(-2), updatedAt: at(-2) },
    { studioId, threadId: tradeThreadId, direction: "note", fromAddress: "jordan@studioanjudemo.example", fromName: "Jordan Demo", subject: "Note", bodyText: "Callum prefers text messages on install days.", sentBy: designerId, createdAt: at(-2, 1), updatedAt: at(-2, 1) },
  ]);
  await db.insert(s.contacts).values([
    { studioId, name: "Callum Reyes", company: "Brightline Electrical", tradeType: "Electrician", email: "callum.brightline@example.com", phone: "0491 574 118", notes: "Reliable, books two weeks out.", createdBy: designerId },
    { studioId, name: "Bree Tanaka", company: "Paperbark Curtains and Blinds", tradeType: "Window Furnishings", email: "bree.paperbark@example.com", phone: "0491 574 632", createdBy: designerId },
  ]);

  const setups = await seedSetups(studioId, adminId, designerId);

  return {
    studioId,
    adminEmail: DEMO_ADMIN_EMAIL,
    designerEmail: DEMO_DESIGNER_EMAIL,
    ids: {
      setupClient: setups.client,
      setupProject: setups.project,
      setupRooms: setups.rooms,
      setupBrief: setups.brief,
      setupReview: setups.review,
      projectId: ids.hero,
      roomId: living.id,
      leadId: leadIds.castellan,
      agreementId: agreementIds.castellan,
      presentationId,
      renderId: heroRenderIds[0],
      supplierId: supplierIds.get("kt")!,
      productId: productIds.get("halcyon-sofa")!,
      clientId: ids.whitfield,
      planId,
      orderId,
      invoiceId: invoiceIds.heroSelections,
      signedAgreementId: agreementIds.whitfield,
      enquiryLeadId: leadIds.ashdown,
      schemeId: schemeIds[0],
      taskId: rugTask.id,
      mailThreadId: clientThreadId,
      enquiryThreadId,
      variationId,
      draftOrderId,
      inspirationItemId: inspirationIds[0],
    },
  };
}

// The same ids as seedLearnDemo returns, read from a demo studio that is already seeded, without changing anything.
// Each record is found by the fixed names, codes and numbers the seed gives it.
export async function learnDemoIds(): Promise<LearnDemo> {
  const { db } = await import("../lib/db");
  const s = await import("../lib/db/schema");
  const { and, asc, eq, isNull } = await import("drizzle-orm");
  const [studio] = await db.select({ id: s.studios.id }).from(s.studios).where(eq(s.studios.slug, DEMO_SLUG)).limit(1);
  if (!studio) throw new Error("The demo studio is not seeded yet. Run pnpm tsx scripts/learn-demo-seed.ts first.");
  const studioId = studio.id;
  const need = <T>(row: T | undefined, what: string): T => {
    if (!row) throw new Error(`The demo studio has no ${what}. Run pnpm tsx scripts/learn-demo-seed.ts again.`);
    return row;
  };
  const [project] = await db.select({ id: s.projects.id }).from(s.projects).where(and(eq(s.projects.studioId, studioId), eq(s.projects.code, "SA-0003"))).limit(1);
  const projectId = need(project, "hero project").id;
  const [room] = await db.select({ id: s.rooms.id }).from(s.rooms).where(and(eq(s.rooms.studioId, studioId), eq(s.rooms.projectId, projectId), eq(s.rooms.name, "Living Room"))).limit(1);
  const roomId = need(room, "living room").id;
  const [lead] = await db.select({ id: s.leads.id }).from(s.leads).where(and(eq(s.leads.studioId, studioId), eq(s.leads.clientName, "Priya Castellan"))).limit(1);
  const [enquiry] = await db.select({ id: s.leads.id }).from(s.leads).where(and(eq(s.leads.studioId, studioId), eq(s.leads.clientName, "Marlowe and Quinn Ashdown"))).limit(1);
  const leadId = need(lead, "lead").id;
  const [agreement] = await db.select({ id: s.agreements.id }).from(s.agreements).where(and(eq(s.agreements.studioId, studioId), eq(s.agreements.leadId, leadId))).limit(1);
  const [signed] = await db.select({ id: s.agreements.id }).from(s.agreements).where(and(eq(s.agreements.studioId, studioId), eq(s.agreements.projectId, projectId), eq(s.agreements.status, "signed"))).limit(1);
  const [presentation] = await db.select({ id: s.presentations.id }).from(s.presentations).where(and(eq(s.presentations.studioId, studioId), eq(s.presentations.projectId, projectId), eq(s.presentations.status, "published"))).limit(1);
  const [render] = await db.select({ id: s.renders.id }).from(s.renders).where(and(eq(s.renders.studioId, studioId), eq(s.renders.roomId, roomId), isNull(s.renders.schemeId))).limit(1);
  const [supplier] = await db.select({ id: s.suppliers.id }).from(s.suppliers).where(and(eq(s.suppliers.studioId, studioId), eq(s.suppliers.name, "Kindred Timber Co"))).limit(1);
  const [product] = await db.select({ id: s.products.id }).from(s.products).where(and(eq(s.products.studioId, studioId), eq(s.products.externalId, "halcyon-sofa"))).limit(1);
  const [client] = await db.select({ id: s.clients.id }).from(s.clients).where(and(eq(s.clients.studioId, studioId), eq(s.clients.name, "Harper and Lee Whitfield"))).limit(1);
  const [plan] = await db.select({ id: s.floorPlans.id }).from(s.floorPlans).where(and(eq(s.floorPlans.studioId, studioId), eq(s.floorPlans.projectId, projectId))).limit(1);
  const [order] = await db.select({ id: s.supplierRequests.id }).from(s.supplierRequests).where(and(eq(s.supplierRequests.studioId, studioId), eq(s.supplierRequests.poNumber, "PO-1042"))).limit(1);
  const [draftOrder] = await db.select({ id: s.supplierRequests.id }).from(s.supplierRequests).where(and(eq(s.supplierRequests.studioId, studioId), eq(s.supplierRequests.poNumber, "PO-1043"))).limit(1);
  const [invoice] = await db.select({ id: s.invoices.id }).from(s.invoices).where(and(eq(s.invoices.studioId, studioId), eq(s.invoices.xeroNumber, "INV-0142"))).limit(1);
  const [scheme] = await db.select({ id: s.roomSchemes.id }).from(s.roomSchemes).where(and(eq(s.roomSchemes.studioId, studioId), eq(s.roomSchemes.roomId, roomId))).orderBy(asc(s.roomSchemes.position)).limit(1);
  const [task] = await db.select({ id: s.projectTasks.id }).from(s.projectTasks).where(and(eq(s.projectTasks.studioId, studioId), eq(s.projectTasks.projectId, projectId), eq(s.projectTasks.title, "Send rug samples in paler oat"))).limit(1);
  const [thread] = await db.select({ id: s.mailThreads.id }).from(s.mailThreads).where(and(eq(s.mailThreads.studioId, studioId), eq(s.mailThreads.projectId, projectId), eq(s.mailThreads.kind, "client"))).limit(1);
  const [enquiryThread] = await db.select({ id: s.mailThreads.id }).from(s.mailThreads).where(and(eq(s.mailThreads.studioId, studioId), isNull(s.mailThreads.projectId), eq(s.mailThreads.subject, "Help with our new home in Banksia Rise"))).limit(1);
  const [variation] = await db.select({ id: s.variations.id }).from(s.variations).where(and(eq(s.variations.studioId, studioId), eq(s.variations.projectId, projectId), eq(s.variations.number, 1))).limit(1);
  const [inspiration] = await db.select({ id: s.inspirationItems.id }).from(s.inspirationItems).where(and(eq(s.inspirationItems.studioId, studioId), eq(s.inspirationItems.projectId, projectId), eq(s.inspirationItems.title, "Linen and Oak Living"))).limit(1);
  return {
    studioId,
    adminEmail: DEMO_ADMIN_EMAIL,
    designerEmail: DEMO_DESIGNER_EMAIL,
    ids: {
      ...(await setupIds(studioId)),
      projectId,
      roomId,
      leadId,
      agreementId: need(agreement, "sent proposal").id,
      presentationId: need(presentation, "published presentation").id,
      renderId: need(render, "living room render").id,
      supplierId: need(supplier, "supplier").id,
      productId: need(product, "product").id,
      clientId: need(client, "client").id,
      planId: need(plan, "floor plan").id,
      orderId: need(order, "sent order").id,
      invoiceId: need(invoice, "outstanding invoice").id,
      signedAgreementId: need(signed, "signed agreement").id,
      enquiryLeadId: need(enquiry, "website enquiry").id,
      schemeId: need(scheme, "scheme").id,
      taskId: need(task, "task").id,
      mailThreadId: need(thread, "mail thread").id,
      enquiryThreadId: need(enquiryThread, "enquiry email").id,
      variationId: need(variation, "variation").id,
      draftOrderId: need(draftOrder, "draft order").id,
      inspirationItemId: need(inspiration, "inspiration item").id,
    },
  };
}

// Run directly with tsx. Importing this file from another script does nothing until seedLearnDemo is called.
if (process.argv[1] && /learn-demo-seed\.ts$/.test(process.argv[1])) {
  seedLearnDemo()
    .then((demo) => {
      console.log(JSON.stringify(demo, null, 2));
    })
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}
