import { describe, expect, it } from "vitest";
import { facingHandle, repairSplitJunctions } from "./pipe-routing";
import { emptyDiagram } from "./types";

describe("inserted pipe connection sides", () => {
  const middle = { x: 300, y: 300, w: 176, h: 168 };
  it.each([
    [{ ...middle, x: 0 }, { ...middle, x: 600 }, "t1", "s1"],
    [{ ...middle, x: 600 }, { ...middle, x: 0 }, "rt1", "ls1"],
    [{ ...middle, y: 0 }, { ...middle, y: 600 }, "tt1", "sb1"],
    [{ ...middle, y: 600 }, { ...middle, y: 0 }, "tb1", "st1"],
  ])("faces the upstream and downstream equipment", (before, after, input, output) => {
    expect(facingHandle(middle, before, false)).toBe(input);
    expect(facingHandle(middle, after, true)).toBe(output);
  });

  it("repairs old reversed split junctions without changing the outer connection dots", () => {
    const d = emptyDiagram();
    d.nodes = ["a", "b", "c"].map((id) => ({ id, type: "filter", model: null, label: "", notes: "", locked: true }));
    d.edges = [
      { id: "1", source: "a", target: "b", size: '1"', sourceHandle: "ls0", targetHandle: "t1", orthogonal: true },
      { id: "2", source: "b", target: "c", size: '1"', sourceHandle: "s1", targetHandle: "rt2", orthogonal: true },
    ];
    repairSplitJunctions(d, new Map([["a", { ...middle, x: 600 }], ["b", middle], ["c", { ...middle, x: 0 }]]));
    expect(d.edges.map((e) => [e.sourceHandle, e.targetHandle])).toEqual([["ls0", "rt1"], ["ls1", "rt2"]]);
    expect(d.edges).toHaveLength(2);
  });
});