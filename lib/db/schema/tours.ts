import { index, integer, jsonb, numeric, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { users } from "./auth";
import { floorPlans } from "./plans";
import { projects, rooms } from "./projects";
import type { RenderReference } from "./renders";
import { studios } from "./studio";

// A photo tour: a 360 degree picture of each room, made from the floor plan, the 3D model and the products chosen
// for the room, that a client clicks through from room to room. Hotspots in each doorway are worked out from the
// plan whenever the tour is shown, so they are not stored.
//
// The tables are created by migration 0034_photo_tour, and the columns for building a tour from site photos and
// following a build by 0047_photo_tour_build. Until both have run, the feature stays switched off (lib/tour/ready.ts).

// Where one Create the Photo Tour run is up to, shown as a timeline. Each room's own progress is on its row.
export type TourBuildStepKey = "read_plan" | "place_furniture" | "make_rooms";
export type TourBuildStepState = "waiting" | "running" | "done" | "skipped" | "failed";
export type TourBuild = {
  startedAt: string;
  finishedAt: string | null;
  mode: "plan" | "photos";
  steps: { key: TourBuildStepKey; state: TourBuildStepState; note: string | null }[];
};

// What a room's picture is made from. plan: the plain view of the floor plan in 3D. photos: the room's site photos.
export const TOUR_ROOM_SOURCES = ["plan", "photos"] as const;
export type TourRoomSource = (typeof TOUR_ROOM_SOURCES)[number];
// Where a room is up to while it is being made: waiting its turn, having its plain view prepared, or being made.
export type TourRoomStage = "queued" | "preparing" | "making";

// generating: being made. ready: the picture is stored. failed: could not be made, the error says why.
// A room with no row, or a row that was never started, is shown as Not Started.
export const panoramaStatus = pgEnum("panorama_status", ["generating", "ready", "failed"]);

export const photoTours = pgTable(
  "photo_tours",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    studioId: uuid("studio_id")
      .notNull()
      .references(() => studios.id, { onDelete: "cascade" }),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    // The floor plan the tour is built from. A project has one tour. Empty for a tour made from site photos alone,
    // whose rooms are keyed "room:<project room id>" in place of a plan space.
    planId: uuid("plan_id").references(() => floorPlans.id, { onDelete: "cascade" }),
    // The plan space (its id inside the plan geometry) the tour opens in.
    startPlanRoomId: text("start_plan_room_id"),
    // The latest Create the Photo Tour run, for its timeline.
    build: jsonb("build").$type<TourBuild>(),
    createdBy: text("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("photo_tours_project_idx").on(t.projectId)],
);

// One 360 degree picture per space on the plan.
export const photoTourRooms = pgTable(
  "photo_tour_rooms",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    studioId: uuid("studio_id")
      .notNull()
      .references(() => studios.id, { onDelete: "cascade" }),
    tourId: uuid("tour_id")
      .notNull()
      .references(() => photoTours.id, { onDelete: "cascade" }),
    // The space on the plan (its id inside the plan geometry), and the project room it is linked to, if any.
    planRoomId: text("plan_room_id").notNull(),
    roomId: uuid("room_id").references(() => rooms.id, { onDelete: "set null" }),
    // Where the camera stands, in plan millimetres. Empty means the middle of the room.
    standX: integer("stand_x"),
    standY: integer("stand_y"),
    // Where the camera stood for the finished picture, which the viewer's doorway markers are worked out from. It
    // differs from the standing point above while a picture from a new point is still being made.
    shotX: integer("shot_x"),
    shotY: integer("shot_y"),
    // The plain 360 degree view captured from the 3D model, and the finished picture, in the private store.
    basePathname: text("base_pathname"),
    resultPathname: text("result_pathname"),
    resultContentType: text("result_content_type"),
    status: panoramaStatus("status"),
    source: text("source").$type<TourRoomSource>().notNull().default("plan"),
    stage: text("stage").$type<TourRoomStage>(),
    // Goes up by one each time a new picture is made, so a viewer never shows a stale cached copy.
    version: integer("version").notNull().default(0),
    notes: text("notes"),
    // Exactly what the model was asked, which product pictures were sent, and what the picture cost.
    prompt: text("prompt"),
    model: text("model"),
    references: jsonb("references").$type<RenderReference[]>().notNull().default([]),
    costUsd: numeric("cost_usd", { precision: 10, scale: 4 }),
    // A fingerprint of the room's selections and finishes when the picture was made. A different fingerprint now
    // means the picture is out of date.
    inputsKey: text("inputs_key"),
    error: text("error"),
    startedAt: timestamp("started_at", { withTimezone: true }),
    generatedAt: timestamp("generated_at", { withTimezone: true }),
    createdBy: text("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("photo_tour_rooms_space_idx").on(t.tourId, t.planRoomId), index("photo_tour_rooms_studio_idx").on(t.studioId, t.status)],
);
