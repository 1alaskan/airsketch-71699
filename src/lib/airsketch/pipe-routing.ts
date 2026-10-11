import type { Diagram } from "./types";

export type PipeBox = { x: number; y: number; w: number; h: number };

/** Straight runs use a shared row/column where possible, never a diagonal. */
export function straightPipeRoute(a: PipeBox, b: PipeBox): [string, number, number] {
  const ax = a.x + a.w / 2, ay = a.y + a.h / 2;
  const bx = b.x + b.w / 2, by = b.y + b.h / 2;
  const top = Math.max(a.y, b.y), bottom = Math.min(a.y + a.h, b.y + b.h);
  const left = Math.max(a.x, b.x), right = Math.min(a.x + a.w, b.x + b.w);
  if ((a.x + a.w <= b.x || b.x + b.w <= a.x) && top < bottom) {
    const y = (top + bottom) / 2;
    const x1 = bx >= ax ? a.x + a.w : a.x;
    const x2 = bx >= ax ? b.x : b.x + b.w;
    return [`M ${x1} ${y} L ${x2} ${y}`, (x1 + x2) / 2, y];
  }
  if ((a.y + a.h <= b.y || b.y + b.h <= a.y) && left < right) {
    const x = (left + right) / 2;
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
  return [`M ${ax} ${y1} L ${ax} ${mid} L ${bx} ${mid} L ${bx} ${y2}`, (ax + bx) / 2, mid];
}

/** Choose the side of the inserted card facing the other end of the pipe. */
export function facingHandle(box: PipeBox, other: PipeBox, source: boolean): string {
  const dx = other.x + other.w / 2 - (box.x + box.w / 2);
  const dy = other.y + other.h / 2 - (box.y + box.h / 2);
  if (Math.abs(dx / box.w) >= Math.abs(dy / box.h)) {
    return dx < 0 ? (source ? "ls1" : "t1") : (source ? "s1" : "rt1");
  }
  return dy < 0 ? (source ? "st1" : "tt1") : (source ? "sb1" : "tb1");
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