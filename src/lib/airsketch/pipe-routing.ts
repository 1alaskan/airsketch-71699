import type { Diagram } from "./types";

export type PipeBox = { x: number; y: number; w: number; h: number };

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