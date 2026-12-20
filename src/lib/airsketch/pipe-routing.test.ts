// @vitest-environment node
import { beforeAll, describe, expect, it } from "vitest";
import { initAvoidRouter } from "./avoid-router";
import { facingHandle, repairSplitJunctions, straightPipeRoute } from "./pipe-routing";
import { emptyDiagram } from "./types";

beforeAll(async () => {
  await initAvoidRouter();
});

describe("straightened pipes", () => {
  const a = { x: 0, y: 0, w: 176, h: 168 };
  it.each([false, true])("routes around multiple obstacles without diagonal segments (reverse %s)", (reverse) => {
    const b = { ...a, x: 900 };
    const obstacles = [{ ...a, x: 300, y: -40, h: 280 }, { ...a, x: 570, y: -200, h: 300 }];
    const path = straightPipeRoute(reverse ? b : a, reverse ? a : b, obstacles)[0];
    expect(path).not.toBe("");
    const points = [...path.matchAll(/[ML] (-?[\d.]+) (-?[\d.]+)/g)].map((m): [number, number] => [Number(m[1]), Number(m[2])]);
    const first = points[0], next = points[1], last = points.at(-1), penultimate = points.at(-2);
    expect(first?.[1]).toBe(next?.[1]);
    expect(last?.[1]).toBe(penultimate?.[1]);
    expect(Math.abs((last?.[0] ?? 0) - (penultimate?.[0] ?? 0))).toBeGreaterThanOrEqual(28);
    expect(reverse ? (last?.[0] ?? 0) < (penultimate?.[0] ?? 0) : (last?.[0] ?? 0) > (penultimate?.[0] ?? 0)).toBe(true);
    points.slice(1).forEach((p, i) => {
      const before = points[i];
      if (!before) throw new Error("Missing segment");
      expect(before[0] === p[0] || before[1] === p[1]).toBe(true);
      for (const box of obstacles) {
        const crosses = before[0] === p[0]
          ? p[0] > box.x && p[0] < box.x + box.w && Math.max(before[1] ?? 0, p[1] ?? 0) > box.y && Math.min(before[1] ?? 0, p[1] ?? 0) < box.y + box.h
          : p[1] > box.y && p[1] < box.y + box.h && Math.max(before[0] ?? 0, p[0] ?? 0) > box.x && Math.min(before[0] ?? 0, p[0] ?? 0) < box.x + box.w;
        expect(crosses).toBe(false);
      }
    });
  });
  it("uses a horizontal shared row for staggered equipment in both directions", () => {
    const b = { ...a, x: 400, y: 60 };
    expect(straightPipeRoute(a, b)[0]).toBe("M 176 114 L 400 114");
    expect(straightPipeRoute(b, a)[0]).toBe("M 400 114 L 176 114");
  });
  it("uses a vertical shared column for staggered equipment", () => {
    expect(straightPipeRoute(a, { ...a, x: 60, y: 400 })[0]).toBe("M 118 168 L 118 400");
  });
  it.each([[400, 400], [-400, 400], [400, -400], [100, 400]])("never draws diagonal segments with separated equipment (%s, %s)", (x, y) => {
    const path = straightPipeRoute(a, { ...a, x, y })[0];
    const points = [...path.matchAll(/[ML] (-?[\d.]+) (-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
    points.slice(1).forEach((p, i) => {
      const previous = points[i];
      expect(previous && (previous[0] === p[0] || previous[1] === p[1])).toBe(true);
    });
  });
});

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
import { straightPipeRoute as spr } from "./pipe-routing";
import { test as t2, expect as e2 } from "vitest";
t2("straighten keeps the pipe near its current ends instead of the card middle", () => {
  const a = { x: 0, y: 0, w: 100, h: 160 }, b = { x: 300, y: 0, w: 100, h: 160 };
  const [path] = spr(a, b, [], { source: { x: 100, y: 40 }, target: { x: 300, y: 50 } });
  e2(path).toBe("M 100 45 L 300 45");
});

describe("tight-clearance regression", () => {
  // Stage 2 (libavoid router): reduce clearance when cards are tight instead of giving up with an empty path.
  it("returns a visible orthogonal path without crossing obstacles when non-overlapping cards are tightly packed", () => {
    const source = { x: 0, y: 52, w: 80, h: 80 };
    const target = { x: 81, y: 0, w: 80, h: 80 };
    const obstacles = [{ x: 0, y: -40, w: 80, h: 91 }];

    const [path] = straightPipeRoute(source, target, obstacles);
    expect(path.trim()).not.toBe("");

    const points = [...path.matchAll(/[ML]\s*(-?[\d.]+)\s+(-?[\d.]+)/g)].map((m) => ({
      x: Number(m[1]),
      y: Number(m[2]),
    }));
    expect(points.length).toBeGreaterThanOrEqual(2);

    for (let i = 1; i < points.length; i++) {
      const p0 = points[i - 1]!;
      const p1 = points[i]!;
      expect(p0.x === p1.x || p0.y === p1.y).toBe(true);
      for (const box of obstacles) {
        const crosses =
          p0.x === p1.x
            ? p0.x > box.x &&
              p0.x < box.x + box.w &&
              Math.max(p0.y, p1.y) > box.y &&
              Math.min(p0.y, p1.y) < box.y + box.h
            : p0.y > box.y &&
              p0.y < box.y + box.h &&
              Math.max(p0.x, p1.x) > box.x &&
              Math.min(p0.x, p1.x) < box.x + box.w;
        expect(crosses).toBe(false);
      }
    }
  });
});
