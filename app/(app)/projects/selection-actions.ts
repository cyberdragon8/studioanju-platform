"use server";

import { reindexSoon } from "@/lib/knowledge/sync";
import { and, asc, eq, max } from "drizzle-orm";
import { embedText } from "@/lib/ai/embed";
import { rankProducts } from "@/lib/ai/rank-products";
import { suggestSlots } from "@/lib/ai/suggest-slots";
import { can } from "@/lib/auth/permissions";
import type { StudioContext } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { productVariants, roomSlots, slotLocations, slotOptions, styleProfiles } from "@/lib/db/schema";
import { marginGate } from "@/lib/finance/margin-guard";
import { formatDimensions } from "@/lib/format";
import { optimise, type OptRoom } from "@/lib/pricing/optimise";
import { getRoom } from "@/lib/projects/queries";
import { parseMoney } from "@/lib/pricing/money";
import { againstBudget } from "@/lib/selection/figures";
import { isDuplicateCode, nextCode, normaliseCode } from "@/lib/selection/codes";
import { parseFieldValues } from "@/lib/selection/custom-fields";
import { fitPlacements } from "@/lib/selection/locations";
import { findCandidates, getSlot, loadSchedule } from "@/lib/selection/queries";
import { codePrefix, defaultCategory, asScheduleType } from "@/lib/selection/schedule-types";
import { fail, ids, invalid, log, missing, projectScope, slotScope } from "@/lib/selection/scope";
import { loadFields, projectCodes } from "@/lib/selection/server";
import { catalogueSearchSchema, customFieldKey, customFormKey, minFitSchema, quantitySchema, slotSchema, suggestedSlotsSchema } from "@/lib/validation/selection";
import { blank } from "@/lib/validation/projects";
import { productTrendScores, trendContextFor } from "@/lib/trends/queries";
import { nudgeFit, picksTrendNote, trendChip } from "@/lib/trends/rules";
import { safeError } from "@/lib/log/safe-error";

// ----- Items a room needs -----

export async function saveSlot(projectId: string, roomId: string, slotId: string | null, input: unknown, marginAck?: unknown) {
  reindexSoon({ type: "room", projectId });
  const parsed = slotSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const s = await projectScope(projectId);
  if (!s || !ids(roomId) || !(await getRoom(s.ctx.studio.id, projectId, roomId))) return missing;
  // Setting an exact client price is a pricing decision, so it needs the right to see costs.
  const mayPrice = can({ platformRole: s.ctx.user.platformRole, role: s.ctx.role }, "projects.view_costs");
  const data = parsed.data;
  const studioId = s.ctx.studio.id;
  const [codes, fields] = await Promise.all([projectCodes(studioId, projectId), data.custom ? loadFields(studioId) : null]);
  const existing = slotId ? codes.find((c) => c.id === slotId) : null;
  if (slotId && (!ids(slotId) || !existing)) return missing;

  // Left alone when the form did not send them, so the short Add an Item form never clears what an item has.
  const scheduleType = data.scheduleType === undefined ? (existing?.scheduleType ?? "ffe") : asScheduleType(data.scheduleType);
  const category = data.category === undefined ? (existing ? existing.category : defaultCategory[asScheduleType(scheduleType)]) : blank(data.category);
  let docCode = data.docCode === undefined ? (existing?.docCode ?? null) : normaliseCode(data.docCode);
  // A new item with no code typed takes the next one for its prefix.
  if (!slotId && !docCode) docCode = nextCode(codePrefix({ scheduleType, category }), codes.map((c) => c.docCode));

  let customValues: Record<string, string | number | boolean> | undefined;
  if (data.custom && fields) {
    const typed = Object.fromEntries(Object.entries(data.custom).map(([key, value]) => [customFieldKey(key), value]));
    const checked = parseFieldValues(fields, category, typed);
    if (!checked.ok) return { ok: false as const, fieldErrors: Object.fromEntries(Object.entries(checked.errors).map(([key, message]) => [`custom.${customFormKey(key)}`, [message]])) as Record<string, string[] | undefined> };
    customValues = checked.values;
  }

  const values = {
    name: data.name,
    searchTerms: blank(data.searchTerms),
    quantity: Number(data.quantity),
    notes: blank(data.notes),
    scheduleType,
    category,
    docCode,
    ...(data.revision === undefined ? {} : { revision: blank(data.revision) }),
    ...(customValues ? { customValues } : {}),
    ...(mayPrice ? { sellOverrideCents: parseMoney(data.clientPrice) } : {}),
  };
  // A code already on another item is allowed, since some studios reuse one on purpose, but it is pointed out.
  const duplicate = isDuplicateCode(docCode, codes, slotId);
  if (slotId) {
    // A new exact client price is a price override, so the margin is checked as the project would stand with it.
    const price = mayPrice ? parseMoney(data.clientPrice) : null;
    if (price != null) {
      const current = await getSlot(studioId, projectId, slotId);
      if (current && current.slot.sellOverrideCents !== price) {
        const stop = await marginGate(s.ctx, s.project, "price_override", marginAck, { overrideSlot: { slotId, sellCents: price, policy: { policy: "retail", adjustBps: 0 } } });
        if (stop) return stop;
      }
    }
    const updated = await db
      .update(roomSlots)
      .set(values)
      .where(and(eq(roomSlots.studioId, studioId), eq(roomSlots.projectId, projectId), eq(roomSlots.id, slotId)))
      .returning({ id: roomSlots.id });
    return updated[0] ? { ok: true as const, id: slotId, docCode, duplicate } : missing;
  }
  const [{ last }] = await db.select({ last: max(roomSlots.sortOrder) }).from(roomSlots).where(and(eq(roomSlots.studioId, studioId), eq(roomSlots.roomId, roomId)));
  const [created] = await db.insert(roomSlots).values({ studioId, projectId, roomId, sortOrder: (last ?? -1) + 1, ...values }).returning({ id: roomSlots.id });
  await log(s.ctx, "schedule.item_added", projectId, { name: values.name });
  return { ok: true as const, id: created.id, docCode, duplicate };
}

// Changes how many of an item are needed, straight from the schedule table.
export async function setSlotQuantity(projectId: string, slotId: string, quantity: number) {
  reindexSoon({ type: "room", projectId });
  const parsed = quantitySchema.safeParse(quantity);
  if (!parsed.success) return fail("Enter a quantity between 1 and 200");
  const s = await slotScope(projectId, slotId);
  if (!s) return missing;
  await db.update(roomSlots).set({ quantity: parsed.data }).where(and(eq(roomSlots.studioId, s.ctx.studio.id), eq(roomSlots.projectId, projectId), eq(roomSlots.id, slotId)));
  // If the item is also in other rooms and the new total no longer covers them, what is placed elsewhere is trimmed
  // to fit, so the rooms always add up to the total.
  const placed = await db.select({ id: slotLocations.id, roomId: slotLocations.roomId, quantity: slotLocations.quantity }).from(slotLocations).where(and(eq(slotLocations.studioId, s.ctx.studio.id), eq(slotLocations.slotId, slotId))).orderBy(asc(slotLocations.createdAt));
  if (placed.reduce((n, p) => n + p.quantity, 0) > parsed.data) {
    const kept = new Map(fitPlacements(parsed.data, placed).map((p) => [p.roomId, p.quantity]));
    for (const row of placed) {
      const quantity = kept.get(row.roomId) ?? 0;
      if (quantity === 0) await db.delete(slotLocations).where(and(eq(slotLocations.studioId, s.ctx.studio.id), eq(slotLocations.id, row.id)));
      else if (quantity !== row.quantity) await db.update(slotLocations).set({ quantity }).where(and(eq(slotLocations.studioId, s.ctx.studio.id), eq(slotLocations.id, row.id)));
    }
  }
  await log(s.ctx, "schedule.quantity_changed", projectId, { slot: s.slot.name, from: s.slot.quantity, to: parsed.data });
  return { ok: true as const };
}

export async function deleteSlot(projectId: string, slotId: string) {
  reindexSoon({ type: "room", projectId });
  const s = await slotScope(projectId, slotId);
  if (!s) return missing;
  await db.delete(roomSlots).where(and(eq(roomSlots.studioId, s.ctx.studio.id), eq(roomSlots.id, slotId)));
  await log(s.ctx, "schedule.item_removed", projectId, { name: s.slot.name });
  return { ok: true as const };
}

async function profileFor(ctx: StudioContext, projectId: string, roomId: string) {
  const rows = await db
    .select({ roomId: styleProfiles.roomId, content: styleProfiles.content, embedding: styleProfiles.embedding })
    .from(styleProfiles)
    .where(and(eq(styleProfiles.studioId, ctx.studio.id), eq(styleProfiles.projectId, projectId)));
  // The room's own profile if it has one, otherwise the project's.
  return rows.find((r) => r.roomId === roomId) ?? rows.find((r) => r.roomId === null) ?? null;
}

// Returns ideas for the designer to tick. Nothing is added here.
export async function suggestRoomSlots(projectId: string, roomId: string) {
  const s = await projectScope(projectId);
  const room = s && ids(roomId) ? await getRoom(s.ctx.studio.id, projectId, roomId) : null;
  if (!s || !room) return missing;
  const existing = await db.select({ name: roomSlots.name }).from(roomSlots).where(and(eq(roomSlots.studioId, s.ctx.studio.id), eq(roomSlots.roomId, roomId)));
  const profile = await profileFor(s.ctx, projectId, roomId);
  try {
    const suggestions = await suggestSlots({
      roomName: room.name,
      roomType: room.type,
      dimensions: formatDimensions(room.lengthMm, room.widthMm, room.heightMm),
      brief: s.project.brief,
      scope: s.project.scope,
      constraints: s.project.constraints,
      style: profile?.content.summary ?? null,
      existing: existing.map((e) => e.name),
    });
    return { ok: true as const, suggestions };
  } catch (error) {
    console.error("Slot suggestion failed", safeError(error));
    return fail("Suggestions could not be made just now. Try again in a moment.");
  }
}

export async function addSuggestedSlots(projectId: string, roomId: string, input: unknown) {
  reindexSoon({ type: "room", projectId });
  const parsed = suggestedSlotsSchema.safeParse(input);
  if (!parsed.success) return fail("Tick at least one item to add.");
  const s = await projectScope(projectId);
  if (!s || !ids(roomId) || !(await getRoom(s.ctx.studio.id, projectId, roomId))) return missing;
  const [{ last }] = await db.select({ last: max(roomSlots.sortOrder) }).from(roomSlots).where(and(eq(roomSlots.studioId, s.ctx.studio.id), eq(roomSlots.roomId, roomId)));
  // Each new item takes the next furniture code, numbered on from the highest in use.
  const used = (await projectCodes(s.ctx.studio.id, projectId)).map((c) => c.docCode);
  const prefix = codePrefix({ scheduleType: "ffe", category: null });
  await db.insert(roomSlots).values(
    parsed.data.map((item, i) => {
      const docCode = nextCode(prefix, used);
      used.push(docCode);
      return { studioId: s.ctx.studio.id, projectId, roomId, name: item.name, quantity: item.quantity, searchTerms: blank(item.searchTerms), sortOrder: (last ?? -1) + 1 + i, docCode };
    }),
  );
  await log(s.ctx, "schedule.items_added", projectId, { count: parsed.data.length });
  return { ok: true as const, added: parsed.data.length };
}

// ----- Product options for an item -----

const words = (text: string) => text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

// Searches the catalogue for products that suit the item and the room's style, and saves them as options to consider.
// Nothing is selected for the designer.
export async function findOptions(projectId: string, slotId: string) {
  const s = await slotScope(projectId, slotId);
  if (!s) return missing;
  const { ctx, slot, room, project } = s;
  const profile = await profileFor(ctx, projectId, room.id);

  try {
    const embedding = profile?.embedding ?? (await embedText([slot.name, slot.searchTerms, project.brief].filter(Boolean).join(". ")));
    const longestWall = Math.max(room.lengthMm ?? 0, room.widthMm ?? 0) || null;
    // Match on the item's name first, so "Sofa" finds sofas rather than everything made of linen.
    // The search words are the fallback for when the name finds nothing.
    const search = (list: string[]) => findCandidates(ctx.studio.id, { words: list, embedding, maxSizeMm: longestWall, limit: 24 });
    let candidates = await search(words(slot.name));
    if (!candidates.length && slot.searchTerms) candidates = await search(words(slot.searchTerms));
    if (!candidates.length) return { ok: true as const, added: 0, message: `Nothing in the catalogue matches "${slot.name}". Try different search words on the item, or add products from more suppliers.` };

    let picks = await rankProducts({ item: slot.name, quantity: slot.quantity, roomName: room.name, roomSize: formatDimensions(room.lengthMm, room.widthMm, room.heightMm), notes: slot.notes, profile: profile?.content ?? null, brief: project.brief, candidates });
    if (!picks.length) return { ok: true as const, added: 0, message: `The catalogue has products matching those words, but none are a good "${slot.name}" for this room. Try different search words.` };

    // With trends switched on for this project, the approved brief adds a small trend term to each pick's fit (at most
    // 10, 20 or 30 percent of it). Off, or with no approved brief, the picks are exactly as the ranking gave them.
    let trendNote: string | null = null;
    const trend = await trendContextFor(ctx.studio.id, projectId, "products");
    if (trend) {
      const productOf = new Map(candidates.map((c) => [c.variantId, c.productId]));
      const scores = await productTrendScores(ctx.studio.id, trend, picks.flatMap((p) => productOf.get(p.variantId) ?? [])).catch(() => new Map());
      const scored = picks.map((p) => scores.get(productOf.get(p.variantId) ?? ""));
      picks = picks.map((p, i) => ({ ...p, fitScore: nudgeFit(p.fitScore, scored[i]?.score ?? 0, trend.cap) }));
      trendNote = picksTrendNote(scored.map((s) => trendChip(s)));
    }

    for (const pick of picks) {
      await db
        .insert(slotOptions)
        .values({ studioId: ctx.studio.id, slotId, variantId: pick.variantId, fitScore: pick.fitScore, reason: pick.reason, source: "ai" })
        .onConflictDoUpdate({ target: [slotOptions.slotId, slotOptions.variantId], set: { fitScore: pick.fitScore, reason: pick.reason } });
    }
    await log(ctx, "schedule.options_found", projectId, { slot: slot.name, count: picks.length, usedProfile: Boolean(profile) });
    const profileNote = profile ? null : "No style profile is saved yet, so these were matched on the brief alone. Save a style profile for better matches.";
    return { ok: true as const, added: picks.length, message: [profileNote, trendNote].filter(Boolean).join(" ") || null };
  } catch (error) {
    console.error("Finding options failed", safeError(error));
    return fail("Options could not be found just now. Try again in a moment.");
  }
}

export async function searchCatalogue(projectId: string, input: unknown) {
  const parsed = catalogueSearchSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const s = await projectScope(projectId);
  if (!s) return missing;
  const results = await findCandidates(s.ctx.studio.id, { words: words(parsed.data.q), embedding: null, maxSizeMm: null, limit: 8 });
  return { ok: true as const, results: results.map((r) => ({ variantId: r.variantId, name: r.name, detail: [r.brand, r.category].filter(Boolean).join(", "), retailCents: r.retailCents })) };
}

export async function addOption(projectId: string, slotId: string, variantId: string) {
  reindexSoon({ type: "room", projectId });
  const s = await slotScope(projectId, slotId);
  if (!s || !ids(variantId)) return missing;
  const variant = await db.select({ id: productVariants.id }).from(productVariants).where(and(eq(productVariants.studioId, s.ctx.studio.id), eq(productVariants.id, variantId))).limit(1);
  if (!variant[0]) return fail("That product is no longer in the catalogue.");
  // A product the designer picked by hand is taken to be a strong fit.
  await db.insert(slotOptions).values({ studioId: s.ctx.studio.id, slotId, variantId, fitScore: 85, source: "manual", reason: "Added by the designer." }).onConflictDoNothing();
  return { ok: true as const };
}

async function setSelection(ctx: StudioContext, slotId: string, optionId: string | null, locked: boolean) {
  await db.update(slotOptions).set({ selected: false, locked: false }).where(and(eq(slotOptions.studioId, ctx.studio.id), eq(slotOptions.slotId, slotId)));
  if (optionId) await db.update(slotOptions).set({ selected: true, locked }).where(and(eq(slotOptions.studioId, ctx.studio.id), eq(slotOptions.slotId, slotId), eq(slotOptions.id, optionId)));
}

// Selects one option for an item (or none), optionally locking it so the optimiser leaves it alone.
export async function chooseOption(projectId: string, slotId: string, optionId: string | null, locked: boolean) {
  reindexSoon({ type: "room", projectId });
  const s = await slotScope(projectId, slotId);
  if (!s || (optionId !== null && !ids(optionId))) return missing;
  await setSelection(s.ctx, slotId, optionId, locked);
  await log(s.ctx, optionId ? "schedule.option_chosen" : "schedule.option_cleared", projectId, { slot: s.slot.name, locked });
  return { ok: true as const };
}

export async function removeOption(projectId: string, slotId: string, optionId: string) {
  reindexSoon({ type: "room", projectId });
  const s = await slotScope(projectId, slotId);
  if (!s || !ids(optionId)) return missing;
  await db.delete(slotOptions).where(and(eq(slotOptions.studioId, s.ctx.studio.id), eq(slotOptions.slotId, slotId), eq(slotOptions.id, optionId)));
  return { ok: true as const };
}

// ----- Optimiser -----

async function runOptimiser(ctx: StudioContext, projectId: string, project: { budgetCents: number | null; gstInclusive: boolean }, minFit: number) {
  const schedule = await loadSchedule(ctx.studio.id, projectId);
  const rooms: OptRoom[] = schedule.rooms.map((room) => ({
    id: room.id,
    budgetCents: room.budgetCents,
    slots: room.slots.map((slot) => ({
      id: slot.id,
      quantity: slot.quantity,
      lockedOptionId: slot.options.find((o) => o.locked && o.selected)?.id ?? null,
      options: slot.options
        // Only products that can actually be bought are considered. A locked choice is always kept.
        .filter((o) => o.figures.sellCents != null && o.figures.marginExGstCents != null && ((o.locked && o.selected) || (!o.discontinued && o.available)))
        .map((o) => ({ id: o.id, sellCents: againstBudget(o.figures.sellCents!, project.gstInclusive), marginCents: o.figures.marginExGstCents!, fit: o.fitScore })),
    })),
  }));
  const result = optimise(rooms, project.budgetCents, minFit);

  const changes: { room: string; slot: string; slotId: string; from: string | null; to: string | null; toOptionId: string | null }[] = [];
  for (const room of schedule.rooms) {
    for (const slot of room.slots) {
      if (!slot.options.length) continue;
      const current = slot.options.find((o) => o.selected);
      if (current?.locked) continue;
      const nextId = result.choices[slot.id] ?? null;
      if ((current?.id ?? null) === nextId) continue;
      changes.push({ room: room.name, slot: slot.name, slotId: slot.id, from: current?.productName ?? null, to: slot.options.find((o) => o.id === nextId)?.productName ?? null, toOptionId: nextId });
    }
  }
  const unfilled = schedule.rooms.flatMap((room) => room.slots.filter((slot) => slot.options.length && result.unfilled.includes(slot.id)).map((slot) => `${slot.name} (${room.name})`));
  return { result, changes, unfilled, before: schedule.totals };
}

// Shows what the optimiser would change. Nothing is applied until the designer confirms.
export async function previewOptimise(projectId: string, minFitInput: unknown) {
  const minFit = minFitSchema.safeParse(minFitInput);
  const s = await projectScope(projectId);
  if (!s || !minFit.success) return missing;
  const { result, changes, unfilled, before } = await runOptimiser(s.ctx, projectId, s.project, Number(minFit.data));
  if (!result.feasible) return fail("The items you have locked already cost more than the budget. Unlock one, or raise the budget, then try again.");
  return {
    ok: true as const,
    changes: changes.map(({ room, slot, from, to }) => ({ room, slot, from, to })),
    unfilled,
    marginCents: result.marginCents,
    marginBeforeCents: before.marginExGstCents,
    spendCents: result.sellCents,
    hasBudget: s.project.budgetCents != null,
  };
}

export async function applyOptimise(projectId: string, minFitInput: unknown) {
  reindexSoon({ type: "room", projectId });
  const minFit = minFitSchema.safeParse(minFitInput);
  const s = await projectScope(projectId);
  if (!s || !minFit.success) return missing;
  // Worked out again from current data, so what is applied is always correct even if prices changed since the preview.
  const { result, changes } = await runOptimiser(s.ctx, projectId, s.project, Number(minFit.data));
  if (!result.feasible) return fail("The items you have locked already cost more than the budget.");
  for (const change of changes) await setSelection(s.ctx, change.slotId, change.toOptionId, false);
  await log(s.ctx, "schedule.optimised", projectId, { minFit: Number(minFit.data), changes: changes.length, marginCents: result.marginCents });
  return { ok: true as const, changed: changes.length };
}
