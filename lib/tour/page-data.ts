import "server-only";
import { and, desc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { db } from "@/lib/db";
import { floorPlans, presentations, presentationSections, projectPhotos, roomSchemes, styleProfiles, type TourBuild, type TourRoomSource, type TourRoomStage } from "@/lib/db/schema";
import { listingsReady } from "@/lib/listings/ready";
import type { PlanGeometry } from "@/lib/plans/geometry";
import { layoutForPlan } from "@/lib/plans/placements";
import { listRooms } from "@/lib/projects/queries";
import { loadSchedule } from "@/lib/selection/queries";
import { AUTO_PLACE_AVAILABLE } from "./auto-place";
import { standingPointFor, type Point } from "./geometry";
import { getTour, listTourRooms, PHOTO_ROOM_PREFIX, projectRoomOf, roomInputs, type TourRoomRow, type TourRow } from "./queries";
import type { ReadinessInput } from "./readiness";
import { panoramaState, type PanoramaState } from "./status";
import { tourMap, type TourMap } from "./view";

// Everything the studio's Photo Tour page needs in one load: what is ready (for Build Your Tour), each room's card,
// the plan for the small map, and the presentations a room can be added to.

export type OverviewRoom = {
  key: string;
  name: string;
  projectRoomId: string | null;
  linked: boolean;
  productNames: string[];
  state: PanoramaState;
  stage: TourRoomStage | null;
  source: TourRoomSource | null;
  imageSrc: string | null;
  pictureId: string | null;
  error: string | null;
  notes: string;
  generatedAt: string | null;
  costUsd: number | null;
  sitePhotos: number;
  // Plan rooms only: where the camera stands now, and whether the designer chose it.
  stand: Point | null;
  chosen: Point | null;
};

export type TourPageData = {
  readiness: ReadinessInput;
  tour: TourRow | null;
  build: TourBuild | null;
  plan: { id: string; name: string; status: string; geometry: PlanGeometry } | null;
  plans: { id: string; name: string }[];
  map: TourMap | null;
  rooms: OverviewRoom[];
  presentations: { id: string; title: string; published: boolean; hasTour: boolean }[];
  spentUsd: number;
};

const imageSrc = (row: TourRoomRow) => `/api/tour/${row.id}/image?v=${row.version}`;

export async function loadTourPage(studioId: string, projectId: string): Promise<TourPageData> {
  const [tour, allPlans, projectRooms, schedule, photosOn, decks] = await Promise.all([
    getTour(studioId, projectId),
    db
      .select({ id: floorPlans.id, name: floorPlans.name, status: floorPlans.status, geometry: floorPlans.geometry, sourcePathname: floorPlans.sourcePathname, updatedAt: floorPlans.updatedAt })
      .from(floorPlans)
      .where(and(eq(floorPlans.studioId, studioId), eq(floorPlans.projectId, projectId)))
      .orderBy(desc(floorPlans.updatedAt)),
    listRooms(studioId, projectId),
    loadSchedule(studioId, projectId),
    listingsReady(),
    db.select({ id: presentations.id, title: presentations.title, status: presentations.status }).from(presentations).where(and(eq(presentations.studioId, studioId), eq(presentations.projectId, projectId))).orderBy(desc(presentations.updatedAt)),
  ]);
  const withTour = decks.length
    ? new Set((await db.select({ id: presentationSections.presentationId }).from(presentationSections).where(and(eq(presentationSections.studioId, studioId), inArray(presentationSections.presentationId, decks.map((d) => d.id)), eq(presentationSections.kind, "tour")))).map((r) => r.id))
    : new Set<string>();

  const usable = (p: (typeof allPlans)[number]) => p.geometry.walls.length > 0 && p.geometry.rooms.length > 0 && p.status !== "extracting" && p.status !== "failed";
  const tourable = allPlans.filter(usable);
  // The plan the tour is built from, else the one it would be built from, else the newest (still being read, say).
  const planRow = allPlans.find((p) => p.id === tour?.planId) ?? tourable.find((p) => p.status === "ready") ?? tourable[0] ?? allPlans[0] ?? null;
  const geometry = planRow && usable(planRow) ? (planRow.geometry as PlanGeometry) : null;
  const roomIds = new Set(projectRooms.map((r) => r.id));

  const rows = tour ? await listTourRooms(studioId, tour.id) : [];
  const [layout, photoRows, styled, projectWide] = await Promise.all([
    planRow && geometry ? layoutForPlan(studioId, projectId, planRow.id, geometry, schedule) : Promise.resolve(null),
    photosOn
      ? db
          .select({ roomId: projectPhotos.roomId })
          .from(projectPhotos)
          .where(and(eq(projectPhotos.studioId, studioId), eq(projectPhotos.projectId, projectId), eq(projectPhotos.tag, "interior"), isNotNull(projectPhotos.roomId)))
          .catch(() => [] as { roomId: string | null }[])
      : Promise.resolve([] as { roomId: string | null }[]),
    projectRooms.length
      ? Promise.all([
          db.select({ roomId: roomSchemes.roomId }).from(roomSchemes).where(and(eq(roomSchemes.studioId, studioId), eq(roomSchemes.projectId, projectId), eq(roomSchemes.status, "chosen"))),
          db.select({ roomId: styleProfiles.roomId }).from(styleProfiles).where(and(eq(styleProfiles.studioId, studioId), eq(styleProfiles.projectId, projectId), inArray(styleProfiles.roomId, [...roomIds]))),
        ]).then(([a, b]) => new Set([...a, ...b].map((r) => r.roomId).filter((id): id is string => Boolean(id))))
      : Promise.resolve(new Set<string>()),
    // A project wide style profile counts for every room.
    db.select({ id: styleProfiles.id }).from(styleProfiles).where(and(eq(styleProfiles.studioId, studioId), eq(styleProfiles.projectId, projectId), isNull(styleProfiles.roomId))).limit(1).then((r) => r.length > 0),
  ]);

  const photosByRoom = new Map<string, number>();
  for (const p of photoRows) if (p.roomId && roomIds.has(p.roomId)) photosByRoom.set(p.roomId, (photosByRoom.get(p.roomId) ?? 0) + 1);

  const chosenByRoom = new Map(schedule.rooms.map((r) => [r.id, r.slots.flatMap((slot) => slot.options.filter((o) => o.selected && o.available && !o.discontinued).map((o) => o.productName))]));
  const trayOnPlan = layout ? layout.tray.filter((t) => t.planRoomId) : [];
  const placedOptions = new Set(layout ? layout.pieces.map((p) => p.slotOptionId).filter(Boolean) : []);

  const readiness: ReadinessInput = {
    projectId,
    plan: planRow
      ? {
          id: planRow.id,
          status: planRow.status,
          hasSource: Boolean(planRow.sourcePathname),
          hasGeometry: planRow.geometry.walls.length > 0 && planRow.geometry.rooms.length > 0,
          spaces: planRow.geometry.rooms.length,
          matched: planRow.geometry.rooms.filter((r) => r.roomId && roomIds.has(r.roomId)).length,
        }
      : null,
    rooms: { total: projectRooms.length, sized: projectRooms.filter((r) => r.lengthMm && r.widthMm).length },
    products: { rooms: projectRooms.length, withProducts: projectRooms.filter((r) => (chosenByRoom.get(r.id)?.length ?? 0) > 0).length },
    furniture: { chosen: trayOnPlan.length, placed: trayOnPlan.filter((t) => placedOptions.has(t.slotOptionId)).length, autoPlace: AUTO_PLACE_AVAILABLE },
    style: { rooms: projectRooms.length, styled: projectRooms.filter((r) => styled.has(r.id)).length, projectStyle: projectWide },
    sitePhotos: { photos: photoRows.length, rooms: photosByRoom.size },
    tour: { rooms: rows.length, ready: rows.filter((r) => r.status === "ready").length, creating: rows.filter((r) => r.status === "generating").length },
  };

  // Each room's card. A plan tour has one per space on the plan; a tour from site photos one per room with photos
  // or a picture.
  const card = async (key: string, name: string, projectRoomId: string | null, row: TourRoomRow | null, extra: { stand: Point | null; chosen: Point | null }): Promise<OverviewRoom> => {
    const inputs = await roomInputs(studioId, projectId, projectRoomId, schedule);
    return {
      key,
      name,
      projectRoomId,
      linked: Boolean(projectRoomId),
      productNames: chosenByRoom.get(projectRoomId ?? "") ?? [],
      state: panoramaState(row, inputs.key),
      stage: row?.status === "generating" ? (row.stage ?? "queued") : null,
      source: row?.source ?? null,
      imageSrc: row?.resultPathname ? imageSrc(row) : null,
      pictureId: row?.resultPathname && row.status === "ready" ? row.id : null,
      error: row?.error ?? null,
      notes: row?.notes ?? "",
      generatedAt: row?.generatedAt?.toISOString() ?? null,
      costUsd: row?.costUsd != null ? Number(row.costUsd) : null,
      sitePhotos: projectRoomId ? (photosByRoom.get(projectRoomId) ?? 0) : 0,
      ...extra,
    };
  };

  let cards: OverviewRoom[];
  if (geometry && (!tour || tour.planId === planRow!.id)) {
    cards = await Promise.all(
      geometry.rooms.map((space) => {
        const row = rows.find((r) => r.planRoomId === space.id) ?? null;
        const chosen = row?.standX != null && row?.standY != null ? { x: row.standX, y: row.standY } : null;
        const linked = space.roomId && roomIds.has(space.roomId) ? space.roomId : null;
        return card(space.id, space.name, linked, row, { stand: standingPointFor(space, chosen), chosen });
      }),
    );
  } else {
    const shown = projectRooms.filter((r) => photosByRoom.has(r.id) || rows.some((row) => projectRoomOf(row) === r.id));
    cards = await Promise.all(shown.map((r) => card(`${PHOTO_ROOM_PREFIX}${r.id}`, r.name, r.id, rows.find((row) => projectRoomOf(row) === r.id) ?? null, { stand: null, chosen: null })));
  }

  return {
    readiness,
    tour,
    build: tour?.build ?? null,
    plan: planRow && geometry ? { id: planRow.id, name: planRow.name, status: planRow.status, geometry } : null,
    plans: tourable.map((p) => ({ id: p.id, name: p.name })),
    map: geometry ? tourMap(geometry) : null,
    rooms: cards,
    presentations: decks.map((d) => ({ id: d.id, title: d.title, published: d.status === "published", hasTour: withTour.has(d.id) })),
    spentUsd: rows.reduce((sum, r) => sum + (r.costUsd != null ? Number(r.costUsd) : 0), 0),
  };
}
