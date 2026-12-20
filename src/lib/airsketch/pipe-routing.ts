import { routePipesWithAvoid, type Point } from "./avoid-router";
import type { Diagram } from "./types";

export type PipeBox = { x: number; y: number; w: number; h: number };

const clamp = (v: number, lo: number, hi: number) =>
  lo > hi ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v));

/** Preferred facing endpoints when two separated cards share a horizontal or vertical band. */
function sharedBandEnds(
  a: PipeBox,
  b: PipeBox,
  ends?: { source: Point; target: Point },
): { source: Point; target: Point } | undefined {
  const ax = a.x + a.w / 2;
  const ay = a.y + a.h / 2;
  const bx = b.x + b.w / 2;
  const by = b.y + b.h / 2;
  const top = Math.max(a.y, b.y);
  const bottom = Math.min(a.y + a.h, b.y + b.h);
  const left = Math.max(a.x, b.x);
  const right = Math.min(a.x + a.w, b.x + b.w);

  if ((a.x + a.w <= b.x || b.x + b.w <= a.x) && top < bottom) {
    const y = ends
      ? clamp((ends.source.y + ends.target.y) / 2, top + 6, bottom - 6)
      : (top + bottom) / 2;
    const x1 = bx >= ax ? a.x + a.w : a.x;
    const x2 = bx >= ax ? b.x : b.x + b.w;
    return { source: { x: x1, y }, target: { x: x2, y } };
  }
  if ((a.y + a.h <= b.y || b.y + b.h <= a.y) && left < right) {
    const x = ends
      ? clamp((ends.source.x + ends.target.x) / 2, left + 6, right - 6)
      : (left + right) / 2;
    const y1 = by >= ay ? a.y + a.h : a.y;
    const y2 = by >= ay ? b.y : b.y + b.h;
    return { source: { x, y: y1 }, target: { x, y: y2 } };
  }
  return ends;
}

/** Route a single pipe orthogonally around equipment bounds via routePipesWithAvoid. */
export function straightPipeRoute(
  a: PipeBox,
  b: PipeBox,
  obstacles: PipeBox[] = [],
  ends?: { source: Point; target: Point },
): [string, number, number] {
  const boxes = [a, b, ...obstacles];
  const preferredEnds = sharedBandEnds(a, b, ends);
  const [route] = routePipesWithAvoid(boxes, [
    {
      sourceIdx: 0,
      targetIdx: 1,
      ...(preferredEnds ? { ends: preferredEnds } : {}),
    },
  ]);
  if (!route) return ["", (a.x + b.x) / 2, (a.y + b.y) / 2];
  return [route.path, route.labelX, route.labelY];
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
