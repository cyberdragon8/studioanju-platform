import "server-only";
import { and, eq, isNotNull, sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import { products, projects, rooms, roomSlots, styleProfiles } from "@/lib/db/schema";
import { WALKWAY_MM } from "@/lib/plans/layout";
import { GST_RATE_BPS } from "@/lib/pricing/money";
import type { SellPolicy } from "@/lib/selection/figures";
import { quantityInRoom } from "@/lib/selection/locations";
import { loadSchedule } from "@/lib/selection/queries";
import { remainingBudget, styleCloseness, styleLabel, type BudgetLimit, type RoomRanking, type RoomSize } from "./room-fit";

export type { RoomRanking } from "./room-fit";

// The room the catalogue is searching for, read once per page: its size, what is left of its budget, its style,
// and the project's pricing. And the database form of the room sums in room-fit.ts, for ordering and filtering a
// whole list of products without reading every one of them into the server.

export type RoomContext = {
  projectId: string;
  roomId: string;
  /** The item in Selections being found a product for, when there is one. */
  slotId: string | null;
  roomName: string;
  projectName: string;
  size: RoomSize;
  /** What is left for the item, on the budget's GST basis. Null when the room has no budget. */
  budget: BudgetLimit | null;
  styleName: string | null;
  styleVector: number[] | null;
  policy: SellPolicy;
};

/**
 * Reads the room, and the item when one is named, for a project in this studio. Null when any of them is not
 * this studio's. The budget left is the room's budget less what is chosen in it, with what is chosen for the item
 * added back, since a new product would replace it.
 */
export async function loadRoomContext(studioId: string, target: { projectId: string; roomId: string; slotId?: string | null; quantity?: number }): Promise<RoomContext | null> {
  const [[row], slotRows, profiles] = await Promise.all([
    db
      .select({ roomName: rooms.name, lengthMm: rooms.lengthMm, widthMm: rooms.widthMm, heightMm: rooms.heightMm, budgetCents: rooms.budgetCents, projectName: projects.name, gstInclusive: projects.gstInclusive })
      .from(rooms)
      .innerJoin(projects, eq(rooms.projectId, projects.id))
      .where(and(eq(rooms.studioId, studioId), eq(rooms.projectId, target.projectId), eq(rooms.id, target.roomId)))
      .limit(1),
    target.slotId
      ? db
          .select({ id: roomSlots.id })
          .from(roomSlots)
          .where(and(eq(roomSlots.studioId, studioId), eq(roomSlots.projectId, target.projectId), eq(roomSlots.id, target.slotId)))
          .limit(1)
      : Promise.resolve([]),
    db
      .select({ roomId: styleProfiles.roomId, content: styleProfiles.content, embedding: styleProfiles.embedding })
      .from(styleProfiles)
      .where(and(eq(styleProfiles.studioId, studioId), eq(styleProfiles.projectId, target.projectId))),
  ]);
  if (!row) return null;
  const slotId = slotRows[0]?.id ?? null;
  // The room's own style profile if it has one, otherwise the project's.
  const profile = profiles.find((p) => p.roomId === target.roomId) ?? profiles.find((p) => p.roomId === null) ?? null;

  // The schedule is read only when there is a budget to measure against.
  const schedule = row.budgetCents != null ? await loadSchedule(studioId, target.projectId) : null;
  const policy = schedule?.policy ?? (await projectPolicy(studioId, target.projectId));
  let budget: BudgetLimit | null = null;
  let quantity = Math.max(1, target.quantity ?? 1);
  if (schedule && row.budgetCents != null) {
    const room = schedule.rooms.find((r) => r.id === target.roomId);
    const spent = room ? (row.gstInclusive ? room.totals.sellCents : room.totals.sellExGstCents) : 0;
    // The item may live in another room and be placed in this one, so it is looked for across the project.
    const slot = slotId ? schedule.rooms.flatMap((r) => r.slots.map((s) => ({ slot: s, homeRoomId: r.id }))).find((s) => s.slot.id === slotId) : null;
    let itemSpent = 0;
    if (slot) {
      const here = quantityInRoom(target.roomId, slot.homeRoomId, slot.slot.quantity, slot.slot.placements);
      if (here > 0) quantity = here;
      const chosen = slot.slot.options.find((o) => o.selected);
      if (chosen?.figures.sellCents != null && chosen.figures.costCents != null && here > 0) {
        const total = chosen.figures.sellCents * here;
        itemSpent = row.gstInclusive ? total : Math.round((total * 10000) / (10000 + GST_RATE_BPS));
      }
    }
    const remainingCents = remainingBudget({ roomBudgetCents: row.budgetCents, roomSpentCents: spent, itemSpentCents: itemSpent });
    budget = remainingCents == null ? null : { remainingCents, includesGst: row.gstInclusive, quantity };
  }

  return {
    projectId: target.projectId,
    roomId: target.roomId,
    slotId,
    roomName: row.roomName,
    projectName: row.projectName,
    size: { lengthMm: row.lengthMm, widthMm: row.widthMm, heightMm: row.heightMm },
    budget,
    styleName: styleLabel(profile?.content.keywords),
    styleVector: profile?.embedding ?? null,
    policy,
  };
}

async function projectPolicy(studioId: string, projectId: string): Promise<SellPolicy> {
  const [p] = await db.select({ sellPolicy: projects.sellPolicy, sellAdjustBps: projects.sellAdjustBps }).from(projects).where(and(eq(projects.studioId, studioId), eq(projects.id, projectId))).limit(1);
  return { policy: p?.sellPolicy === "markup" || p?.sellPolicy === "discount" ? p.sellPolicy : "retail", adjustBps: p?.sellAdjustBps ?? 0 };
}

// How many of the nearest looks to the room's style are scored. The vector index hands them over in milliseconds.
const STYLE_POOL = 400;

/** The products whose look is nearest the room's style, each with how close it is, by the vector index alone. */
export async function styleClosenessFor(studioId: string, vector: number[] | null): Promise<Map<string, number>> {
  if (!vector) return new Map();
  const towards = sql`${products.lookEmbedding} <=> ${JSON.stringify(vector)}::vector`;
  const [, , rows] = await db.batch([
    db.execute(sql`set local hnsw.ef_search = ${sql.raw(String(STYLE_POOL))}`),
    db.execute(sql`set local hnsw.iterative_scan = relaxed_order`),
    db
      .select({ id: products.id, distance: sql<number>`${towards}`.mapWith(Number) })
      .from(products)
      .where(and(eq(products.studioId, studioId), isNotNull(products.lookEmbedding)))
      .orderBy(towards)
      .limit(STYLE_POOL),
  ]);
  return styleCloseness(rows);
}

// ----- The same sums in the database -----

const n = (value: number) => sql.raw(String(Math.round(value)));

/** What the studio pays for one at the lowest price, as tradeCost works it out: trade price, brand rule, category rule, supplier discount. */
function costSql(rules: RoomRanking["rules"]): SQL {
  const ruleCases = (kind: "brand" | "category") =>
    rules
      .filter((r) => r.matchType === kind)
      .map((r) => sql`when ${products.supplierId} = ${r.supplierId}::uuid and lower(trim(coalesce(${kind === "brand" ? products.brand : products.category}, ''))) = ${r.matchValue.trim().toLowerCase()} then ${n(r.discountBps)}`);
  const cases = [...ruleCases("brand"), ...ruleCases("category")];
  const supplierDiscount = sql`(select s.default_discount_bps from suppliers s where s.id = ${products.supplierId})`;
  const discount = cases.length ? sql`(case ${sql.join(cases, sql` `)} else ${supplierDiscount} end)` : supplierDiscount;
  return sql`case when ${products.minTradeCents} is not null then ${products.minTradeCents}::numeric when ${products.minRetailCents} is null then null else round(${products.minRetailCents}::numeric * (10000 - ${discount}) / 10000) end`;
}

/** What the client pays for one, including GST, under the project's pricing. */
function sellSql(ranking: RoomRanking): SQL {
  const { policy, adjustBps } = ranking.policy;
  if (policy === "markup") return sql`round((${costSql(ranking.rules)}) * ${n(10000 + adjustBps)} / 10000)`;
  if (policy === "discount") return sql`round(${products.minRetailCents}::numeric * ${n(10000 - adjustBps)} / 10000)`;
  return sql`${products.minRetailCents}::numeric`;
}

/** 1 when the product fits the room, -1 when it is too big, 0 when either size is unknown. As sizeFit. */
export function sizeFitSql(size: RoomSize): SQL {
  const { lengthMm: L, widthMm: W, heightMm: H } = size;
  if (!(L && L > 0) || !(W && W > 0)) return sql`0`;
  // Rugs lie under the furniture and need no walkway, by the same words as isFlat.
  const clearance = sql`(case when (coalesce(${products.productType}, '') || ' ' || ${products.name}) ~* '\\mrugs?\\M' then 0 else ${n(WALKWAY_MM)} end)`;
  const w = products.widthMm;
  const d = products.depthMm;
  const ceiling = H && H > 0 ? sql`(coalesce(${products.heightMm}, 0) <= 0 or ${products.heightMm} <= ${n(H)})` : sql`true`;
  return sql`(case when coalesce(${w}, 0) <= 0 or coalesce(${d}, 0) <= 0 then 0 when ((${w} <= ${n(L)} and ${d} + ${clearance} <= ${n(W)}) or (${w} <= ${n(W)} and ${d} + ${clearance} <= ${n(L)})) and ${ceiling} then 1 else -1 end)`;
}

/** 1 when the product is within what is left of the budget, -1 when over, 0 with no budget or no price. As budgetFit. */
export function budgetFitSql(ranking: RoomRanking): SQL {
  const b = ranking.budget;
  if (!b) return sql`0`;
  const total = sql`((${sellSql(ranking)}) * ${n(Math.max(1, b.quantity))})`;
  const spend = b.includesGst ? total : sql`round(${total} * 10000 / ${n(10000 + GST_RATE_BPS)})`;
  return sql`(case when (${sellSql(ranking)}) is null then 0 when ${spend} <= ${n(b.remainingCents)} then 1 else -1 end)`;
}

/** How close the product's look is to the room's style, from the nearest looks found. 0 outside them. */
function styleSql(closeness: Map<string, number>): SQL {
  if (!closeness.size) return sql`0`;
  const json = JSON.stringify(Object.fromEntries(closeness));
  return sql`coalesce((${json}::jsonb ->> ${products.id}::text)::float8, 0)`;
}

/** The room score as fitScore works it out, for ordering in the database. */
export function fitScoreSql(ranking: RoomRanking): SQL {
  return sql`(0.35 * ${sizeFitSql(ranking.size)} + 0.35 * ${budgetFitSql(ranking)} + 0.3 * ${styleSql(ranking.closeness)})`;
}

/** Show Only What Fits, in the database: not too big and not over budget. */
export function fitsOnlySql(ranking: RoomRanking): SQL {
  return sql`(${sizeFitSql(ranking.size)} >= 0 and ${budgetFitSql(ranking)} >= 0)`;
}
