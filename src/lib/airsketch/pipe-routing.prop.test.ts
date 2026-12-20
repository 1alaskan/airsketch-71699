// @vitest-environment node
import * as fc from "fast-check";
import { beforeAll, describe, expect, it } from "vitest";
import { initAvoidRouter } from "./avoid-router";
import { straightPipeRoute, type PipeBox } from "./pipe-routing";

beforeAll(async () => {
  await initAvoidRouter();
});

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

/** Generates non-overlapping equipment layouts and pipes between distinct equipment. */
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

/** Exact test for whether segment a->b enters the open interior of box. */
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

  // Clip against open interior: x > xMin, x < xMax, y > yMin, y < yMax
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

describe("straightPipeRoute property-based tests", () => {
  it("rule 1: never produces an empty path", async () => {
    await fc.assert(
      fc.property(layoutArb, ({ boxes, pipes }) => {
        for (const pipe of pipes) {
          const source = boxes[pipe.sourceIdx]!;
          const target = boxes[pipe.targetIdx]!;
          const obstacles = boxes.filter((_, i) => i !== pipe.sourceIdx && i !== pipe.targetIdx);
          const [path] = straightPipeRoute(source, target, obstacles, pipe.ends);
          const points = parsePathPoints(path);
          expect(path.trim(), `empty path for ${JSON.stringify({ source, target, obstacles, ends: pipe.ends })}`).not.toBe("");
          expect(points.length).toBeGreaterThanOrEqual(2);
        }
      }),
      { numRuns: 1000, seed: 42 },
    );
  });

  it("rule 2: never produces diagonal segments", async () => {
    await fc.assert(
      fc.property(layoutArb, ({ boxes, pipes }) => {
        for (const pipe of pipes) {
          const source = boxes[pipe.sourceIdx]!;
          const target = boxes[pipe.targetIdx]!;
          const obstacles = boxes.filter((_, i) => i !== pipe.sourceIdx && i !== pipe.targetIdx);
          const [path] = straightPipeRoute(source, target, obstacles, pipe.ends);
          if (!path) continue;
          const points = parsePathPoints(path);
          for (let i = 1; i < points.length; i++) {
            const p0 = points[i - 1]!;
            const p1 = points[i]!;
            expect(
              p0.x === p1.x || p0.y === p1.y,
              `diagonal segment (${p0.x},${p0.y}) -> (${p1.x},${p1.y}) in "${path}"`,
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
        for (const pipe of pipes) {
          const source = boxes[pipe.sourceIdx]!;
          const target = boxes[pipe.targetIdx]!;
          const obstacles = boxes.filter((_, i) => i !== pipe.sourceIdx && i !== pipe.targetIdx);
          const [path] = straightPipeRoute(source, target, obstacles, pipe.ends);
          if (!path) continue;
          const points = parsePathPoints(path);
          for (let i = 1; i < points.length; i++) {
            const p0 = points[i - 1]!;
            const p1 = points[i]!;
            for (const obstacle of obstacles) {
              expect(
                segmentIntersectsBoxInterior(p0, p1, obstacle),
                `segment (${p0.x},${p0.y}) -> (${p1.x},${p1.y}) passes through obstacle ${JSON.stringify(obstacle)} in "${path}"`,
              ).toBe(false);
            }
          }
        }
      }),
      { numRuns: 1000, seed: 42 },
    );
  });
});
