import type { DEdge, Diagram } from "@/lib/airsketch/types";
import type { Point } from "./canvas-types";

export function squarePoint(a: Point, b: Point): Point {
  return Math.abs(b.x - a.x) >= Math.abs(b.y - a.y) ? { x: b.x, y: a.y } : { x: a.x, y: b.y };
}

export function pipePoints(path: string): Point[] {
  const points: Point[] = [];
  for (const match of path.matchAll(/([MLQ])\s*([^MLQZ]+)/gi)) {
    const values = (match[2] ?? "").match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi)?.map(Number) ?? [];
    for (let i = 0; i + 1 < values.length; i += 2) {
      const x = values[i], y = values[i + 1];
      if (x === undefined || y === undefined) continue;
      const last = points.at(-1);
      if (!last || last.x !== x || last.y !== y) points.push({ x, y });
    }
  }
  return points;
}

export function projectOnPipe(points: Point[], p: Point) {
  let best = { point: points[0] ?? p, index: 0, distance: Infinity };
  points.slice(1).forEach((b, i) => {
    const a = points[i];
    if (!a) return;
    const dx = b.x - a.x, dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    const point = { x: a.x + t * dx, y: a.y + t * dy };
    const distance = Math.hypot(point.x - p.x, point.y - p.y);
    if (distance < best.distance) best = { point, index: i, distance };
  });
  return best;
}

export function addLooseJunction(d: Diagram, p: Point) {
  const id = `n${d.seq++}`;
  d.nodes.push({ id, type: "junction", model: null, label: "", notes: "", locked: true, open: true, x: p.x - 7, y: p.y - 7 });
  return id;
}

export function addManualSection(d: Diagram, source: string, target: string, a: Point, b: Point, size: string | null) {
  const horizontal = a.y === b.y;
  const forward = horizontal ? b.x > a.x : b.y > a.y;
  const id = `e${d.seq++}`;
  d.edges.push({ id, source, target, size, orthogonal: true, userHandles: true,
    sourceHandle: horizontal ? (forward ? "s1" : "ls1") : (forward ? "sb1" : "st1"),
    targetHandle: horizontal ? (forward ? "t1" : "rt1") : (forward ? "tt1" : "tb1"), route: [a, b] });
  const n = d.nodes.find((n) => n.id === source);
  if (n?.type === "junction") n.open = undefined;
  d.lastRef = id;
  return id;
}

/** Split the visible route, preserving its corners, outer dots and diameters. */
export function splitManualPipe(d: Diagram, edgeId: string, points: Point[], p: Point) {
  const edge = d.edges.find((e) => e.id === edgeId);
  const first = points[0], last = points.at(-1);
  if (!edge || !first || !last) return null;
  const hit = projectOnPipe(points, p);
  for (const [point, id] of [[first, edge.source], [last, edge.target]] as const) {
    if (Math.hypot(hit.point.x - point.x, hit.point.y - point.y) < 1) return id;
  }
  const junction = addLooseJunction(d, hit.point);
  const node = d.nodes.find((n) => n.id === junction);
  if (node) node.open = undefined;
  const atCorner = points[hit.index + 1]?.x === hit.point.x && points[hit.index + 1]?.y === hit.point.y;
  const before = [...points.slice(0, hit.index + 1), hit.point].filter((p, i, all) => i === 0 || p.x !== all[i - 1]?.x || p.y !== all[i - 1]?.y);
  const after = [hit.point, ...points.slice(hit.index + 1)].filter((p, i, all) => i === 0 || p.x !== all[i - 1]?.x || p.y !== all[i - 1]?.y);
  const halves: DEdge[] = [];
  for (const [route, source, target, offset] of [[before, edge.source, junction, 0], [after, junction, edge.target, hit.index + (atCorner ? 1 : 0)]] as const) {
    const a = route[0], b = route.at(-1);
    if (!a || !b) continue;
    const id = addManualSection(d, source, target, a, b, edge.size);
    const half = d.edges.find((e) => e.id === id);
    if (!half) continue;
    const start = route[1] ?? b, end = route.at(-2) ?? a;
    const direction = (a: Point, b: Point, source: boolean) => a.y === b.y
      ? b.x > a.x ? (source ? "s1" : "rt1") : (source ? "ls1" : "t1")
      : b.y > a.y ? (source ? "sb1" : "tb1") : (source ? "st1" : "tt1");
    Object.assign(half, { ...edge, id, source, target, route, straight: false, orthogonal: true, userHandles: true,
      sourceHandle: source === edge.source ? edge.sourceHandle : direction(a, start, true),
      targetHandle: target === edge.target ? edge.targetHandle : direction(b, end, false),
      segmentSizes: edge.segmentSizes ? route.slice(1).map((_, i) => edge.segmentSizes?.[offset + i] ?? null) : undefined });
    halves.push(half);
  }
  d.edges = d.edges.filter((e) => e.id !== edgeId);
  // Grounded dotted lines keep their position on the replacement pipe.
  const length = (pts: Point[]) => pts.slice(1).reduce((sum, b, i) => { const a = pts[i]; return sum + (a ? Math.hypot(b.x - a.x, b.y - a.y) : 0); }, 0);
  const total = length(points), cut = length(before);
  for (const line of d.lines ?? []) for (const end of [line.a, line.b]) {
    if (end.edge !== edgeId) continue;
    const distance = (end.t ?? 0) * total;
    const half = distance <= cut ? halves[0] : halves[1];
    if (half) { end.edge = half.id; end.t = distance <= cut ? distance / (cut || 1) : (distance - cut) / (total - cut || 1); }
  }
  return junction;
}