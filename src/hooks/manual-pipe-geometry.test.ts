import { describe, expect, it } from "vitest";
import { emptyDiagram } from "@/lib/airsketch/types";
import { addLooseJunction, addManualSection, pipePoints, splitManualPipe, squarePoint } from "./manual-pipe-geometry";

describe("controlled manual pipe runs", () => {
  it("places only horizontal or vertical sections", () => {
    expect(squarePoint({ x: 10, y: 20 }, { x: 100, y: 50 })).toEqual({ x: 100, y: 20 });
    expect(squarePoint({ x: 10, y: 20 }, { x: 30, y: 150 })).toEqual({ x: 10, y: 150 });
  });
  it("chains sections with a single loose end and preserves diameter", () => {
    const d = emptyDiagram();
    const a = addLooseJunction(d, { x: 0, y: 0 }), b = addLooseJunction(d, { x: 100, y: 0 }), c = addLooseJunction(d, { x: 100, y: 100 });
    addManualSection(d, a, b, { x: 0, y: 0 }, { x: 100, y: 0 }, "1");
    addManualSection(d, b, c, { x: 100, y: 0 }, { x: 100, y: 100 }, "1");
    expect(d.edges.map((e) => e.size)).toEqual(["1", "1"]);
    expect(d.nodes.filter((n) => n.open).map((n) => n.id)).toEqual([c]);
    expect(d.edges[1]?.sourceHandle).toBe("sb1");
    expect(d.edges[1]?.targetHandle).toBe("tt1");
  });
  it("branches without changing the existing pipe's corners or outer dots", () => {
    const d = emptyDiagram();
    d.edges.push({ id: "old", source: "a", target: "b", sourceHandle: "s2", targetHandle: "tt0", size: "2", segmentSizes: ["1", "2", "3"] });
    d.lines = [{ id: "line", a: { x: 150, y: 100, edge: "old", t: 5 / 6 }, b: { x: 0, y: 0 } }];
    const points = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 200, y: 100 }];
    const joint = splitManualPipe(d, "old", points, { x: 100, y: 40 });
    expect(joint).toBeTruthy();
    expect(d.edges).toHaveLength(2);
    expect(d.edges[0]?.route).toEqual([points[0], points[1], { x: 100, y: 40 }]);
    expect(d.edges[1]?.route).toEqual([{ x: 100, y: 40 }, points[2], points[3]]);
    expect(d.edges.map((e) => e.segmentSizes)).toEqual([["1", "2"], ["2", "3"]]);
    expect(d.edges[0]?.sourceHandle).toBe("s2");
    expect(d.edges[1]?.targetHandle).toBe("tt0");
    expect(d.lines[0]?.a.edge).toBe(d.edges[1]?.id);
    expect(d.lines[0]?.a.t).toBeCloseTo(110 / 160);
  });
  it("reuses an existing endpoint instead of making zero-length split pipes", () => {
    const d = emptyDiagram();
    d.edges.push({ id: "old", source: "a", target: "b", size: null });
    expect(splitManualPipe(d, "old", [{ x: 0, y: 0 }, { x: 100, y: 0 }], { x: 100, y: 0 })).toBe("b");
    expect(d.edges).toHaveLength(1);
    expect(d.nodes).toHaveLength(0);
  });
  it("branches at a corner without zero-length runs or shifted diameters", () => {
    const d = emptyDiagram();
    d.edges.push({ id: "old", source: "a", target: "b", size: null, segmentSizes: ["1", "2"] });
    splitManualPipe(d, "old", [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }], { x: 100, y: 0 });
    expect(d.edges.map((e) => e.route?.length)).toEqual([2, 2]);
    expect(d.edges.map((e) => e.segmentSizes)).toEqual([["1"], ["2"]]);
  });
  it("reads a rendered square pipe path without dropping its corners", () => {
    expect(pipePoints("M0 0 L100 0 L100 100")).toEqual([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }]);
  });
});