import { boolean, index, integer, jsonb, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { users } from "./auth";
import { productVariants } from "./catalogue";
import { projects, rooms } from "./projects";
import { studios } from "./studio";

// A slot is one thing a room needs, such as "Sofa" or "Pendant Light". Options are the products being considered for it.
export const roomSlots = pgTable(
  "room_slots",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    studioId: uuid("studio_id")
      .notNull()
      .references(() => studios.id, { onDelete: "cascade" }),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    roomId: uuid("room_id")
      .notNull()
      .references(() => rooms.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    // Extra words used when searching the catalogue, for example "3 seater linen".
    searchTerms: text("search_terms"),
    quantity: integer("quantity").notNull().default(1),
    // An exact client price for one of this item, including GST. Overrides the project's pricing when set.
    sellOverrideCents: integer("sell_override_cents"),
    notes: text("notes"),
    sortOrder: integer("sort_order").notNull().default(0),
    // Which schedule the item belongs to: "ffe" (furniture and fittings), "finishes", "lighting" or "joinery".
    scheduleType: text("schedule_type").notNull().default("ffe"),
    // The kind of thing it is, such as "lighting", "fabric" or "rug". Decides which specification fields it has.
    category: text("category"),
    // The code the item goes by on documents and drawings, such as FF-01 or LT-03.
    docCode: text("doc_code"),
    // The issue the item was last changed in, such as A or B.
    revision: text("revision"),
    // Values of specification fields and the studio's own fields, keyed by field key.
    customValues: jsonb("custom_values").$type<Record<string, string | number | boolean>>().notNull().default({}),
    // What it costs to make or assemble one finished item from its components, including GST.
    makingCostCents: integer("making_cost_cents"),
    // Days the item's order by date has been moved later, because the client approved it after it was due.
    // Every move is written to the audit log (see lib/planning).
    orderByShiftDays: integer("order_by_shift_days").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("room_slots_room_idx").on(t.roomId, t.sortOrder)],
);

export const slotOptions = pgTable(
  "slot_options",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    studioId: uuid("studio_id")
      .notNull()
      .references(() => studios.id, { onDelete: "cascade" }),
    slotId: uuid("slot_id")
      .notNull()
      .references(() => roomSlots.id, { onDelete: "cascade" }),
    variantId: uuid("variant_id")
      .notNull()
      .references(() => productVariants.id, { onDelete: "cascade" }),
    // How well the product suits the room's style, 0 to 100.
    fitScore: integer("fit_score").notNull().default(50),
    reason: text("reason"),
    source: text("source").notNull().default("manual"),
    // At most one option per slot is selected. A locked selection is left alone by the optimiser.
    selected: boolean("selected").notNull().default(false),
    locked: boolean("locked").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("slot_options_unique").on(t.slotId, t.variantId), index("slot_options_slot_idx").on(t.slotId)],
);

// One item used in more than one room. The item's own quantity is the total across every room. Each row here says
// how many of that total sit in another room. What is left over is in the room the item belongs to.
export const slotLocations = pgTable(
  "slot_locations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    studioId: uuid("studio_id")
      .notNull()
      .references(() => studios.id, { onDelete: "cascade" }),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    slotId: uuid("slot_id")
      .notNull()
      .references(() => roomSlots.id, { onDelete: "cascade" }),
    roomId: uuid("room_id")
      .notNull()
      .references(() => rooms.id, { onDelete: "cascade" }),
    quantity: integer("quantity").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("slot_locations_unique").on(t.slotId, t.roomId), index("slot_locations_project_idx").on(t.projectId)],
);

// A part a finished item is made from, such as fabric, a frame, hardware or a custom finish.
export const slotComponents = pgTable(
  "slot_components",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    studioId: uuid("studio_id")
      .notNull()
      .references(() => studios.id, { onDelete: "cascade" }),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    slotId: uuid("slot_id")
      .notNull()
      .references(() => roomSlots.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    // "fabric", "frame", "hardware", "finish" or "other".
    kind: text("kind").notNull().default("other"),
    // The catalogue product it is, when there is one. Its trade cost is then used.
    variantId: uuid("variant_id").references(() => productVariants.id, { onDelete: "set null" }),
    // How much one finished item needs, in thousandths of the unit. 2.5 metres is 2500.
    quantityMilli: integer("quantity_milli").notNull().default(1000),
    unit: text("unit").notNull().default("each"),
    // What one unit costs the studio, including GST. Used when there is no catalogue product, or to override it.
    unitCostCents: integer("unit_cost_cents"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("slot_components_slot_idx").on(t.slotId, t.sortOrder), index("slot_components_project_idx").on(t.projectId)],
);

// A field the studio has added to schedule items, such as Fire Rating.
export const scheduleCustomFields = pgTable(
  "schedule_custom_fields",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    studioId: uuid("studio_id")
      .notNull()
      .references(() => studios.id, { onDelete: "cascade" }),
    // The key its values are stored under on each item. Never changes once made.
    key: text("key").notNull(),
    label: text("label").notNull(),
    // "text", "number", "choice", "yes_no" or "link".
    kind: text("kind").notNull().default("text"),
    choices: jsonb("choices").$type<string[]>().notNull().default([]),
    // Who sees it besides the studio: any of "client", "supplier", "trade".
    audiences: jsonb("audiences").$type<string[]>().notNull().default([]),
    // Only for items of this category. Null means every item.
    category: text("category"),
    sortOrder: integer("sort_order").notNull().default(0),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("schedule_custom_fields_key").on(t.studioId, t.key)],
);

// A named way of looking at a project's schedule: the layout, columns, grouping and filters.
export const savedViews = pgTable(
  "saved_views",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    studioId: uuid("studio_id")
      .notNull()
      .references(() => studios.id, { onDelete: "cascade" }),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    ownerId: text("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    // "personal" is seen only by its owner. "team" is seen by everyone on the project.
    scope: text("scope").notNull().default("personal"),
    name: text("name").notNull(),
    config: jsonb("config").$type<Record<string, unknown>>().notNull(),
    // Opens first: a person's own default wins over the team's.
    isDefault: boolean("is_default").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("saved_views_project_idx").on(t.projectId, t.scope)],
);
