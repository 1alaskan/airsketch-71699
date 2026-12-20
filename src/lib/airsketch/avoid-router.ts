import { AvoidLib, type Avoid, type ConnDirFlags, type ShapeRef } from "libavoid-js";
import type { PipeBox } from "./pipe-routing";

export type Point = { x: number; y: number };

export interface AvoidPipeInput {
  id?: string;
  sourceIdx: number;
  targetIdx: number;
  ends?: { source: Point; target: Point };
}

export interface AvoidRouteOptions {
  /** Preferred buffer distance around equipment boxes (default 12). */
  clearance?: number;
  /** Preferred spacing between nudged parallel segments (default 8). */
  nudgingDistance?: number;
}

export interface AvoidRouteResult {
  path: string;
  points: Point[];
  labelX: number;
  labelY: number;
  clearanceUsed: number;
}

const DEFAULT_CLEARANCE = 12;
const DEFAULT_NUDGING_DISTANCE = 8;
const AUTO_PIN_CLASS = 1;
const PIN_FRACTIONS = [0.25, 0.5, 0.75] as const;

let loadPromise: Promise<void> | null = null;

/** Load the libavoid WebAssembly module once. Safe to call multiple times. */
export async function initAvoidRouter(wasmPath?: string): Promise<void> {
  if (AvoidLib.avoidLib) return;
  if (!loadPromise) {
    loadPromise = AvoidLib.load(wasmPath).catch((err) => {
      loadPromise = null;
      throw err;
    });
  }
  await loadPromise;
}

function clamp(v: number, lo: number, hi: number): number {
  return lo > hi ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v));
}

function borderDirections(Avoid: Avoid, box: PipeBox, pt: Point): ConnDirFlags {
  const eps = 1;
  let dirs = 0;
  if (pt.x <= box.x + eps) dirs |= Avoid.ConnDirFlag.ConnDirLeft;
  if (pt.x >= box.x + box.w - eps) dirs |= Avoid.ConnDirFlag.ConnDirRight;
  if (pt.y <= box.y + eps) dirs |= Avoid.ConnDirFlag.ConnDirUp;
  if (pt.y >= box.y + box.h - eps) dirs |= Avoid.ConnDirFlag.ConnDirDown;
  return dirs || Avoid.ConnDirFlag.ConnDirAll;
}

function addAutoPins(
  Avoid: Avoid,
  shape: ShapeRef,
  box: PipeBox,
  occupied: ReadonlySet<string>,
): void {
  const sides: Array<{
    coords: (f: number) => [number, number];
    dir: ConnDirFlags;
  }> = [
    { coords: (f) => [0, f], dir: Avoid.ConnDirFlag.ConnDirLeft },
    { coords: (f) => [1, f], dir: Avoid.ConnDirFlag.ConnDirRight },
    { coords: (f) => [f, 0], dir: Avoid.ConnDirFlag.ConnDirUp },
    { coords: (f) => [f, 1], dir: Avoid.ConnDirFlag.ConnDirDown },
  ];

  for (const side of sides) {
    for (const frac of PIN_FRACTIONS) {
      const [fx, fy] = side.coords(frac);
      const px = Math.round(fx * box.w * 2) / 2;
      const py = Math.round(fy * box.h * 2) / 2;
      if (occupied.has(`${px}:${py}`)) continue;
      const pin = shape.addPin({
        classId: AUTO_PIN_CLASS,
        x: fx,
        y: fy,
        proportional: true,
        directions: side.dir,
      });
      pin.setExclusive(false);
      // Prefer center pins slightly when unobstructed.
      if (frac !== 0.5) pin.setConnectionCost(4);
    }
  }
}

function simplifyOrthogonalPoints(raw: readonly Point[]): Point[] {
  const deduped: Point[] = [];
  for (const p of raw) {
    const prev = deduped.at(-1);
    if (!prev || prev.x !== p.x || prev.y !== p.y) {
      deduped.push({ x: p.x, y: p.y });
    }
  }
  return deduped.filter((p, i) => {
    const before = deduped[i - 1];
    const after = deduped[i + 1];
    if (!before || !after) return true;
    const sameX = before.x === p.x && p.x === after.x;
    const sameY = before.y === p.y && p.y === after.y;
    return !(sameX || sameY);
  });
}

function isOrthogonal(points: readonly Point[]): boolean {
  if (points.length < 2) return false;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    if (a.x !== b.x && a.y !== b.y) return false;
  }
  return true;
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

function routeHitsObstacles(
  points: readonly Point[],
  boxes: readonly PipeBox[],
  sourceIdx: number,
  targetIdx: number,
): boolean {
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    for (let bi = 0; bi < boxes.length; bi++) {
      if (bi === sourceIdx || bi === targetIdx) continue;
      if (segmentIntersectsBoxInterior(a, b, boxes[bi]!)) return true;
    }
  }
  return false;
}

function labelAnchor(points: readonly Point[]): { x: number; y: number } {
  let longest = -1;
  let lx = points[0]?.x ?? 0;
  let ly = points[0]?.y ?? 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const length = Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
    if (length > longest) {
      longest = length;
      lx = (a.x + b.x) / 2;
      ly = (a.y + b.y) / 2;
    }
  }
  return { x: lx, y: ly };
}

function toSvgPath(points: readonly Point[]): string {
  return points.map((p, i) => `${i ? "L" : "M"} ${p.x} ${p.y}`).join(" ");
}

function runAvoidPass(
  Avoid: Avoid,
  boxes: readonly PipeBox[],
  pipes: readonly AvoidPipeInput[],
  clearance: number,
  nudgingDistance: number,
): { results: AvoidRouteResult[]; allValid: boolean } {
  const router = new Avoid.Router(Avoid.RouterFlag.OrthogonalRouting);
  try {
    router.setRoutingParameter(Avoid.RoutingParameter.shapeBufferDistance, clearance);
    router.setRoutingParameter(Avoid.RoutingParameter.idealNudgingDistance, nudgingDistance);
    router.setRoutingParameter(Avoid.RoutingParameter.segmentPenalty, 50);
    router.setRoutingParameter(Avoid.RoutingParameter.crossingPenalty, 100);

    router.setRoutingOption(Avoid.RoutingOption.nudgeOrthogonalSegmentsConnectedToShapes, true);
    router.setRoutingOption(Avoid.RoutingOption.nudgeOrthogonalTouchingColinearSegments, true);
    router.setRoutingOption(Avoid.RoutingOption.nudgeSharedPathsWithCommonEndPoint, true);
    router.setRoutingOption(Avoid.RoutingOption.performUnifyingNudgingPreprocessingStep, true);
    router.setRoutingOption(Avoid.RoutingOption.penaliseOrthogonalSharedPathsAtConnEnds, true);

    const shapes: ShapeRef[] = boxes.map((box) =>
      router.addShape({
        x: box.x,
        y: box.y,
        width: box.w,
        height: box.h,
      }),
    );

    // Deduplicate explicit pins per shape so two pins never share the same (x, y)
    // coordinate (libavoid rejects duplicate pins at the same point).
    const explicitPinsByShape = boxes.map(() => new Map<string, number>());
    const occupiedByShape = boxes.map(() => new Set<string>());
    const needsAutoPins = new Set<number>();
    let nextPinClass = AUTO_PIN_CLASS + 1;

    const getOrAddExplicitPin = (shapeIdx: number, pt: Point): number => {
      const box = boxes[shapeIdx]!;
      const relX = clamp(pt.x - box.x, 0, box.w);
      const relY = clamp(pt.y - box.y, 0, box.h);
      const key = `${Math.round(relX * 2) / 2}:${Math.round(relY * 2) / 2}`;
      const existing = explicitPinsByShape[shapeIdx]!.get(key);
      if (existing !== undefined) return existing;

      const classId = nextPinClass++;
      const pin = shapes[shapeIdx]!.addPin({
        classId,
        x: relX,
        y: relY,
        proportional: false,
        directions: borderDirections(Avoid, box, pt),
      });
      pin.setExclusive(false);
      explicitPinsByShape[shapeIdx]!.set(key, classId);
      occupiedByShape[shapeIdx]!.add(key);
      return classId;
    };

    const resolvedEnds = pipes.map((pipe) => {
      if (pipe.ends) {
        return {
          srcPinClass: getOrAddExplicitPin(pipe.sourceIdx, pipe.ends.source),
          tgtPinClass: getOrAddExplicitPin(pipe.targetIdx, pipe.ends.target),
        };
      }
      needsAutoPins.add(pipe.sourceIdx);
      needsAutoPins.add(pipe.targetIdx);
      return {
        srcPinClass: AUTO_PIN_CLASS,
        tgtPinClass: AUTO_PIN_CLASS,
      };
    });

    for (const shapeIdx of needsAutoPins) {
      addAutoPins(Avoid, shapes[shapeIdx]!, boxes[shapeIdx]!, occupiedByShape[shapeIdx]!);
    }

    const connectors = pipes.map((pipe, idx) => {
      const { srcPinClass, tgtPinClass } = resolvedEnds[idx]!;
      const conn = router.addConnector(
        { shape: shapes[pipe.sourceIdx]!, pin: srcPinClass },
        { shape: shapes[pipe.targetIdx]!, pin: tgtPinClass },
      );
      conn.setRoutingType(Avoid.ConnType.ConnType_Orthogonal);
      return conn;
    });

    router.processTransaction();

    let allValid = true;
    const results: AvoidRouteResult[] = connectors.map((conn, idx) => {
      const pipe = pipes[idx]!;
      const rawPoints = conn.displayRoute();
      const points = simplifyOrthogonalPoints(rawPoints);
      const valid =
        conn.hasValidRoute() &&
        !conn.hasCrossingObstacles() &&
        points.length >= 2 &&
        isOrthogonal(points) &&
        !routeHitsObstacles(points, boxes, pipe.sourceIdx, pipe.targetIdx);

      if (!valid) allValid = false;

      const anchor = labelAnchor(points);
      return {
        path: points.length >= 2 ? toSvgPath(points) : "",
        points,
        labelX: anchor.x,
        labelY: anchor.y,
        clearanceUsed: clearance,
      };
    });

    return { results, allValid };
  } finally {
    router.delete();
  }
}

/**
 * Route all pipes in an equipment layout orthogonally using libavoid with
 * parallel-segment nudging. Automatically reduces clearance when cards are
 * tightly packed instead of returning empty paths.
 */
export function routePipesWithAvoid(
  boxes: readonly PipeBox[],
  pipes: readonly AvoidPipeInput[],
  options?: AvoidRouteOptions,
): AvoidRouteResult[] {
  if (pipes.length === 0) return [];
  const Avoid = AvoidLib.getInstance();

  const preferredClearance = Math.max(0, options?.clearance ?? DEFAULT_CLEARANCE);
  const preferredNudging = Math.max(0, options?.nudgingDistance ?? DEFAULT_NUDGING_DISTANCE);

  const clearanceSteps = [...new Set([preferredClearance, 6, 2, 0.5, 0].filter((c) => c <= preferredClearance))];

  let best: { results: AvoidRouteResult[]; allValid: boolean } | null = null;

  for (const clearance of clearanceSteps) {
    const nudging = clearance === 0 ? Math.min(preferredNudging, 2) : Math.min(preferredNudging, Math.max(2, clearance));
    const pass = runAvoidPass(Avoid, boxes, pipes, clearance, nudging);
    best = pass;
    if (pass.allValid) return pass.results;
  }

  return best?.results ?? [];
}
