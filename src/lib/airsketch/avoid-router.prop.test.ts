// @vitest-environment node
import * as fc from "fast-check";
import { beforeAll, describe, expect, it } from "vitest";
import {
  initAvoidRouter,
  padEquipmentBoxesSafely,
  routePipesWithAvoid,
  waypointsFromSavedRoute,
} from "./avoid-router";
import { emptyDiagram, type Diagram } from "./types";
import type { PipeBox } from "./pipe-routing";

type Point = { x: number; y: number };

type GeneratedPipe = {
  sourceIdx: number;
  targetIdx: number;
  ends?: { source: Point; target: Point };
};

type GeneratedLayout = {
  boxes: PipeBox[];
  pipes: GeneratedPipe[];
};

const BOX_GAP = 1;

function boxesOverlap(a: PipeBox, b: PipeBox, gap = BOX_GAP): boolean {
  return !(
    a.x + a.w + gap <= b.x ||
    b.x + b.w + gap <= a.x ||
    a.y + a.h + gap <= b.y ||
    b.y + b.h + gap <= a.y
  );
}

function pointOnBoxBorder(box: PipeBox, side: number, t: number): Point {
  const frac = Math.min(0.9, Math.max(0.1, t));
  switch (side % 4) {
    case 0:
      return { x: box.x, y: Math.round(box.y + box.h * frac) };
    case 1:
      return { x: box.x + box.w, y: Math.round(box.y + box.h * frac) };
    case 2:
      return { x: Math.round(box.x + box.w * frac), y: box.y };
    default:
      return { x: Math.round(box.x + box.w * frac), y: box.y + box.h };
  }
}

const boxArb: fc.Arbitrary<PipeBox> = fc.record({
  x: fc.integer({ min: -300, max: 900 }),
  y: fc.integer({ min: -300, max: 900 }),
  w: fc.integer({ min: 80, max: 220 }),
  h: fc.integer({ min: 80, max: 220 }),
});

const rawPipeArb = fc.record({
  fromSeed: fc.nat({ max: 100 }),
  toOffset: fc.integer({ min: 1, max: 100 }),
  useEnds: fc.boolean(),
  srcSide: fc.integer({ min: 0, max: 3 }),
  srcFrac: fc.double({ min: 0.1, max: 0.9, noNaN: true }),
  tgtSide: fc.integer({ min: 0, max: 3 }),
  tgtFrac: fc.double({ min: 0.1, max: 0.9, noNaN: true }),
});

const layoutArb: fc.Arbitrary<GeneratedLayout> = fc
  .record({
    candidates: fc.array(boxArb, { minLength: 2, maxLength: 8 }),
    rawPipes: fc.array(rawPipeArb, { minLength: 1, maxLength: 6 }),
  })
  .map(({ candidates, rawPipes }) => {
    const boxes: PipeBox[] = [];
    for (const candidate of candidates) {
      if (!boxes.some((existing) => boxesOverlap(existing, candidate))) {
        boxes.push(candidate);
      }
    }
    return { boxes, rawPipes };
  })
  .filter(({ boxes }) => boxes.length >= 2)
  .map(({ boxes, rawPipes }) => {
    const n = boxes.length;
    const pipes: GeneratedPipe[] = rawPipes.map((rp) => {
      const sourceIdx = rp.fromSeed % n;
      const targetIdx = (sourceIdx + (rp.toOffset % (n - 1)) + 1) % n;
      const srcBox = boxes[sourceIdx]!;
      const tgtBox = boxes[targetIdx]!;
      return {
        sourceIdx,
        targetIdx,
        ...(rp.useEnds
          ? {
              ends: {
                source: pointOnBoxBorder(srcBox, rp.srcSide, rp.srcFrac),
                target: pointOnBoxBorder(tgtBox, rp.tgtSide, rp.tgtFrac),
              },
            }
          : {}),
      };
    });
    return { boxes, pipes };
  });

function parsePathPoints(path: string): Point[] {
  return [...path.matchAll(/[ML]\s*(-?[\d.]+)\s+(-?[\d.]+)/g)].map((m) => ({
    x: Number(m[1]),
    y: Number(m[2]),
  }));
}

function segmentIntersectsBoxInterior(a: Point, b: Point, box: PipeBox): boolean {
  const xMin = box.x;
  const xMax = box.x + box.w;
  const yMin = box.y;
  const yMax = box.y + box.h;

  const dx = b.x - a.x;
  const dy = b.y - a.y;

  if (dx === 0 && dy === 0) {
    return a.x > xMin && a.x < xMax && a.y > yMin && a.y < yMax;
  }

  let t0 = 0;
  let t1 = 1;

  const clip = (p: number, q: number): boolean => {
    if (p === 0) return q > 0;
    const r = q / p;
    if (p < 0) {
      if (r >= t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r <= t0) return false;
      if (r < t1) t1 = r;
    }
    return true;
  };

  if (!clip(-dx, a.x - xMin)) return false;
  if (!clip(dx, xMax - a.x)) return false;
  if (!clip(-dy, a.y - yMin)) return false;
  if (!clip(dy, yMax - a.y)) return false;

  if (t0 >= t1) return false;
  const tMid = (t0 + t1) / 2;
  const mx = a.x + dx * tMid;
  const my = a.y + dy * tMid;
  return mx > xMin && mx < xMax && my > yMin && my < yMax;
}

beforeAll(async () => {
  await initAvoidRouter();
});

describe("routePipesWithAvoid Stage 1 property-based tests", () => {
  it("passes the Stage 1 tight-clearance regression example", () => {
    const boxes: PipeBox[] = [
      { x: 0, y: 52, w: 80, h: 80 },
      { x: 81, y: 0, w: 80, h: 80 },
      { x: 0, y: -40, w: 80, h: 91 },
    ];
    const [route] = routePipesWithAvoid(boxes, [{ sourceIdx: 0, targetIdx: 1 }]);
    expect(route).toBeDefined();
    expect(route!.path.trim()).not.toBe("");
    const points = parsePathPoints(route!.path);
    expect(points.length).toBeGreaterThanOrEqual(2);
    for (let i = 1; i < points.length; i++) {
      const p0 = points[i - 1]!;
      const p1 = points[i]!;
      expect(p0.x === p1.x || p0.y === p1.y).toBe(true);
      expect(segmentIntersectsBoxInterior(p0, p1, boxes[2]!)).toBe(false);
    }
  });

  it("nudges parallel segments apart when two pipes share a corridor", () => {
    const boxes: PipeBox[] = [
      { x: 0, y: 0, w: 120, h: 120 },
      { x: 400, y: 0, w: 120, h: 120 },
    ];
    const routes = routePipesWithAvoid(boxes, [
      { sourceIdx: 0, targetIdx: 1 },
      { sourceIdx: 0, targetIdx: 1 },
    ]);
    expect(routes).toHaveLength(2);
    expect(routes[0]!.path).not.toBe(routes[1]!.path);
  });

  it("rule 1: never produces an empty path", async () => {
    await fc.assert(
      fc.property(layoutArb, ({ boxes, pipes }) => {
        const routes = routePipesWithAvoid(boxes, pipes);
        expect(routes).toHaveLength(pipes.length);
        for (let idx = 0; idx < routes.length; idx++) {
          const route = routes[idx]!;
          const points = parsePathPoints(route.path);
          expect(
            route.path.trim(),
            `empty path for pipe ${idx} in ${JSON.stringify({ boxes, pipe: pipes[idx] })}`,
          ).not.toBe("");
          expect(points.length).toBeGreaterThanOrEqual(2);
        }
      }),
      { numRuns: 1000, seed: 42 },
    );
  });

  it("rule 2: never produces diagonal segments", async () => {
    await fc.assert(
      fc.property(layoutArb, ({ boxes, pipes }) => {
        const routes = routePipesWithAvoid(boxes, pipes);
        for (const route of routes) {
          if (!route.path) continue;
          const points = parsePathPoints(route.path);
          for (let i = 1; i < points.length; i++) {
            const p0 = points[i - 1]!;
            const p1 = points[i]!;
            expect(
              p0.x === p1.x || p0.y === p1.y,
              `diagonal segment (${p0.x},${p0.y}) -> (${p1.x},${p1.y}) in "${route.path}"`,
            ).toBe(true);
          }
        }
      }),
      { numRuns: 1000, seed: 42 },
    );
  });

  it("rule 3: never passes through equipment other than its own ends", async () => {
    await fc.assert(
      fc.property(layoutArb, ({ boxes, pipes }) => {
        const routes = routePipesWithAvoid(boxes, pipes);
        for (let pi = 0; pi < routes.length; pi++) {
          const route = routes[pi]!;
          const pipe = pipes[pi]!;
          if (!route.path) continue;
          const points = parsePathPoints(route.path);
          const obstacles = boxes.filter((_, i) => i !== pipe.sourceIdx && i !== pipe.targetIdx);
          for (let i = 1; i < points.length; i++) {
            const p0 = points[i - 1]!;
            const p1 = points[i]!;
            for (const obstacle of obstacles) {
              expect(
                segmentIntersectsBoxInterior(p0, p1, obstacle),
                `segment (${p0.x},${p0.y}) -> (${p1.x},${p1.y}) passes through obstacle ${JSON.stringify(obstacle)} in "${route.path}"`,
              ).toBe(false);
            }
          }
        }
      }),
      { numRuns: 1000, seed: 42 },
    );
  });

  it("routes saved diagrams with hand-dragged DEdge.route bends while obeying rules 4, 5, and 6", () => {
    const diagram: Diagram = {
      ...emptyDiagram(),
      title: "Saved hand-dragged diagram",
      nodes: [
        { id: "n1", type: "compressor", model: "GA11", label: "", notes: "", locked: true, x: 0, y: 0, w: 176, h: 168 },
        { id: "n2", type: "dryer", model: "FX", label: "", notes: "", locked: true, x: 300, y: 0, w: 176, h: 168 },
        { id: "n3", type: "receiver", model: "Tank", label: "", notes: "", locked: true, x: 600, y: 0, w: 176, h: 168 },
      ],
      edges: [
        {
          id: "e1",
          source: "n1",
          target: "n3",
          size: '1"',
          // Hand-dragged detour looping cleanly below the middle dryer (n2)
          route: [
            { x: 184, y: 84 },
            { x: 240, y: 84 },
            { x: 240, y: 240 },
            { x: 540, y: 240 },
            { x: 540, y: 84 },
            { x: 592, y: 84 },
          ],
        },
        {
          id: "e2",
          source: "n1",
          target: "n3",
          size: '1/2"',
          // Stale hand-dragged waypoint that now sits inside obstacle n2 — router must still avoid n2
          route: [
            { x: 184, y: 120 },
            { x: 380, y: 80 },
            { x: 592, y: 120 },
          ],
        },
      ],
    };

    const rawBoxes: PipeBox[] = diagram.nodes.map((n) => ({
      x: n.x ?? 0,
      y: n.y ?? 0,
      w: n.w ?? 176,
      h: n.h ?? 168,
    }));
    const paddedBoxes = padEquipmentBoxesSafely(rawBoxes);
    const idxById = new Map(diagram.nodes.map((n, i) => [n.id, i]));

    const routes = routePipesWithAvoid(
      paddedBoxes,
      diagram.edges.map((e) => {
        const sIdx = idxById.get(e.source)!;
        const tIdx = idxById.get(e.target)!;
        return {
          id: e.id,
          sourceIdx: sIdx,
          targetIdx: tIdx,
          ends: {
            source: e.route![0]!,
            target: e.route!.at(-1)!,
          },
          waypoints: waypointsFromSavedRoute(e.route),
        };
      }),
    );

    expect(routes).toHaveLength(2);
    for (let pi = 0; pi < routes.length; pi++) {
      const route = routes[pi]!;
      const edge = diagram.edges[pi]!;
      // Rule 4: non-empty path
      expect(route.path.trim()).not.toBe("");
      const pts = parsePathPoints(route.path);
      expect(pts.length).toBeGreaterThanOrEqual(2);

      const sIdx = idxById.get(edge.source)!;
      const tIdx = idxById.get(edge.target)!;
      const obstacles = rawBoxes.filter((_, i) => i !== sIdx && i !== tIdx);

      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1]!;
        const b = pts[i]!;
        // Rule 5: orthogonal only
        expect(a.x === b.x || a.y === b.y).toBe(true);
        // Rule 6: never passes through other equipment
        for (const obs of obstacles) {
          expect(segmentIntersectsBoxInterior(a, b, obs)).toBe(false);
        }
      }
    }

    // e1's valid hand-dragged waypoints at y=240 should be honored
    expect(routes[0]!.points.some((p) => Math.abs(p.y - 240) < 2)).toBe(true);
  });

  it("routes a 30-equipment, 40-pipe layout cleanly and smoothly", () => {
    const boxes: PipeBox[] = [];
    for (let row = 0; row < 5; row++) {
      for (let col = 0; col < 6; col++) {
        boxes.push({
          x: col * 260,
          y: row * 240,
          w: 176,
          h: 168,
        });
      }
    }
    const pipes: GeneratedPipe[] = [];
    // 25 horizontal neighbor pipes + 15 cross-row/bypass pipes = 40 pipes
    for (let i = 0; i < 30 && pipes.length < 25; i++) {
      if ((i + 1) % 6 !== 0) {
        pipes.push({ sourceIdx: i, targetIdx: i + 1 });
      }
    }
    for (let k = 0; pipes.length < 40; k++) {
      const src = (k * 3) % 30;
      const tgt = (src + 7 + (k % 5)) % 30;
      pipes.push({ sourceIdx: src, targetIdx: tgt });
    }

    const padded = padEquipmentBoxesSafely(boxes);
    // Warmup + measure
    routePipesWithAvoid(padded, pipes);
    const t0 = performance.now();
    const routes = routePipesWithAvoid(padded, pipes);
    const elapsedMs = performance.now() - t0;

    expect(routes).toHaveLength(40);
    for (let pi = 0; pi < routes.length; pi++) {
      const r = routes[pi]!;
      const p = pipes[pi]!;
      expect(r.path.trim()).not.toBe("");
      const pts = parsePathPoints(r.path);
      expect(pts.length).toBeGreaterThanOrEqual(2);
      const obstacles = boxes.filter((_, i) => i !== p.sourceIdx && i !== p.targetIdx);
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1]!;
        const b = pts[i]!;
        expect(a.x === b.x || a.y === b.y).toBe(true);
        for (const obs of obstacles) {
          expect(segmentIntersectsBoxInterior(a, b, obs)).toBe(false);
        }
      }
    }
    // Single full-layout routing pass should stay fast enough for interactive dragging
    expect(elapsedMs).toBeLessThan(200);
  });
});
