import { describe, expect, it } from "vitest";
import { asRoomProgressFilter, matchesRoomProgress, roomJourney, summariseRoomProgress, type RoomJourneyFacts } from "@/lib/projects/room-journey";

// One room's way from ideas to a render: inspiration, schemes, choose, render.

const facts = (extra: Partial<RoomJourneyFacts> = {}): RoomJourneyFacts => ({ projectId: "p1", roomId: "r1", roomName: "Lounge", inspiration: 0, schemes: 0, schemeChosen: false, selected: 0, renders: 0, ...extra });

describe("room journey", () => {
  it("starts with inspiration, which the whole project's pictures also count towards", () => {
    const j = roomJourney(facts());
    expect(j.steps.map((s) => s.label)).toEqual(["Inspiration", "Schemes", "Choose", "Render"]);
    expect(j.next).toMatchObject({ key: "inspiration", action: "Add Inspiration", href: "/projects/p1/inspiration?room=r1" });
  });

  it("then asks for schemes for the room by name", () => {
    expect(roomJourney(facts({ inspiration: 2 })).next).toMatchObject({ key: "schemes", action: "Propose Schemes for Lounge", href: "/projects/p1/rooms/r1/schemes" });
  });

  it("then asks to choose one, or to choose products when there are no schemes", () => {
    expect(roomJourney(facts({ inspiration: 2, schemes: 3 })).next).toMatchObject({ key: "choose", action: "Choose a Scheme" });
    // Products chosen by hand count as chosen, and as past the schemes step.
    const byHand = roomJourney(facts({ inspiration: 1, selected: 4 }));
    expect(byHand.steps.filter((s) => s.done).map((s) => s.key)).toEqual(["inspiration", "schemes", "choose"]);
    expect(byHand.next).toMatchObject({ key: "render", action: "Make a Render", href: "/projects/p1/renders?room=r1" });
  });

  it("is finished once there is a render", () => {
    expect(roomJourney(facts({ inspiration: 1, schemes: 3, schemeChosen: true, selected: 5, renders: 1 })).next).toBeNull();
  });
});

describe("room progress", () => {
  const fresh = roomJourney(facts({ roomId: "a" }));
  const chosen = roomJourney(facts({ roomId: "b", inspiration: 1, selected: 3 }));
  const finished = roomJourney(facts({ roomId: "c", inspiration: 1, schemes: 2, schemeChosen: true, selected: 3, renders: 1 }));
  const all = [fresh, chosen, finished];

  it("counts the rooms with each step done", () => {
    expect(summariseRoomProgress(all)).toEqual({ total: 3, inspiration: 2, schemes: 2, chosen: 2, rendered: 1 });
    expect(summariseRoomProgress([])).toEqual({ total: 0, inspiration: 0, schemes: 0, chosen: 0, rendered: 0 });
  });

  it("filters rooms by the step they still need, or by being done", () => {
    const keep = (f: Parameters<typeof matchesRoomProgress>[1]) => all.filter((j) => matchesRoomProgress(j, f)).map((j) => j.roomId);
    expect(keep("")).toEqual(["a", "b", "c"]);
    expect(keep("schemes")).toEqual(["a"]);
    expect(keep("choose")).toEqual(["a"]);
    expect(keep("render")).toEqual(["a", "b"]);
    expect(keep("done")).toEqual(["c"]);
  });

  it("reads only the filters it knows from the address", () => {
    expect(asRoomProgressFilter("render")).toBe("render");
    expect(asRoomProgressFilter("nonsense")).toBe("");
    expect(asRoomProgressFilter(undefined)).toBe("");
  });
});
