import { describe, expect, it } from "vitest";
import { ATTENTION_SHOWN, attentionShown, buildProjectAttention, type AttentionInput } from "@/lib/projects/attention";
import { projectStatus } from "@/lib/planning/rules";

// The Needs Attention card on a project's overview: what it lists, in what order, how many show, and the quiet state.

const quiet = (extra: Partial<AttentionInput> = {}): AttentionInput => ({
  projectId: "p1",
  today: "2027-03-10",
  planning: { installDate: "2027-06-30", risks: [], orderSoon: [], lateLines: [] },
  overdueTasks: [],
  unsizedRooms: 0,
  budget: { budgetCents: 5_000_000, selectedCents: 1_000_000 },
  margin: null,
  alerts: [],
  approvals: null,
  invoices: [],
  failedSuppliers: [],
  ...extra,
});

describe("project Needs Attention", () => {
  it("is empty when nothing is outstanding", () => {
    expect(buildProjectAttention(quiet())).toEqual([]);
    expect(attentionShown([])).toEqual({ shown: [], hidden: 0 });
  });

  it("lists a missing installation date with a Set Date button", () => {
    const rows = buildProjectAttention(quiet({ planning: { installDate: null, risks: [], orderSoon: [], lateLines: [] } }));
    expect(rows).toEqual([expect.objectContaining({ kind: "no_install_date", title: "No Installation Date", action: "Set Date", href: "/projects/p1/edit#details-dates" })]);
  });

  it("puts install risks and overdue work before money and setup gaps", () => {
    const rows = buildProjectAttention(
      quiet({
        unsizedRooms: 2,
        budget: { budgetCents: null, selectedCents: 0 },
        alerts: [{ kind: "price", count: 2 }],
        overdueTasks: [
          { id: "t1", title: "Measure Up", dueDate: "2027-03-08", milestone: false },
          { id: "t2", title: "Order Rug", dueDate: "2027-03-01", milestone: false },
          { id: "t3", title: "Not Late Yet", dueDate: "2027-03-10", milestone: false },
        ],
        planning: {
          installDate: "2027-06-30",
          risks: [{ key: "line:l1", kind: "delivery", text: "Sofa arrives after installation", detail: "", days: 10, slotId: "s1", lineId: "l1", requestId: "r1" }],
          orderSoon: [],
          lateLines: [
            { id: "l1", requestId: "r1", productName: "Sofa", expectedDeliveryDate: "2027-03-01" },
            { id: "l2", requestId: "r2", productName: "Lamp", expectedDeliveryDate: "2027-03-05" },
          ],
        },
      }),
    );
    expect(rows.map((r) => r.key)).toEqual(["risk:line:l1", "task:t2", "task:t1", "late:l2", "alert:price", "no-budget", "room-sizes"]);
    expect(rows[1]).toMatchObject({ title: "Order Rug", href: "/projects/p1/tasks/t2" });
    expect(rows[1].detail).toMatch(/^Task due .*, 9 days late$/);
    // A late line already listed as a risk is not listed twice.
    expect(rows.filter((r) => r.key.endsWith("l1"))).toHaveLength(1);
  });

  it("lists over budget, low margin, overdue invoices, approvals and failed supplier updates", () => {
    const rows = buildProjectAttention(
      quiet({
        budget: { budgetCents: 1_000_000, selectedCents: 1_250_000 },
        margin: { marginBps: 1800, floorBps: 2500, level: "warn" },
        invoices: [
          { id: "i1", title: "Deposit", dueDate: "2027-03-01", owingCents: 200_000 },
          { id: "i2", title: "Paid Up", dueDate: "2027-03-01", owingCents: 0 },
        ],
        approvals: { waiting: 3, days: 5 },
        failedSuppliers: [{ id: "sup1", name: "Coco Republic" }],
      }),
    );
    expect(rows.map((r) => r.kind)).toEqual(["invoice", "approval", "over_budget", "margin", "supplier_update"]);
    expect(rows.find((r) => r.kind === "margin")).toMatchObject({ title: "Margin Below Guardrail", detail: "18%, under 25%" });
    expect(rows.find((r) => r.kind === "approval")).toMatchObject({ detail: "3 items waiting 5 days", action: "Follow Up" });
    expect(rows.find((r) => r.kind === "supplier_update")).toMatchObject({ title: "Coco Republic Update Failed", href: "/suppliers/sup1" });
  });

  it("shows the first five and counts the rest", () => {
    const overdueTasks = Array.from({ length: 8 }, (_, i) => ({ id: `t${i}`, title: `Task ${i}`, dueDate: `2027-03-0${i + 1}`, milestone: false }));
    const rows = buildProjectAttention(quiet({ overdueTasks }));
    expect(rows).toHaveLength(8);
    const { shown, hidden } = attentionShown(rows);
    expect(shown).toHaveLength(ATTENTION_SHOWN);
    expect(hidden).toBe(3);
    // Longest overdue first.
    expect(shown[0].key).toBe("task:t0");
  });

  it("uses short titles and details with no dashes", () => {
    const rows = buildProjectAttention(quiet({ unsizedRooms: 1, budget: { budgetCents: 0, selectedCents: 0 }, alerts: [{ kind: "out_of_stock", count: 1 }] }));
    for (const r of rows) {
      expect(r.title).not.toMatch(/[–—]/);
      expect(r.detail).not.toMatch(/[–—.]$/);
    }
  });
});

describe("status line wording", () => {
  it("has no full stop of its own, so the line never ends in two", () => {
    const status = projectStatus({ installDate: null, risks: [], deadlines: [], today: "2027-03-01" });
    expect(status.reason?.endsWith(".")).toBe(false);
  });
});
