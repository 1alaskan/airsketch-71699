import type { Diagram, NodeType } from "./types";

const BASE: Record<NodeType, number> = {
  compressor: 0,
  separator: 1,
  filter: 1,
  dryer: 2,
  drain: 2,
  other: 2,
  nitrogen: 3,
  receiver: 4,
};

export const COL_W = 320;
export const ROW_H = 210;

/** Left-to-right auto layout. Returns positions for every node plus the "To plant" node. */
export function computeLayout(d: Diagram) {
  const col = new Map<string, number>();
  // Locked (manually placed) nodes keep their position and never affect the auto layout.
  d.nodes.forEach((n) => {
    if (!n.locked) col.set(n.id, BASE[n.type]);
  });
  for (let i = 0; i < d.nodes.length + 1; i++) {
    let changed = false;
    for (const e of d.edges) {
      const s = col.get(e.source);
      const t = col.get(e.target);
      if (s === undefined || t === undefined) continue;
      if (t < s + 1) {
        col.set(e.target, s + 1);
        changed = true;
      }
    }
    if (!changed) break;
  }
  // compact empty columns
  const used = [...new Set(col.values())].sort((a, b) => a - b);
  const remap = new Map(used.map((c, i) => [c, i]));
  const columns: string[][] = [];
  d.nodes.forEach((n) => {
    const cc = col.get(n.id);
    if (cc === undefined) return;
    const c = remap.get(cc)!;
    (columns[c] ||= []).push(n.id);
  });
  const pos = new Map<string, { x: number; y: number }>();
  const maxRows = Math.max(1, ...columns.map((c) => c?.length ?? 0));
  columns.forEach((ids, c) => {
    ids?.forEach((id, r) => {
      const offset = ((maxRows - ids.length) * ROW_H) / 2;
      pos.set(id, { x: c * COL_W, y: offset + r * ROW_H });
    });
  });
  const plant = { x: columns.length * COL_W, y: ((maxRows - 1) * ROW_H) / 2 + 20 };
  return { pos, plant };
}

/** Nodes with no outgoing edge that should feed "To plant". */
export function sinks(d: Diagram): string[] {
  if (d.edges.length === 0) return [];
  const hasOut = new Set(d.edges.map((e) => e.source));
  const connected = new Set(d.edges.flatMap((e) => [e.source, e.target]));
  return d.nodes.filter((n) => connected.has(n.id) && !hasOut.has(n.id) && n.type !== "drain").map((n) => n.id);
}
