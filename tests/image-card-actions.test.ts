import { describe, expect, it } from "vitest";
import { actionLabels, actionOrder, MAX_VISIBLE, planImageActions, type ImageActionKind } from "@/lib/ui/image-card-actions";

describe("planImageActions", () => {
  it("shows every action when there are three or fewer", () => {
    expect(planImageActions("render", ["download", "delete", "view"])).toEqual({ visible: ["view", "delete", "download"], overflow: [] });
    expect(planImageActions("catalogue", ["addToRoom", "favourite", "view"])).toEqual({ visible: ["view", "favourite", "addToRoom"], overflow: [] });
  });

  it("keeps View and Delete showing for inspiration and puts the rest in More", () => {
    const plan = planImageActions("inspiration", ["edit", "move", "style", "download", "delete", "view"]);
    expect(plan.visible).toEqual(["view", "delete"]);
    expect(plan.overflow).toEqual(["edit", "move", "style", "download"]);
  });

  it("offers Make Render From This first in More for a room photo", () => {
    const plan = planImageActions("roomPhoto", ["view", "edit", "move", "render", "download", "delete"]);
    expect(plan.visible).toEqual(["view", "delete"]);
    expect(plan.overflow[0]).toBe("render");
  });

  it("never shows more than three buttons, counting More", () => {
    const all = Object.keys(actionLabels) as ImageActionKind[];
    for (const context of Object.keys(actionOrder) as (keyof typeof actionOrder)[]) {
      const plan = planImageActions(context, all);
      const buttons = plan.visible.length + (plan.overflow.length ? 1 : 0);
      expect(buttons).toBeLessThanOrEqual(MAX_VISIBLE);
      expect([...plan.visible, ...plan.overflow].sort()).toEqual([...all].sort());
    }
  });

  it("puts actions outside the context's order last and drops repeats", () => {
    expect(planImageActions("schemeProduct", ["download", "view", "view"])).toEqual({ visible: ["view", "download"], overflow: [] });
  });

  it("returns nothing for a card with no actions", () => {
    expect(planImageActions("finish", [])).toEqual({ visible: [], overflow: [] });
  });

  it("labels are Title Case with no dashes", () => {
    for (const label of Object.values(actionLabels)) {
      expect(label).not.toMatch(/[–—]/);
      for (const word of label.split(" ")) if (!["in", "to", "from"].includes(word)) expect(word[0]).toBe(word[0].toUpperCase());
    }
  });
});
