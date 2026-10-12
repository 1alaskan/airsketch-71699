import type { Diagram } from "./types";

export type PipeBox = { x: number; y: number; w: number; h: number };

/** Straight runs use a shared row/column where possible, never a diagonal. */
function directStraightPipeRoute(a: PipeBox, b: PipeBox, pa?: Point, pb?: Point): [string, number, number] {
  const ax = a.x + a.w / 2, ay = pa ? clamp(pa.y, a.y + 6, a.y + a.h - 6) : a.y + a.h / 2;
  const bx = b.x + b.w / 2, by = pb ? clamp(pb.y, b.y + 6, b.y + b.h - 6) : b.y + b.h / 2;
  const axV = pa ? clamp(pa.x, a.x + 6, a.x + a.w - 6) : ax;
  const bxV = pb ? clamp(pb.x, b.x + 6, b.x + b.w - 6) : bx;
  const top = Math.max(a.y, b.y), bottom = Math.min(a.y + a.h, b.y + b.h);
  const left = Math.max(a.x, b.x), right = Math.min(a.x + a.w, b.x + b.w);
  if ((a.x + a.w <= b.x || b.x + b.w <= a.x) && top < bottom) {
    // Keep the pipe where it already runs: average the current end heights,
    // limited to the shared band, so straightening moves the ends least.
    const y = pa && pb ? clamp((pa.y + pb.y) / 2, top + 6, bottom - 6) : (top + bottom) / 2;
    const x1 = bx >= ax ? a.x + a.w : a.x;
    const x2 = bx >= ax ? b.x : b.x + b.w;
    return [`M ${x1} ${y} L ${x2} ${y}`, (x1 + x2) / 2, y];
  }
  if ((a.y + a.h <= b.y || b.y + b.h <= a.y) && left < right) {
    const x = pa && pb ? clamp((pa.x + pb.x) / 2, left + 6, right - 6) : (left + right) / 2;
    const y1 = by >= ay ? a.y + a.h : a.y;
    const y2 = by >= ay ? b.y : b.y + b.h;
    return [`M ${x} ${y1} L ${x} ${y2}`, x, (y1 + y2) / 2];
  }
  // No shared row or column: join facing sides with a square dogleg,
  // without moving either piece of equipment or cutting diagonally.
  if (Math.abs(bx - ax) >= Math.abs(by - ay)) {
    const x1 = bx >= ax ? a.x + a.w : a.x;
    const x2 = bx >= ax ? b.x : b.x + b.w;
    const mid = (x1 + x2) / 2;
    return [`M ${x1} ${ay} L ${mid} ${ay} L ${mid} ${by} L ${x2} ${by}`, mid, (ay + by) / 2];
  }
  const y1 = by >= ay ? a.y + a.h : a.y;
  const y2 = by >= ay ? b.y : b.y + b.h;
  const mid = (y1 + y2) / 2;
  return [`M ${axV} ${y1} L ${axV} ${mid} L ${bxV} ${mid} L ${bxV} ${y2}`, (axV + bxV) / 2, mid];
}

type Point = { x: number; y: number };
const clamp = (v: number, lo: number, hi: number) => (lo > hi ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v)));

function blockedSegment(a: Point, b: Point, boxes: PipeBox[]): boolean {
  return boxes.some((box) => a.x === b.x
    ? a.x > box.x && a.x < box.x + box.w && Math.max(a.y, b.y) > box.y && Math.min(a.y, b.y) < box.y + box.h
    : a.y > box.y && a.y < box.y + box.h && Math.max(a.x, b.x) > box.x && Math.min(a.x, b.x) < box.x + box.w);
}

/** Find a short square route around live equipment bounds, with breathing room. */
export function straightPipeRoute(a: PipeBox, b: PipeBox, obstacles: PipeBox[] = [], ends?: { source: Point; target: Point }): [string, number, number] {
  const direct = directStraightPipeRoute(a, b, ends?.source, ends?.target);
  const points = [...direct[0].matchAll(/[ML] (-?[\d.]+) (-?[\d.]+)/g)].map((m) => ({ x: Number(m[1]), y: Number(m[2]) }));
  const padded = obstacles.map((box) => ({ x: box.x - 16, y: box.y - 16, w: box.w + 32, h: box.h + 32 }));
  if (!points.slice(1).some((p, i) => {
    const previous = points[i];
    return previous ? blockedSegment(previous, p, padded) : false;
  })) return direct;
  const sourceEnd = points[0], targetEnd = points.at(-1);
  if (!sourceEnd || !targetEnd) return direct;
  // Leave/enter perpendicular to the card, not along its border. A clear
  // approach keeps the arrow outside the card and pointing into the equipment.
  const outside = (p: Point, box: PipeBox): Point => {
    if (p.x === box.x) return { x: p.x - 28, y: p.y };
    if (p.x === box.x + box.w) return { x: p.x + 28, y: p.y };
    if (p.y === box.y) return { x: p.x, y: p.y - 28 };
    return { x: p.x, y: p.y + 28 };
  };
  const start = outside(sourceEnd, a), end = outside(targetEnd, b);
  const boxes = [...padded, ...[a, b].map((box) => ({ x: box.x - 12, y: box.y - 12, w: box.w + 24, h: box.h + 24 }))];
  if (blockedSegment(sourceEnd, start, padded) || blockedSegment(end, targetEnd, padded)) return ["", direct[1], direct[2]];
  const xs = [...new Set([start.x, end.x, ...boxes.flatMap((r) => [r.x, r.x + r.w])])].sort((x, y) => x - y);
  const ys = [...new Set([start.y, end.y, ...boxes.flatMap((r) => [r.y, r.y + r.h])])].sort((x, y) => x - y);
  const grid = xs.flatMap((x) => ys.map((y) => ({ x, y })));
  const startIndex = grid.findIndex((p) => p.x === start.x && p.y === start.y);
  const endIndex = grid.findIndex((p) => p.x === end.x && p.y === end.y);
  const initial = `${startIndex}:0`;
  const costs = new Map<string, number>([[initial, 0]]);
  const previous = new Map<string, string>();
  const open = new Set([initial]);
  let finished: string | undefined;
  while (open.size) {
    let key = "", best = Infinity;
    for (const candidate of open) {
      const cost = costs.get(candidate) ?? Infinity;
      if (cost < best) { best = cost; key = candidate; }
    }
    open.delete(key);
    const [indexText, dirText] = key.split(":");
    const index = Number(indexText), dir = Number(dirText);
    if (index === endIndex) { finished = key; break; }
    const point = grid[index];
    if (!point) continue;
    const column = Math.floor(index / ys.length), row = index % ys.length;
    const neighbors = [
      ...(column > 0 ? [[index - ys.length, 1]] : []),
      ...(column < xs.length - 1 ? [[index + ys.length, 1]] : []),
      ...(row > 0 ? [[index - 1, 2]] : []),
      ...(row < ys.length - 1 ? [[index + 1, 2]] : []),
    ];
    for (const [nextIndex, nextDir] of neighbors) {
      if (nextIndex === undefined || nextDir === undefined) continue;
      const next = grid[nextIndex];
      if (!next || blockedSegment(point, next, boxes)) continue;
      const cost = best + Math.abs(next.x - point.x) + Math.abs(next.y - point.y) + (dir && dir !== nextDir ? 24 : 0);
      const nextKey = `${nextIndex}:${nextDir}`;
      if (cost >= (costs.get(nextKey) ?? Infinity)) continue;
      costs.set(nextKey, cost);
      previous.set(nextKey, key);
      open.add(nextKey);
    }
  }
  // Overlapping cards can physically enclose an endpoint; do not draw through them.
  if (!finished) return ["", direct[1], direct[2]];
  const route: Point[] = [targetEnd];
  for (let key: string | undefined = finished; key; key = previous.get(key)) {
    const point = grid[Number(key.split(":")[0])];
    if (point) route.unshift(point);
  }
  route.unshift(sourceEnd);
  const simplified = route.filter((p, i) => {
    const before = route[i - 1], after = route[i + 1];
    return !before || !after || !((before.x === p.x && p.x === after.x) || (before.y === p.y && p.y === after.y));
  });
  let longest = -1, lx = start.x, ly = start.y;
  simplified.slice(1).forEach((p, i) => {
    const before = simplified[i];
    if (!before) return;
    const length = Math.abs(p.x - before.x) + Math.abs(p.y - before.y);
    if (length > longest) { longest = length; lx = (p.x + before.x) / 2; ly = (p.y + before.y) / 2; }
  });
  return [simplified.map((p, i) => `${i ? "L" : "M"} ${p.x} ${p.y}`).join(" "), lx, ly];
}

/** Choose the side of the card facing the other end of the pipe. Side exits
 *  win whenever the cards don't overlap side-to-side, so a pipe only leaves
 *  from the top/bottom when the other card is really stacked above/below. */
export function facingHandle(box: PipeBox, other: PipeBox, source: boolean): string {
  const dx = other.x + other.w / 2 - (box.x + box.w / 2);
  const dy = other.y + other.h / 2 - (box.y + box.h / 2);
  const xOverlap = Math.min(box.x + box.w, other.x + other.w) - Math.max(box.x, other.x);
  const yOverlap = Math.min(box.y + box.h, other.y + other.h) - Math.max(box.y, other.y);
  const horizontal = xOverlap <= 0 ? true : yOverlap > 0 ? Math.abs(dx / box.w) >= Math.abs(dy / box.h) : false;
  if (horizontal) {
    return dx < 0 ? (source ? "ls1" : "t1") : (source ? "s1" : "rt1");
  }
  return dy < 0 ? (source ? "st1" : "tt1") : (source ? "sb1" : "tb1");
}

/** Does an SVG path (M/L/Q points) run through any of the boxes? */
export function pathHitsBoxes(path: string, boxes: PipeBox[]): boolean {
  const pts = [...path.matchAll(/(-?[\d.]+)[ ,](-?[\d.]+)/g)].map((m) => ({ x: Number(m[1]), y: Number(m[2]) }));
  const inner = boxes.map((b) => ({ x: b.x + 2, y: b.y + 2, w: b.w - 4, h: b.h - 4 }));
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!, b = pts[i]!;
    for (let s = 0; s <= 20; s++) {
      const x = a.x + ((b.x - a.x) * s) / 20, y = a.y + ((b.y - a.y) * s) / 20;
      if (inner.some((r) => x > r.x && x < r.x + r.w && y > r.y && y < r.y + r.h)) return true;
    }
  }
  return false;
}

/** Repair old split junctions that were always connected left-in/right-out. */
export function repairSplitJunctions(diagram: Diagram, boxes: Map<string, PipeBox>): Diagram {
  for (const node of diagram.nodes) {
    const incoming = diagram.edges.filter((e) => e.orthogonal && e.target === node.id);
    const outgoing = diagram.edges.filter((e) => e.orthogonal && e.source === node.id);
    const box = boxes.get(node.id);
    if (!box || incoming.length !== 1 || outgoing.length !== 1) continue;
    const before = incoming[0];
    const after = outgoing[0];
    if (!before || !after || before.targetHandle !== "t1" || after.sourceHandle !== "s1") continue;
    const source = boxes.get(before.source);
    const target = boxes.get(after.target);
    if (source && target) {
      before.targetHandle = facingHandle(box, source, false);
      after.sourceHandle = facingHandle(box, target, true);
    }
  }
  return diagram;
}