import { AvoidLib, type Avoid, type ConnDirFlags, type ConnEndLike, type ShapeRef } from "libavoid-js";
import type { PipeBox } from "./pipe-routing";

export type Point = { x: number; y: number };

/** Single source of truth for all pipe routing clearances, spacing, and penalties. */
export const AVOID_ROUTING_CONFIG = {
  /** Preferred buffer distance around equipment boxes (px). */
  defaultClearance: 12,
  /** Progressive clearance fallback steps when equipment cards are tightly packed (px). */
  clearanceFallbackSteps: [12, 6, 2, 0.5, 0] as const,
  /** Preferred spacing between nudged parallel pipe segments (px). */
  nudgingDistance: 10,
  /** Minimum nudging spacing used during tight-clearance fallback (px). */
  minNudgingDistance: 2,
  /** Distance connection dots sit outside equipment card borders (px). */
  handleDotOffset: 8,
  /** Penalty per bend to prefer simpler orthogonal runs. */
  segmentPenalty: 50,
  /** Penalty per pipe crossing. */
  crossingPenalty: 100,
  /** Small preference for center auto-pins over off-center pins when unobstructed. */
  offCenterPinCost: 4,
  /** Proportional positions of auto-pins along each side of an equipment box. */
  autoPinFractions: [0.25, 0.5, 0.75] as const,
} as const;

export interface AvoidPipeInput {
  id?: string;
  /** Index into `boxes`, or `null` when this end is a free/junction point in `ends.source`. */
  sourceIdx: number | null;
  /** Index into `boxes`, or `null` when this end is a free/junction point in `ends.target`. */
  targetIdx: number | null;
  /** Optional explicit endpoint coordinates (connection dot or junction point). */
  ends?: { source?: Point; target?: Point };
  /** Optional interior waypoints (e.g. hand-dragged bends from DEdge.route). */
  waypoints?: readonly Point[];
}

export interface AvoidRouteOptions {
  /** Preferred buffer distance around equipment boxes (defaults to AVOID_ROUTING_CONFIG.defaultClearance). */
  clearance?: number;
  /** Preferred spacing between nudged parallel segments (defaults to AVOID_ROUTING_CONFIG.nudgingDistance). */
  nudgingDistance?: number;
}

export interface AvoidRouteResult {
  path: string;
  points: Point[];
  labelX: number;
  labelY: number;
  clearanceUsed: number;
}

const AUTO_PIN_CLASS = 1;

let loadPromise: Promise<void> | null = null;

/** Synchronous check for whether the libavoid WASM module is ready. */
export function isAvoidRouterReady(): boolean {
  return AvoidLib.avoidLib !== undefined;
}

/** Load the libavoid WebAssembly module once. Safe to call multiple times. */
export async function initAvoidRouter(wasmPath?: string): Promise<void> {
  if (AvoidLib.avoidLib) return;
  const resolvedPath =
    wasmPath ?? (typeof window !== "undefined" ? "/libavoid.wasm" : undefined);
  if (!loadPromise) {
    loadPromise = AvoidLib.load(resolvedPath).catch((err) => {
      loadPromise = null;
      throw err;
    });
  }
  await loadPromise;
}

function clamp(v: number, lo: number, hi: number): number {
  return lo > hi ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v));
}

function pointInsideBox(pt: Point, box: PipeBox, pad = 0): boolean {
  return (
    pt.x > box.x - pad &&
    pt.x < box.x + box.w + pad &&
    pt.y > box.y - pad &&
    pt.y < box.y + box.h + pad
  );
}

function borderDirections(Avoid: Avoid, box: PipeBox, pt: Point): ConnDirFlags {
  const eps = 1;
  let dirs = 0;
  if (pt.x <= box.x + eps) dirs |= Avoid.ConnDirFlag.ConnDirLeft;
  if (pt.x >= box.x + box.w - eps) dirs |= Avoid.ConnDirFlag.ConnDirRight;
  if (pt.y <= box.y + eps) dirs |= Avoid.ConnDirFlag.ConnDirUp;
  if (pt.y >= box.y + box.h - eps) dirs |= Avoid.ConnDirFlag.ConnDirDown;
  if (dirs) return dirs;

  // Point sits slightly inside the box: choose the nearest border side.
  const dLeft = Math.abs(pt.x - box.x);
  const dRight = Math.abs(box.x + box.w - pt.x);
  const dTop = Math.abs(pt.y - box.y);
  const dBottom = Math.abs(box.y + box.h - pt.y);
  const min = Math.min(dLeft, dRight, dTop, dBottom);
  if (min === dLeft) return Avoid.ConnDirFlag.ConnDirLeft;
  if (min === dRight) return Avoid.ConnDirFlag.ConnDirRight;
  if (min === dTop) return Avoid.ConnDirFlag.ConnDirUp;
  return Avoid.ConnDirFlag.ConnDirDown;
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
    for (const frac of AVOID_ROUTING_CONFIG.autoPinFractions) {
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
      if (frac !== 0.5) pin.setConnectionCost(AVOID_ROUTING_CONFIG.offCenterPinCost);
    }
  }
}

export function simplifyOrthogonalPoints(raw: readonly Point[]): Point[] {
  const deduped: Point[] = [];
  for (const p of raw) {
    const prev = deduped.at(-1);
    if (!prev || Math.abs(prev.x - p.x) > 1e-6 || Math.abs(prev.y - p.y) > 1e-6) {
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

export function segmentIntersectsBoxInterior(a: Point, b: Point, box: PipeBox): boolean {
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
  sourceIdx: number | null,
  targetIdx: number | null,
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

function labelAnchor(points: readonly Point[]): Point {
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

/** Extract interior waypoints from a saved DEdge.route polyline. */
export function waypointsFromSavedRoute(route?: readonly Point[]): Point[] {
  if (!route || route.length < 3) return [];
  return simplifyOrthogonalPoints(route).slice(1, -1);
}

/**
 * Expand equipment boxes outward by up to `maxPad` (e.g. handleDotOffset) so
 * connection dots sit directly on the shape border, while clamping each box's
 * expansion so non-overlapping cards never become overlapping shapes.
 */
export function padEquipmentBoxesSafely(
  boxes: readonly PipeBox[],
  maxPad: number = AVOID_ROUTING_CONFIG.handleDotOffset,
): PipeBox[] {
  return boxes.map((box, i) => {
    let pad: number = maxPad;
    for (let j = 0; j < boxes.length; j++) {
      if (i === j) continue;
      const other = boxes[j]!;
      const gx = Math.max(other.x - (box.x + box.w), box.x - (other.x + other.w));
      const gy = Math.max(other.y - (box.y + box.h), box.y - (other.y + other.h));
      const gap = Math.max(gx, gy);
      if (gap <= 0) {
        pad = 0;
        break;
      }
      // Reserve at least 1px between two expanded boxes.
      pad = Math.min(pad, Math.max(0, Math.floor((gap - 1) / 2)));
    }
    return pad > 0
      ? { x: box.x - pad, y: box.y - pad, w: box.w + pad * 2, h: box.h + pad * 2 }
      : { ...box };
  });
}

function runAvoidPass(
  Avoid: Avoid,
  boxes: readonly PipeBox[],
  pipes: readonly AvoidPipeInput[],
  clearance: number,
  nudgingDistance: number,
  useWaypoints: boolean,
): { results: AvoidRouteResult[]; allValid: boolean } {
  const router = new Avoid.Router(Avoid.RouterFlag.OrthogonalRouting);
  try {
    router.setRoutingParameter(Avoid.RoutingParameter.shapeBufferDistance, clearance);
    router.setRoutingParameter(Avoid.RoutingParameter.idealNudgingDistance, nudgingDistance);
    router.setRoutingParameter(
      Avoid.RoutingParameter.segmentPenalty,
      AVOID_ROUTING_CONFIG.segmentPenalty,
    );
    router.setRoutingParameter(
      Avoid.RoutingParameter.crossingPenalty,
      AVOID_ROUTING_CONFIG.crossingPenalty,
    );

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

    const resolvedEnds: Array<{ srcEnd: ConnEndLike; tgtEnd: ConnEndLike }> = pipes.map((pipe) => {
      let srcEnd: ConnEndLike;
      if (pipe.sourceIdx !== null) {
        if (pipe.ends?.source) {
          srcEnd = {
            shape: shapes[pipe.sourceIdx]!,
            pin: getOrAddExplicitPin(pipe.sourceIdx, pipe.ends.source),
          };
        } else {
          needsAutoPins.add(pipe.sourceIdx);
          srcEnd = { shape: shapes[pipe.sourceIdx]!, pin: AUTO_PIN_CLASS };
        }
      } else {
        const pt = pipe.ends?.source ?? { x: 0, y: 0 };
        srcEnd = { x: pt.x, y: pt.y, directions: Avoid.ConnDirFlag.ConnDirAll };
      }

      let tgtEnd: ConnEndLike;
      if (pipe.targetIdx !== null) {
        if (pipe.ends?.target) {
          tgtEnd = {
            shape: shapes[pipe.targetIdx]!,
            pin: getOrAddExplicitPin(pipe.targetIdx, pipe.ends.target),
          };
        } else {
          needsAutoPins.add(pipe.targetIdx);
          tgtEnd = { shape: shapes[pipe.targetIdx]!, pin: AUTO_PIN_CLASS };
        }
      } else {
        const pt = pipe.ends?.target ?? { x: 0, y: 0 };
        tgtEnd = { x: pt.x, y: pt.y, directions: Avoid.ConnDirFlag.ConnDirAll };
      }

      return { srcEnd, tgtEnd };
    });

    for (const shapeIdx of needsAutoPins) {
      addAutoPins(Avoid, shapes[shapeIdx]!, boxes[shapeIdx]!, occupiedByShape[shapeIdx]!);
    }

    const connectors = pipes.map((pipe, idx) => {
      const { srcEnd, tgtEnd } = resolvedEnds[idx]!;
      const conn = router.addConnector(srcEnd, tgtEnd);
      conn.setRoutingType(Avoid.ConnType.ConnType_Orthogonal);

      if (useWaypoints && pipe.waypoints && pipe.waypoints.length > 0) {
        const validCheckpoints = pipe.waypoints.filter(
          (wp) => !boxes.some((box) => pointInsideBox(wp, box, clearance)),
        );
        if (validCheckpoints.length > 0) {
          conn.setRoutingCheckpoints(validCheckpoints);
        }
      }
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

  const preferredClearance = Math.max(
    0,
    options?.clearance ?? AVOID_ROUTING_CONFIG.defaultClearance,
  );
  const preferredNudging = Math.max(
    0,
    options?.nudgingDistance ?? AVOID_ROUTING_CONFIG.nudgingDistance,
  );

  const clearanceSteps = [
    ...new Set([
      preferredClearance,
      ...AVOID_ROUTING_CONFIG.clearanceFallbackSteps.filter((c) => c <= preferredClearance),
    ]),
  ];

  const hasWaypoints = pipes.some((p) => p.waypoints && p.waypoints.length > 0);
  let best: { results: AvoidRouteResult[]; allValid: boolean } | null = null;

  for (const useWaypoints of hasWaypoints ? [true, false] : [false]) {
    for (const clearance of clearanceSteps) {
      const nudging =
        clearance === 0
          ? Math.min(preferredNudging, AVOID_ROUTING_CONFIG.minNudgingDistance)
          : Math.min(preferredNudging, Math.max(AVOID_ROUTING_CONFIG.minNudgingDistance, clearance));
      const pass = runAvoidPass(Avoid, boxes, pipes, clearance, nudging, useWaypoints);
      best = pass;
      if (pass.allValid) return pass.results;
    }
  }

  return best?.results ?? [];
}
